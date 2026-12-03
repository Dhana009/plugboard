// relay: wires Claude Code's and the hub's events to the parts (kinds, format, lease, routing, the adapters) and
// does every file and network call for them. The patterns (one poller per bot, inbox files with one writer per
// file, reply routing by the sent message's id, the classic.PermissionRequest wait with a per-request id) are
// adapted from Plagemes, claude-mods telegram-bridge (MIT), hooks/register.tsx.
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { RelayAdapter, RelayButton, RelayFeedback, RelayKind, RelayNet, RelayUndelivered, RelayUpdate } from '../types'
import { ADAPTERS } from './adapters/index'
import {
  CANDIDATES_KEEP,
  HEARTBEAT_MS,
  INBOX_MS,
  LOG_KEEP,
  NOTES_KEEP,
  TITLE_EVERY_MS,
  TITLE_TAIL_BYTES,
  NAME,
  PERMISSION_PACE_MS,
  POLL_GAP_MS,
  POLL_WAIT_SECONDS,
  SENT_KEEP,
  START_DELAY_MS,
  STATE_DIR,
  STATUS_SHOWS,
} from './constants'
import { SAY, claudeText, mask, noticeText, oneLine, pickTitle } from './format'
import type { Where } from './format'
import { decide, kindOf, waitNotice } from './kinds'
import { backoff, isLeaseTaken, leaseAction, parseLease, remember } from './lease'
import type { Lease } from './lease'
import { feedbackData, isLive, route, sentKey } from './routing'
import type { FeedbackValue } from './routing'
import type { SessionInfo } from './routing'
import { KINDS, allTokens, readBot, readSettings, tokenFor } from './settings'
import type { Settings } from './settings'

/** The buttons under a plugin's notice while feedback is on (R23). */
const FEEDBACK_BUTTONS: readonly [string, FeedbackValue][] = [['👍', 'like'], ['👎', 'dislike'], ['📝 Note', 'note']]

type HubNotice = Parameters<EngineInterface['mods']['deliver']>[0]['notice']

/** The leader's own state for one bot (`poll-<bot>.json`, written by the leader alone). */
type PollState = { isReady: boolean; offset: string; seen: string[]; candidates: { id: string; name: string }[]; notes?: Record<string, string> }

/** One app's bot as this session uses it. */
type Bot = {
  adapter: RelayAdapter
  token: string
  /** The project folder whose token this is; undefined for the default token. */
  folder: string | undefined
  ownerId: string
  /** `<app>-<bot id>` once checked: names the lease and the poll file. */
  key: string
  name: string
  state: 'unchecked' | 'ok' | 'rejected'
  reason: string
  lead: { isLeader: boolean; isVerified: boolean; timer: Timer | undefined; epoch: number; backoffMs: number; backoffUntil: number; poll: PollState | undefined }
}

/** One line of a session's inbox (`inbox/<session>/<leader>.jsonl`): a reply or a tap the leader routed to it. */
type InboxEntry = { seq: number; key: string; at: number; channel: string; kind: 'reply' | 'tap'; text?: string; requestId?: string; verdict?: 'allow' | 'deny' }

/** One line of a session's log (`log/<session>.jsonl`): what went out, what was held and why, what failed. */
type LogEntry = { at: number; dir: 'sent' | 'held' | 'failed' | 'in'; kind: string; text: string; reason?: string }

/** Everything this load knows: one per session, passed to every top-level function. */
type Runtime = {
  settings: Settings
  options: Readonly<Record<string, unknown>>
  problems: string[]
  dir: string
  home: string
  me: string
  root: string
  project: string
  isInteractive: boolean
  bots: Bot[]
  sentIds: string[]
  waiting: Set<string>
  answers: Map<string, 'allow' | 'deny'>
  requestSeq: number
  /** The chat's title for the label, read from its transcript at most once a minute (TITLE_EVERY_MS). */
  title: string | undefined
  titleAt: number
  /** What the session waits on now (session.state), so each wait sends one message. */
  waitingFor: string | undefined
  turnStartedAt: number | undefined
  doneFrom: Record<string, number>
  doneKeys: string[]
  isConsuming: boolean
  outbox: { channel: string; notice: HubNotice }[]
  isSending: boolean
  timers: Timer[]
  ended: boolean
  started: Promise<void> | undefined
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const newRuntime = (options: Readonly<Record<string, unknown>>): Runtime => {
  const settings = readSettings(options)
  return {
    settings,
    options,
    problems: [...settings.problems],
    dir: '',
    home: '',
    me: '',
    root: '',
    project: '',
    isInteractive: false,
    bots: [],
    sentIds: [],
    waiting: new Set(),
    answers: new Map(),
    requestSeq: 0,
    waitingFor: undefined,
    title: undefined,
    titleAt: 0,
    turnStartedAt: undefined,
    doneFrom: {},
    doneKeys: [],
    isConsuming: false,
    outbox: [],
    isSending: false,
    timers: [],
    ended: false,
    started: undefined,
  }
}

const paths = {
  session: (rt: Runtime, id: string): string => `${rt.dir}/sessions/${id}.json`,
  sessions: (rt: Runtime): string => `${rt.dir}/sessions`,
  lease: (rt: Runtime, bot: Bot): string => `${rt.dir}/lease-${bot.key}.json`,
  poll: (rt: Runtime, bot: Bot): string => `${rt.dir}/poll-${bot.key}.json`,
  inboxDir: (rt: Runtime, id: string): string => `${rt.dir}/inbox/${id}`,
  inboxFrom: (rt: Runtime, id: string, writer: string): string => `${rt.dir}/inbox/${id}/${writer}.jsonl`,
  done: (rt: Runtime, id: string): string => `${rt.dir}/inbox/${id}.done.json`,
  log: (rt: Runtime): string => `${rt.dir}/log/${rt.me}.jsonl`,
  /** The owner's notes, taps and reactions on this bot's messages: written by its leader alone, never trimmed (R23). */
  feedback: (rt: Runtime, bot: Bot): string => `${rt.dir}/feedback/${bot.key}.jsonl`,
}

const where = (rt: Runtime): Where => ({ project: rt.project, session: rt.me, ...(rt.title === undefined ? {} : { title: rt.title }) })

/** Reads the chat's title from the end of its transcript (TITLE_TAIL_BYTES), at most once a minute. Never throws. */
async function refreshTitle($: EngineInterface, rt: Runtime): Promise<void> {
  const now = await $.clock.now()
  if (now - rt.titleAt < TITLE_EVERY_MS) return
  rt.titleAt = now
  try {
    const path = (await $.session.info()).transcriptPath
    if (path === undefined || path === '') return
    const size = (await $.fs.stat(path)).size
    const text = await $.fs.read(path, { offset: Math.max(0, size - TITLE_TAIL_BYTES), length: TITLE_TAIL_BYTES })
    rt.title = pickTitle(text) ?? rt.title
  } catch (error) {
    $.ui.log(`${NAME}: could not read the chat's title: ${messageOf(error)}`, { to: 'debug' })
  }
}
const tokensOf = (rt: Runtime): string[] => [...new Set([...rt.bots.map(bot => bot.token), ...ADAPTERS.flatMap(adapter => allTokens(readBot(rt.options, adapter.id)).map(one => one.token))])]
/** The bot Claude Code's own moments go through: the first app with a token. */
const homeBot = (rt: Runtime): Bot | undefined => rt.bots[0]

/** The one HTTP door an adapter gets: the engine refuses `$` handed to an imported function. */
function netOf($: EngineInterface): RelayNet {
  return async (url, init) => {
    const response = await $.http.fetch(url, { method: init.method, headers: init.headers, body: init.body, timeoutMs: init.timeoutMs })
    return { status: response.status, text: response.text }
  }
}

// ── Files ────────────────────────────────────────────────────────────────────────────────────────────

async function readJson($: EngineInterface, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path)) as unknown
  } catch {
    return undefined
  }
}

async function writeJson($: EngineInterface, path: string, value: unknown): Promise<void> {
  try {
    await $.fs.write(path, JSON.stringify(value))
  } catch (error) {
    $.ui.log(`${NAME}: could not write ${path}: ${messageOf(error)}`, { to: 'debug' })
  }
}

async function readLines($: EngineInterface, path: string): Promise<unknown[]> {
  try {
    const text = await $.fs.read(path)
    return text
      .split('\n')
      .filter(line => line.trim() !== '')
      .flatMap(line => {
        try {
          return [JSON.parse(line) as unknown]
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}

async function writeLines($: EngineInterface, path: string, values: readonly unknown[]): Promise<void> {
  try {
    await $.fs.write(path, values.map(value => JSON.stringify(value)).join('\n') + (values.length > 0 ? '\n' : ''))
  } catch (error) {
    $.ui.log(`${NAME}: could not write ${path}: ${messageOf(error)}`, { to: 'debug' })
  }
}

/** Writes this session's file: its heartbeat, what it sent, what it waits on (read by the leaders). */
async function saveSelf($: EngineInterface, rt: Runtime): Promise<void> {
  if (rt.me === '' || rt.dir === '') return
  const info: SessionInfo = { id: rt.me, project: rt.project, lastSeen: await $.clock.now(), ended: rt.ended, sentIds: rt.sentIds, waiting: [...rt.waiting] }
  await writeJson($, paths.session(rt, rt.me), info)
}

const asSession = (value: unknown): SessionInfo | null =>
  isRecord(value) && typeof value.id === 'string' && typeof value.lastSeen === 'number'
    ? {
        id: value.id,
        project: typeof value.project === 'string' ? value.project : '',
        lastSeen: value.lastSeen,
        ended: value.ended === true,
        sentIds: Array.isArray(value.sentIds) ? value.sentIds.map(String) : [],
        waiting: Array.isArray(value.waiting) ? value.waiting.map(String) : [],
      }
    : null

async function readSessions($: EngineInterface, rt: Runtime): Promise<SessionInfo[]> {
  const entries = await $.fs.list(paths.sessions(rt)).catch(() => [])
  const found: SessionInfo[] = []
  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
    const session = asSession(await readJson($, `${paths.sessions(rt)}/${entry.name}`))
    if (session !== null) found.push(session)
  }
  return found
}

/** Keeps the last lines of this session's log; text is masked and one line. */
async function log($: EngineInterface, rt: Runtime, entry: Omit<LogEntry, 'at'>): Promise<void> {
  if (rt.dir === '' || rt.me === '') return
  const row: LogEntry = { at: await $.clock.now(), ...entry, text: oneLine(mask(entry.text, tokensOf(rt)), 200) }
  const lines = (await readLines($, paths.log(rt))).slice(-(LOG_KEEP - 1))
  await writeLines($, paths.log(rt), [...lines, row])
}

// ── The hub ──────────────────────────────────────────────────────────────────────────────────────────

/** Where the owner is, by the hub; undefined when it does not answer (R16). */
async function presence($: EngineInterface): Promise<string | undefined> {
  try {
    return (await $.mods.mode()).presence
  } catch {
    return undefined
  }
}

async function publish($: EngineInterface, input: Parameters<EngineInterface['mods']['publish']>[0]): Promise<void> {
  try {
    await $.mods.publish(input)
  } catch {
    // The hub refused or did not answer: nothing else depends on it.
  }
}

async function channelStatus($: EngineInterface, id: string, status: 'connected' | 'connecting' | 'disconnected' | 'error' | 'unconfigured', detail: string): Promise<void> {
  try {
    await $.mods.channelStatus({ id, status, detail })
  } catch {
    // The hub did not answer.
  }
}

// ── Sending ──────────────────────────────────────────────────────────────────────────────────────────

/** A message relay could not send: one line in this session's terminal, an event on the bus, a log line (R18). */
async function undelivered($: EngineInterface, rt: Runtime, input: { kind: RelayKind; channel: string; notice: string; reason: string; text: string }): Promise<void> {
  const reason = mask(input.reason, tokensOf(rt))
  $.ui.log(`relay: not delivered (${input.kind}): ${reason}`)
  const data: RelayUndelivered = { notice: input.notice, kind: input.kind, channel: input.channel, reason }
  await publish($, { topic: 'x.relay.undelivered', data })
  await log($, rt, { dir: 'failed', kind: input.kind, text: input.text, reason })
}

type Outgoing = { kind: RelayKind; text: string; channel?: string; notice?: string; buttons?: readonly RelayButton[] }

/**
 * Sends one message of a kind, if the switches let it (decide), through the session's bot for that app. Resolves
 * the sent message id, or undefined when held or not delivered. Never throws.
 */
async function sendOut($: EngineInterface, rt: Runtime, out: Outgoing): Promise<string | undefined> {
  const rule = rt.settings.kinds[out.kind]
  const decision = decide(out.kind, rt.settings, rule === 'away' ? await presence($) : undefined)
  if (!decision.send) {
    await log($, rt, { dir: 'held', kind: out.kind, text: out.text, reason: decision.reason })
    return undefined
  }
  const bot = out.channel === undefined ? homeBot(rt) : rt.bots.find(one => one.adapter.id === out.channel)
  const channel = bot?.adapter.id ?? out.channel ?? ADAPTERS[0]?.id ?? ''
  const fail = (reason: string) => undelivered($, rt, { kind: out.kind, channel, notice: out.notice ?? '', reason, text: out.text })
  if (bot === undefined) return void (await fail(`no token is set (${channel}Token)`))
  if (bot.ownerId === '') return void (await fail(`no owner id is set (${bot.adapter.id}OwnerId)`))
  const text = mask(out.text, tokensOf(rt))
  const sent = await bot.adapter.send(netOf($), bot.token, bot.ownerId, text, out.buttons)
  if (!sent.ok || sent.messageId === undefined) return void (await fail(sent.reason ?? 'not sent'))
  rt.sentIds = [...rt.sentIds, sentKey(bot.key, bot.ownerId, sent.messageId)].slice(-SENT_KEEP)
  await saveSelf($, rt)
  await log($, rt, { dir: 'sent', kind: out.kind, text })
  return sent.messageId
}

/** Sends the hub's notices one after the other, so they keep their order. */
async function flushOutbox($: EngineInterface, rt: Runtime): Promise<void> {
  await ensureStarted($, rt)
  if (rt.isSending) return
  rt.isSending = true
  try {
    await refreshTitle($, rt)
    for (let item = rt.outbox.shift(); item !== undefined; item = rt.outbox.shift()) {
      const kind = kindOf(item.notice)
      const buttons = rt.settings.feedback ? FEEDBACK_BUTTONS.map(([label, value]) => ({ label, data: feedbackData(item.notice.id, value) })) : undefined
      await sendOut($, rt, { kind, channel: item.channel, notice: item.notice.id, text: noticeText(kind, item.notice, where(rt)), ...(buttons === undefined ? {} : { buttons }) })
    }
  } finally {
    rt.isSending = false
  }
}

/** Claude Code's own moments (R21), sent in the background so the event is never held up. */
function sendLater($: EngineInterface, rt: Runtime, out: Outgoing): void {
  $.clock.after(0, () => {
    void ensureStarted($, rt)
      .then(() => sendOut($, rt, out))
      .catch(error => $.ui.log(`${NAME}: ${messageOf(error)}`, { to: 'debug' }))
  })
}

// ── Permissions from the phone (R8, R9) ──────────────────────────────────────────────────────────────

/** Waits a little without spending the hook's own budget (a process wait is not counted; a clock wait is). */
async function pause($: EngineInterface, signal: AbortSignal, budgetLeft: () => number): Promise<boolean> {
  const slept = await $.process.run(['sleep', String(PERMISSION_PACE_MS / 1000)], { timeoutMs: PERMISSION_PACE_MS * 3 }).catch(() => undefined)
  if (slept?.exitCode === 0) return true
  if (budgetLeft() < PERMISSION_PACE_MS + 1_500) return false
  return $.clock.sleep(PERMISSION_PACE_MS, { signal }).then(() => true, () => false)
}


// ── The leader: one session polls each bot for all ──────────────────────────────────────────────────

/** Renews, takes or follows a bot's lease. A taken lease is trusted only once read back on the next beat. */
async function tickLease($: EngineInterface, rt: Runtime, bot: Bot): Promise<void> {
  if (!rt.isInteractive || !rt.settings.enabled || bot.state !== 'ok' || rt.ended) return
  const now = await $.clock.now()
  const lease = parseLease(await readJson($, paths.lease(rt, bot)))
  const action = leaseAction(lease, rt.me, now)
  if (action === 'follow') return stepDown(bot)
  const next: Lease = { sessionId: rt.me, heartbeatAt: now, since: lease?.sessionId === rt.me ? lease.since : now }
  await writeJson($, paths.lease(rt, bot), next)
  if (action === 'take' && !bot.lead.isLeader) {
    bot.lead.isLeader = true
    bot.lead.isVerified = false
    return
  }
  if (!bot.lead.isVerified) {
    bot.lead.isLeader = true
    bot.lead.isVerified = true
    await startPolling($, rt, bot)
  }
}

function stepDown(bot: Bot): void {
  bot.lead.isLeader = false
  bot.lead.isVerified = false
  bot.lead.epoch += 1
  bot.lead.timer?.cancel()
  bot.lead.timer = undefined
}

async function startPolling($: EngineInterface, rt: Runtime, bot: Bot): Promise<void> {
  if (bot.lead.timer !== undefined) return
  const stored = await readJson($, paths.poll(rt, bot))
  const saved = isRecord(stored) ? stored : {}
  bot.lead.poll = {
    isReady: saved.isReady === true,
    offset: typeof saved.offset === 'string' ? saved.offset : '',
    seen: Array.isArray(saved.seen) ? saved.seen.map(String) : [],
    candidates: Array.isArray(saved.candidates) ? (saved.candidates.filter(isRecord) as { id: string; name: string }[]) : [],
    // Open note boxes survive a restart: a note typed into one later is still saved on its message (R23).
    notes: isRecord(saved.notes) ? Object.fromEntries(Object.entries(saved.notes).filter(([, id]) => typeof id === 'string')) as Record<string, string> : {},
  }
  bot.lead.epoch += 1
  schedulePoll($, rt, bot, 0)
}

function schedulePoll($: EngineInterface, rt: Runtime, bot: Bot, ms: number): void {
  bot.lead.timer?.cancel()
  const epoch = bot.lead.epoch
  bot.lead.timer = $.clock.after(ms, () => {
    bot.lead.timer = undefined
    void pollRound($, rt, bot, epoch).catch(error => $.ui.log(`${NAME}: poll failed: ${messageOf(error)}`, { to: 'debug' }))
  })
}

async function pollRound($: EngineInterface, rt: Runtime, bot: Bot, epoch: number): Promise<void> {
  if (bot.lead.epoch !== epoch || !bot.lead.isVerified || rt.ended) return
  const now = await $.clock.now()
  if (isLeaseTaken(parseLease(await readJson($, paths.lease(rt, bot))), rt.me, now)) return stepDown(bot)
  if (now >= bot.lead.backoffUntil) await pollUpdates($, rt, bot, epoch)
  if (bot.lead.epoch !== epoch) return
  schedulePoll($, rt, bot, Math.max(POLL_GAP_MS, bot.lead.backoffUntil - (await $.clock.now())))
}

/** Notes who wrote to the bot privately without being the owner: id and name only, never their words (R22). */
function learn(poll: PollState, items: readonly RelayUpdate[], ownerId: string): void {
  for (const up of items) {
    if (!up.isPrivate || up.from === ownerId || up.from === '') continue
    poll.candidates = [...poll.candidates.filter(one => one.id !== up.from), { id: up.from, name: oneLine(up.fromName, 40) }].slice(-CANDIDATES_KEEP)
  }
}

/**
 * Reads what is new for a bot. The first time it only learns who wrote (ids and names) and starts after the backlog,
 * so old messages are never replayed. The offset is saved before anything is handled: a crash loses a reply rather
 * than running it twice (Plagemes' rule).
 */
async function pollUpdates($: EngineInterface, rt: Runtime, bot: Bot, epoch: number): Promise<void> {
  const poll = bot.lead.poll ?? { isReady: false, offset: '', seen: [], candidates: [] }
  bot.lead.poll = poll
  const net = netOf($)
  const reply = await bot.adapter.updates(net, bot.token, poll.offset, poll.isReady ? POLL_WAIT_SECONDS : 0)
  if (bot.lead.epoch !== epoch) return
  if (!reply.ok) {
    bot.lead.backoffMs = backoff(bot.lead.backoffMs)
    bot.lead.backoffUntil = (await $.clock.now()) + bot.lead.backoffMs
    $.ui.log(`${NAME}: polling ${bot.adapter.title} failed: ${mask(reply.reason ?? '', tokensOf(rt))}`, { to: 'debug' })
    return
  }
  bot.lead.backoffMs = 0
  learn(poll, reply.items, bot.ownerId)
  poll.offset = reply.next
  if (!poll.isReady) {
    poll.isReady = true
    await writeJson($, paths.poll(rt, bot), poll)
    return
  }
  const fresh = reply.items.filter(one => !poll.seen.includes(one.key))
  if (fresh.length === 0 && reply.items.length === 0) return
  poll.seen = remember(poll.seen, fresh.map(one => one.key))
  await writeJson($, paths.poll(rt, bot), poll)
  const sessions = await readSessions($, rt)
  for (const up of fresh) {
    try {
      await handleUpdate($, rt, bot, sessions, up)
    } catch (error) {
      $.ui.log(`${NAME}: could not handle an update: ${messageOf(error)}`, { to: 'debug' })
    }
  }
}

/** One update: dropped (not the owner, R10), answered in the chat, or saved as feedback (R6, R23). Sends nothing on. */
async function handleUpdate($: EngineInterface, rt: Runtime, bot: Bot, sessions: SessionInfo[], up: RelayUpdate): Promise<void> {
  const poll = bot.lead.poll
  const routed = route(up, sessions, bot.ownerId, bot.key, poll?.notes ?? {})
  const net = netOf($)
  if ('drop' in routed) return
  if ('say' in routed) {
    if (routed.tapId !== undefined) await bot.adapter.answerTap(net, bot.token, routed.tapId, routed.say)
    else await bot.adapter.send(net, bot.token, up.chat, routed.say, undefined, up.messageId)
    return
  }
  if ('note' in routed) {
    await bot.adapter.answerTap(net, bot.token, routed.tapId, '')
    const asked = await bot.adapter.askNote(net, bot.token, up.chat, routed.note.messageId, SAY.notePrompt(routed.note.about ?? ''), SAY.notePlaceholder)
    if (asked.ok && asked.messageId !== undefined && poll !== undefined) {
      poll.notes = Object.fromEntries([...Object.entries(poll.notes ?? {}), [asked.messageId, routed.note.messageId]].slice(-NOTES_KEEP))
      await writeJson($, paths.poll(rt, bot), poll)
    }
    return
  }
  const mark = routed.save
  const row: RelayFeedback = {
    at: await $.clock.now(),
    kind: mark.kind,
    value: mask(mark.value, tokensOf(rt)),
    channel: bot.adapter.id,
    messageId: mark.messageId,
    ...(mark.about === undefined ? {} : { message: oneLine(mask(mark.about, tokensOf(rt)), 200) }),
    ...(mark.notice === undefined || mark.notice === '' ? {} : { notice: mark.notice }),
    ...(routed.sender === undefined ? {} : { project: routed.sender.project, session: routed.sender.id }),
  }
  await writeLines($, paths.feedback(rt, bot), [...(await readLines($, paths.feedback(rt, bot))), row])
  if (routed.tapId !== undefined) await bot.adapter.answerTap(net, bot.token, routed.tapId, SAY.saved(mark.value))
  else if (mark.kind === 'note') await bot.adapter.send(net, bot.token, up.chat, SAY.noteSaved, undefined, up.messageId)
}

// ── Inboxes: one file per leader that writes to a session ────────────────────────────────────────────

async function readInbox($: EngineInterface, rt: Runtime, sessionId: string): Promise<{ writer: string; entry: InboxEntry }[]> {
  const posted: { writer: string; entry: InboxEntry }[] = []
  for (const file of await $.fs.list(paths.inboxDir(rt, sessionId)).catch(() => [])) {
    if (file.kind !== 'file' || !file.name.endsWith('.jsonl')) continue
    const writer = file.name.slice(0, -'.jsonl'.length)
    for (const line of await readLines($, paths.inboxFrom(rt, sessionId, writer))) if (isRecord(line)) posted.push({ writer, entry: line as unknown as InboxEntry })
  }
  return posted
}

/** Appends an entry to a session's inbox, in this leader's own file, dropping what that session has consumed. */
async function deliverTo($: EngineInterface, rt: Runtime, sessionId: string, entry: Omit<InboxEntry, 'seq'>): Promise<void> {
  const posted = await readInbox($, rt, sessionId)
  if (posted.some(one => one.entry.key === entry.key)) return
  const done = await readJson($, paths.done(rt, sessionId))
  const fromDone = isRecord(done) && isRecord(done.from) ? done.from[rt.me] : undefined
  const consumed = typeof fromDone === 'number' ? fromDone : 0
  const mine = posted.filter(one => one.writer === rt.me).map(one => one.entry)
  const seq = Math.max(consumed, ...mine.map(line => line.seq)) + 1
  await writeLines($, paths.inboxFrom(rt, sessionId, rt.me), [...mine.filter(line => line.seq > consumed), { ...entry, seq }])
  if (sessionId === rt.me) await consumeInbox($, rt)
}

/** Reads this session's inbox and handles each new entry once (by writer and seq, and by key across writers). */
async function consumeInbox($: EngineInterface, rt: Runtime): Promise<void> {
  if (rt.isConsuming || rt.me === '' || rt.dir === '') return
  rt.isConsuming = true
  try {
    const posted = (await readInbox($, rt, rt.me)).sort((a, b) => a.entry.at - b.entry.at || a.entry.seq - b.entry.seq)
    for (const { writer, entry } of posted) {
      if (entry.seq <= (rt.doneFrom[writer] ?? 0)) continue
      const isSeen = rt.doneKeys.includes(entry.key)
      rt.doneFrom = { ...rt.doneFrom, [writer]: entry.seq }
      if (!isSeen) rt.doneKeys = [...rt.doneKeys, entry.key].slice(-SENT_KEEP)
      await writeJson($, paths.done(rt, rt.me), { from: rt.doneFrom, keys: rt.doneKeys })
      if (!isSeen) await handleEntry($, rt, entry)
    }
  } finally {
    rt.isConsuming = false
  }
}

/** A reply becomes the owner's prompt in this session (queued while Claude works); a tap settles its request. */
async function handleEntry($: EngineInterface, rt: Runtime, entry: InboxEntry): Promise<void> {
  if (entry.kind === 'tap') {
    if (entry.requestId !== undefined && entry.verdict !== undefined && rt.waiting.has(entry.requestId)) rt.answers.set(entry.requestId, entry.verdict)
    return
  }
  const text = (entry.text ?? '').trim()
  if (text === '') return
  await log($, rt, { dir: 'in', kind: 'reply', text })
  await publish($, { topic: 'channel.inbound', data: { channel: entry.channel, from: 'owner', text: oneLine(mask(text, tokensOf(rt)), 400), isOwner: true } })
  // Submitted from a timer: a hook may not submit while it holds the turn (docs/ARCHITECTURE.md section 2).
  $.clock.after(0, () => {
    void $.prompt.submit({ text, asUser: true }).catch(error => $.ui.log(`${NAME}: the reply could not become a prompt: ${messageOf(error)}`, { to: 'debug' }))
  })
}

// ── Lifecycle ────────────────────────────────────────────────────────────────────────────────────────

/** Checks each bot's token with its app (R13) and tells the hub how the channel stands. */
async function checkBots($: EngineInterface, rt: Runtime): Promise<void> {
  const net = netOf($)
  for (const adapter of ADAPTERS) {
    const bot = rt.bots.find(one => one.adapter.id === adapter.id)
    if (!rt.settings.enabled) {
      await channelStatus($, adapter.id, 'disconnected', 'relay is off (enabled = false)')
      continue
    }
    if (bot === undefined) {
      await channelStatus($, adapter.id, 'unconfigured', `no token: set ${adapter.id}Token (README, Setup)`)
      continue
    }
    if (bot.state !== 'unchecked') continue
    const checked = await adapter.check(net, bot.token)
    // A bot the network could not reach stays unchecked, so the next heartbeat checks it again.
    bot.state = checked.ok ? 'ok' : checked.isUnreachable ? 'unchecked' : 'rejected'
    bot.reason = mask(checked.reason ?? '', tokensOf(rt))
    bot.name = checked.name
    if (checked.ok) bot.key = `${adapter.id}-${checked.botId}`
    if (!checked.ok && checked.isUnreachable) await channelStatus($, adapter.id, 'error', `not checked yet, will retry: ${bot.reason}`)
    else if (!checked.ok) await channelStatus($, adapter.id, 'error', `token rejected: ${bot.reason}`)
    else if (bot.ownerId === '') await channelStatus($, adapter.id, 'unconfigured', `${checked.name}: no owner id (${adapter.id}OwnerId); run /relay setup`)
    else await channelStatus($, adapter.id, 'connected', checked.name)
  }
}

async function startUp($: EngineInterface, rt: Runtime): Promise<void> {
  rt.home = ((await $.env.get('HOME').catch(() => undefined)) ?? '').replace(/\/+$/, '')
  rt.dir = `${rt.home}/${STATE_DIR}`
  rt.me = await $.session.id()
  rt.root = await $.session.root().catch(() => '')
  rt.project = rt.root.split('/').filter(Boolean).at(-1) ?? 'project'
  for (const adapter of ADAPTERS) {
    const bot = readBot(rt.options, adapter.id, rt.problems)
    const chosen = tokenFor(bot, rt.root, rt.home)
    if (chosen.token === '') continue
    rt.bots.push({
      adapter,
      token: chosen.token,
      folder: chosen.folder,
      ownerId: bot.ownerId,
      key: `${adapter.id}-unchecked`,
      name: '',
      state: 'unchecked',
      reason: '',
      lead: { isLeader: false, isVerified: false, timer: undefined, epoch: 0, backoffMs: 0, backoffUntil: 0, poll: undefined },
    })
  }
  const done = await readJson($, paths.done(rt, rt.me))
  if (isRecord(done)) {
    rt.doneFrom = isRecord(done.from) ? Object.fromEntries(Object.entries(done.from).filter((pair): pair is [string, number] => typeof pair[1] === 'number')) : {}
    rt.doneKeys = Array.isArray(done.keys) ? done.keys.map(String) : []
  }
  for (const problem of rt.problems) $.ui.log(`${NAME}: ${problem}`, { to: 'debug' })
  try {
    for (const adapter of ADAPTERS) await $.mods.registerChannel({ id: adapter.id, title: adapter.title, audience: 'me', delivery: 'push', status: 'connecting' })
    await $.mods.hello({ version: '0.1.0', publishes: ['channel.inbound', 'approval.answered', 'x.relay.undelivered'], consumes: [] })
  } catch (error) {
    $.ui.log(`${NAME}: the hub did not answer: ${messageOf(error)}`, { to: 'debug' })
  }
  if (!rt.settings.enabled) return checkBots($, rt)
  await saveSelf($, rt)
  await checkBots($, rt)
  if (!rt.isInteractive) return
  rt.timers.push($.clock.every(HEARTBEAT_MS, () => void heartbeat($, rt).catch(error => $.ui.log(`${NAME}: ${messageOf(error)}`, { to: 'debug' }))))
  rt.timers.push($.clock.every(INBOX_MS, () => void consumeInbox($, rt).catch(() => undefined)))
  for (const bot of rt.bots) await tickLease($, rt, bot)
}

/** Every ten seconds: this session's file (its heartbeat) and each bot's lease. */
async function heartbeat($: EngineInterface, rt: Runtime): Promise<void> {
  if (rt.settings.enabled && rt.bots.some(bot => bot.state === 'unchecked')) await checkBots($, rt)
  await saveSelf($, rt)
  for (const bot of rt.bots) await tickLease($, rt, bot)
}

/** Start-up, once per load: after session.start has returned, or at the first /relay or message, whichever is first. */
function ensureStarted($: EngineInterface, rt: Runtime): Promise<void> {
  rt.started ??= startUp($, rt).catch(error => $.ui.log(`${NAME}: start-up failed: ${messageOf(error)}`, { to: 'debug' }))
  return rt.started
}

async function onSessionEnd($: EngineInterface, rt: Runtime): Promise<void> {
  rt.ended = true
  for (const timer of rt.timers) timer.cancel()
  for (const bot of rt.bots) {
    // Released only while it still names this session: a session that lost the lease must not clear the new leader's.
    if (bot.lead.isLeader && parseLease(await readJson($, paths.lease(rt, bot)))?.sessionId === rt.me) await writeJson($, paths.lease(rt, bot), { sessionId: '', heartbeatAt: 0, since: 0 })
    stepDown(bot)
  }
  await saveSelf($, rt)
}

// ── /relay ───────────────────────────────────────────────────────────────────────────────────────────

const USAGE = ['/relay setup   find your user id and check the bot', '/relay status  each bot, the leader, the last messages sent and held', '/relay test    send a test message'].join('\n')

async function leaderOf($: EngineInterface, rt: Runtime, bot: Bot): Promise<string> {
  const lease = parseLease(await readJson($, paths.lease(rt, bot)))
  const now = await $.clock.now()
  if (lease === null || isLeaseTaken(lease, '', now) === false) return 'none'
  if (lease.sessionId === rt.me) return 'this session'
  const session = asSession(await readJson($, paths.session(rt, lease.sessionId)))
  return `session ${lease.sessionId.slice(0, 8)}${session === null ? '' : ` (${session.project})`}`
}

async function statusText($: EngineInterface, rt: Runtime): Promise<string> {
  const net = netOf($)
  const lines = [`relay: ${rt.settings.enabled ? 'on' : 'off (enabled = false): nothing is sent'}`, `Kinds: ${KINDS.map(kind => `${kind} ${rt.settings.kinds[kind]}`).join(' · ')}`]
  for (const adapter of ADAPTERS) {
    const bot = readBot(rt.options, adapter.id)
    const mine = rt.bots.find(one => one.adapter.id === adapter.id)
    lines.push(`${adapter.title}:`)
    const tokens = allTokens(bot)
    if (tokens.length === 0) lines.push(`  no token set (${adapter.id}Token)`)
    for (const one of tokens) {
      const checked = await adapter.check(net, one.token)
      const state = checked.ok ? `${checked.name} (connected)` : `rejected: ${mask(checked.reason ?? '', tokensOf(rt))}`
      lines.push(`  ${one.where}: ${state}${mine?.token === one.token ? ' ← this session' : ''}`)
    }
    lines.push(`  owner: ${bot.ownerId === '' ? `not set (${adapter.id}OwnerId; /relay setup)` : bot.ownerId}`)
    if (mine !== undefined && mine.state === 'ok') lines.push(`  reads replies: ${await leaderOf($, rt, mine)}`)
  }
  const rows = (await readLines($, paths.log(rt))).filter(isRecord) as unknown as LogEntry[]
  const clock = (at: number): string => new Date(at).toISOString().slice(11, 16)
  const show = (dir: LogEntry['dir'], title: string) => {
    const last = rows.filter(row => row.dir === dir).slice(-STATUS_SHOWS)
    lines.push(`${title}:${last.length === 0 ? ' none' : ''}`, ...last.map(row => `  ${clock(row.at)} ${row.kind}: ${oneLine(row.text, 70)}${row.reason === undefined ? '' : ` — ${row.reason}`}`))
  }
  show('sent', 'Last sent')
  show('held', 'Last held')
  show('failed', 'Last not delivered')
  if (rt.problems.length > 0) lines.push('Settings problems:', ...rt.problems.map(problem => `  ${problem}`))
  return lines.join('\n')
}

async function setupText($: EngineInterface, rt: Runtime): Promise<string> {
  const net = netOf($)
  const lines: string[] = []
  for (const adapter of ADAPTERS) {
    const bot = rt.bots.find(one => one.adapter.id === adapter.id)
    if (bot === undefined) {
      lines.push(`${adapter.title}: no token. Create a bot (README, Setup), then set ${adapter.id}Token in /config.`)
      continue
    }
    const checked = await adapter.check(net, bot.token)
    if (!checked.ok) {
      lines.push(`${adapter.title}: the token was rejected (${mask(checked.reason ?? '', tokensOf(rt))}). Check it with the app, then set it again.`)
      continue
    }
    lines.push(`${adapter.title}: ${checked.name} is reachable.`)
    if (bot.ownerId !== '') {
      lines.push(`Owner: ${bot.ownerId}. Only this user's replies and taps reach a session. Next: /relay test`)
      continue
    }
    // Who wrote to the bot: from the leader's file while one polls; else one look that confirms nothing.
    const key = `${adapter.id}-${checked.botId}`
    const lease = parseLease(await readJson($, `${rt.dir}/lease-${key}.json`))
    let candidates: { id: string; name: string }[] = []
    if (isLeaseTaken(lease, '', await $.clock.now())) {
      const stored = await readJson($, `${rt.dir}/poll-${key}.json`)
      candidates = isRecord(stored) && Array.isArray(stored.candidates) ? (stored.candidates.filter(isRecord) as { id: string; name: string }[]) : []
    } else {
      const peek = await adapter.updates(net, bot.token, '', 0)
      const poll: PollState = { isReady: false, offset: '', seen: [], candidates: [] }
      learn(poll, peek.items, '')
      candidates = poll.candidates
    }
    lines.push(`No owner id yet. Send your bot any message, then run /relay setup again.`)
    if (candidates.length > 0) {
      lines.push('Ids that wrote to the bot (id and name only):', ...candidates.map(one => `  ${one.id} — ${one.name}`))
      lines.push(`If one is yours, set ${adapter.id}OwnerId to it in /config. relay never picks one for you.`)
    }
  }
  return lines.join('\n')
}

async function testMessage($: EngineInterface, rt: Runtime): Promise<string> {
  if (!rt.settings.enabled) return 'relay is off (enabled = false): turn it on in /config first.'
  const bot = homeBot(rt)
  if (bot === undefined) return 'No token is set: run /relay setup.'
  if (bot.ownerId === '') return 'No owner id is set: run /relay setup.'
  const sent = await bot.adapter.send(netOf($), bot.token, bot.ownerId, SAY.test(where(rt)))
  if (!sent.ok) return `Not delivered: ${mask(sent.reason ?? '', tokensOf(rt))}`
  return `Sent a test message through ${bot.name || bot.adapter.title}.`
}

async function runRelay($: EngineInterface, rt: Runtime, args: string): Promise<string> {
  await ensureStarted($, rt)
  const word = args.trim().split(/\s+/)[0] ?? ''
  if (word === 'setup') return setupText($, rt)
  if (word === 'status') return statusText($, rt)
  if (word === 'test') return testMessage($, rt)
  return USAGE
}

async function registerCommand($: EngineInterface): Promise<void> {
  try {
    await $.command.register({ name: 'relay', description: 'relay: send Claude Code moments to your phone (setup, status, test)', argumentHint: 'setup | status | test', immediate: true })
  } catch (error) {
    $.ui.log(`${NAME}: /relay was not registered (${messageOf(error)}).`)
  }
}

// ── The wiring ───────────────────────────────────────────────────────────────────────────────────────

export const register: Register = (on, options) => {
  const rt = newRuntime(options)

  on('session.start', async ($, e, next) => {
    // Set before `next`: a hub notice delivered meanwhile can start the session up, which must already know this.
    rt.isInteractive = e.isInteractive
    const started = await next(e)
    await registerCommand($)
    // Start-up (the hub, the network, files) waits until session.start has returned.
    $.clock.after(START_DELAY_MS, () => void ensureStarted($, rt))
    return started
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') return next(e)
    try {
      await onSessionEnd($, rt)
    } catch (error) {
      $.ui.log(`${NAME}: ${messageOf(error)}`, { to: 'debug' })
    }
    return next(e)
  })

  on('command.run', { command: 'relay' }, async ($, e) => {
    try {
      return { text: await runRelay($, rt, e.args) }
    } catch (error) {
      return { text: `/relay failed: ${mask(messageOf(error), tokensOf(rt))}` }
    }
  })

  // The hub hands a notice to one of relay's channels (R1): queue it, answer at once, send in the background (R19).
  on('mods.deliver', async ($, e, next) => {
    if (!ADAPTERS.some(adapter => adapter.id === e.channel)) return next(e)
    rt.outbox.push({ channel: e.channel, notice: e.notice })
    $.clock.after(0, () => void flushOutbox($, rt).catch(error => $.ui.log(`${NAME}: ${messageOf(error)}`, { to: 'debug' })))
    return { value: { isDelivered: true } }
  }).catch(($, e, next) => next(e))

  // Claude Code waits on the owner (R21): a permission prompt, a question, a dialog. session.state is the engine's own
  // record, which an org plugin answering classic.Notification or classic.PermissionRequest first cannot skip (found in
  // a real trial: cc-plugin-sec-default). Notice only: the answer is given at the keyboard (an org plugin refuses a
  // personal mod's allow, so relay offers no buttons). One message per wait, not one per tool call.
  on('session.state', async ($, e, next) => {
    const result = await next(e)
    const { now, tell } = waitNotice(e, rt.waitingFor)
    rt.waitingFor = now
    if (tell !== undefined) await refreshTitle($, rt)
    if (tell !== undefined) sendLater($, rt, { kind: tell.kind, text: claudeText(tell.kind, tell.detail, where(rt)) })
    return result
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && rt.turnStartedAt === undefined) rt.turnStartedAt = await $.clock.now()
    return next(e)
  })

  // A main-chat turn ends (turn.complete, the engine's own event: an org plugin answering classic.Stop first cannot
  // skip it). "done" once it ran at least doneAfterSeconds; "failed" when an API error ended it, whatever its length (R21).
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    rt.turnStartedAt = undefined
    if (e.reason === 'error' || (e.reason === 'answer' && e.durationMs >= rt.settings.doneAfterMs)) await refreshTitle($, rt)
    if (e.reason === 'error') sendLater($, rt, { kind: 'done', text: claudeText('failed', e.answer, where(rt)) })
    else if (e.reason === 'answer' && e.durationMs >= rt.settings.doneAfterMs) sendLater($, rt, { kind: 'done', text: claudeText('done', e.answer, where(rt)) })
    return result
  }).catch(($, e, next) => next(e))
}
