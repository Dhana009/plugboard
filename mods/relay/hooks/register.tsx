// relay: wires Claude Code's and the hub's events to the parts (kinds, format, lease, routing, the adapters) and
// does every file and network call for them. The patterns (one poller per bot, inbox files with one writer per
// file, reply routing by the sent message's id, the classic.PermissionRequest wait with a per-request id) are
// adapted from Plagemes, claude-mods telegram-bridge (MIT), hooks/register.tsx.
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { RelayAdapter, RelayButton, RelayFeedback, RelayKind, RelayNet, RelayUndelivered, RelayUpdate } from '../types'
import { ADAPTERS } from './adapters/index'
import { LeaseLost, addPending, askedTags, guard, inboxPaths, markDone, readAsks, resortUnsorted, retryMissing, retryPending, sizeOf, takeMessage, takeTap } from './collector'
import type { Context, Io, Reader } from './collector'
import {
  CANDIDATES_KEEP,
  COLLECT_LOG_KEEP,
  COLLECT_READER,
  COLLECT_ROUNDS,
  CURL_TIMEOUT_MS,
  HTTP_FILE_TIMEOUT_MS,
  JOB_NAME,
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
import { SAY, claudeText, mask, noticeText, oneLine, pickTitle, senderLine, unmark } from './format'
import { chatKey, needsSenderLine, parseLastSent } from './burst'
import type { LastSent } from './burst'
import type { Where } from './format'
import { UNSORTED, doneKeys, isOwnerMessage, joinBase64, localTime, mailKeys, parseItemsState, parsePending, routeTags } from './inbox'
import type { Entry } from './inbox'
import { decide, kindOf, waitNotice } from './kinds'
import { backoff, isLeaseTaken, leaseAction, parseLease, remember } from './lease'
import type { Lease } from './lease'
import { feedbackData, isLive, route, sentKey } from './routing'
import type { FeedbackValue } from './routing'
import type { SessionInfo } from './routing'
import { FAILING_FILE, REMOVED_ITSELF, jobFor, jobPaths } from './schedule'
import type { Platform } from './schedule'
import { baseNameOf } from './shared/paths'
import { addRoute, removeBot } from './inboxSetup'
import { TOKEN_FILE, TOKEN_FILE_TEMPLATE, parseTokenFile, withTokens } from './tokenFile'
import { KINDS, SAME_AS_DONE, allTokens, homeOf, readBot, readInboxSettings, readSettings, routeOf, tokenFor } from './settings'
import type { InboxRoute, InboxSettings, Settings } from './settings'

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
  /** This session sends through it (its token is the session's own, R11, R12). A bot read only as an inbox sends nothing. */
  sends: boolean
  /** Its token came from bots.env, as the bot notices go out through when no option applies (token file v1.1). */
  fromFile: boolean
  /** Its route in inboxRoutes, once checked: it is then an inbox bot, read whatever `enabled` says (inbox v1). */
  inbox: InboxRoute | undefined
  lead: { isLeader: boolean; isVerified: boolean; timer: Timer | undefined; epoch: number; backoffMs: number; backoffUntil: number; poll: PollState | undefined; queue: Promise<void> }
}

/** One line of a session's inbox (`inbox/<session>/<leader>.jsonl`): a reply or a tap the leader routed to it. */
type InboxEntry = { seq: number; key: string; at: number; channel: string; kind: 'reply' | 'tap'; text?: string; requestId?: string; verdict?: 'allow' | 'deny' }

/** One line of a session's log (`log/<session>.jsonl`): what went out, what was held and why, what failed. */
type LogEntry = { at: number; dir: 'sent' | 'held' | 'failed' | 'in'; kind: string; text: string; reason?: string }

/** Everything this load knows: one per session, passed to every top-level function. */
type Runtime = {
  settings: Settings
  inbox: InboxSettings
  /** A run of `/relay collect` the OS job started (COLLECT_ENV): it writes no session file and says nothing to the hub. */
  isCollectRun: boolean
  /** The plugin each message this session sent carries (its sent key → the notice's source), for the sorter's rule 1. */
  sources: Record<string, string>
  /** The hub notice each message this session sent carried (its sent key → the notice's id): a reply to it names it (relay-phone-v1, 13). */
  notices: Record<string, string>
  /** The last message this session sent to each chat, and from whom (relay-phone-v1.1, 15). */
  lastSent: LastSent
  options: Readonly<Record<string, unknown>>
  problems: string[]
  /** The bots.env token notices go out through when no option applies: the one bot, the one marked # notices, else the first ('' with none). */
  fileSender: string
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
  const problems = [...settings.problems]
  const inbox = readInboxSettings(options, problems)
  return {
    settings,
    inbox,
    isCollectRun: false,
    sources: {},
    notices: {},
    lastSent: {},
    options,
    problems,
    fileSender: '',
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
/** The bot this session sends through for an app (inbox-only bots send nothing). */
const sendingBot = (rt: Runtime, app: string): Bot | undefined => rt.bots.find(bot => bot.sends && bot.adapter.id === app)
/** The bot Claude Code's own moments go through: the first app with a token. */
const homeBot = (rt: Runtime): Bot | undefined => rt.bots.find(bot => bot.sends)
/** Who a bot's notices go to: the owner id in the settings now, so an id /relay inbox just saved counts at once (token file v1.1). */
const ownerOf = (rt: Runtime, bot: Bot): string => bot.ownerId || readBot(rt.options, bot.adapter.id).ownerId
/** Where the sending bot's token comes from, in the settings' words (never the token). */
const fromWhere = (bot: Bot): string => (bot.fromFile ? TOKEN_FILE : bot.folder ?? `${bot.adapter.id}Token`)

function newBot(adapter: RelayAdapter, token: string, ownerId: string, sends: boolean, folder?: string, fromFile = false): Bot {
  return {
    adapter,
    token,
    folder,
    ownerId,
    key: `${adapter.id}-unchecked`,
    name: '',
    state: 'unchecked',
    reason: '',
    sends,
    fromFile,
    inbox: undefined,
    lead: { isLeader: false, isVerified: false, timer: undefined, epoch: 0, backoffMs: 0, backoffUntil: 0, poll: undefined, queue: Promise.resolve() },
  }
}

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

/**
 * Like readJson, but a file that is there and cannot be read is an error (the caller must not go on from an empty list and
 * overwrite it; the next poll tries again). A file that reads but is not JSON (a cut-off write) is kept aside as
 * `<file>.damaged-<time>` and read as empty, so one damaged file cannot stop the bot being read for good.
 */
async function readKept($: EngineInterface, path: string): Promise<unknown> {
  // exists itself failing is an unreadable file, never a missing one: it throws, and nothing is overwritten.
  if (!(await $.fs.exists(path))) return undefined
  const text = await $.fs.read(path)
  try {
    return JSON.parse(text) as unknown
  } catch {
    // Kept aside (/relay status lists it) and read as empty: one damaged file must not stop the bot for good. The
    // offset is in the poll file, so no message whose item was not written is passed because of this.
    const aside = `${path}.damaged-${await $.clock.now()}`
    await $.fs.rename(path, aside)
    $.ui.log(`${NAME}: ${path} was not readable JSON; kept as ${aside} and started again from empty`, { to: 'debug' })
    return undefined
  }
}

/** Writes a reader's file whole or not at all (aside, then moved into place), so a cut write never damages it. */
async function writeWhole($: EngineInterface, path: string, value: unknown): Promise<void> {
  const aside = `${path}.${Math.random().toString(36).slice(2, 10)}.tmp`
  await $.fs.write(aside, JSON.stringify(value))
  await $.fs.rename(aside, path)
}

async function writeJson($: EngineInterface, path: string, value: unknown): Promise<void> {
  try {
    await writeWhole($, path, value)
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
  if (rt.me === '' || rt.dir === '' || rt.isCollectRun) return
  const info: SessionInfo = { id: rt.me, project: rt.project, lastSeen: await $.clock.now(), ended: rt.ended, sentIds: rt.sentIds, waiting: [...rt.waiting], sources: rt.sources, notices: rt.notices, lastSent: rt.lastSent }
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
        ...(isRecord(value.sources) ? { sources: Object.fromEntries(Object.entries(value.sources).filter((pair): pair is [string, string] => typeof pair[1] === 'string')) } : {}),
        ...(isRecord(value.notices) ? { notices: Object.fromEntries(Object.entries(value.notices).filter((pair): pair is [string, string] => typeof pair[1] === 'string')) } : {}),
        ...(isRecord(value.lastSent) ? { lastSent: parseLastSent(value.lastSent) } : {}),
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
  if (rt.dir === '' || rt.me === '' || rt.isCollectRun) return
  const row: LogEntry = { at: await $.clock.now(), ...entry, text: oneLine(mask(unmark(entry.text), tokensOf(rt)), 200) }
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

/** `sender`: the plugin a notice is from; its "from <plugin>" line goes in front of `text` on a burst's first message only. */
type Outgoing = { kind: RelayKind; text: string; channel?: string; notice?: string; source?: string; sender?: string; buttons?: readonly RelayButton[] }

/**
 * Sends one message of a kind, if the switches let it (decide), through the session's bot for that app. Resolves
 * the sent message id, or undefined when held or not delivered. Never throws.
 */
async function sendOut($: EngineInterface, rt: Runtime, out: Outgoing): Promise<string | undefined> {
  const rule = rt.settings.kinds[out.kind]
  const decision = decide(out.kind, rt.settings, rule === 'away' ? await presence($) : undefined)
  const withSender = out.sender === undefined ? out.text : `${senderLine(out.sender)}\n${out.text}`
  if (!decision.send) {
    await log($, rt, { dir: 'held', kind: out.kind, text: withSender, reason: decision.reason })
    return undefined
  }
  const bot = out.channel === undefined ? homeBot(rt) : sendingBot(rt, out.channel)
  const channel = bot?.adapter.id ?? out.channel ?? ADAPTERS[0]?.id ?? ''
  const fail = (reason: string) => undelivered($, rt, { kind: out.kind, channel, notice: out.notice ?? '', reason, text: out.text })
  if (bot === undefined) return void (await fail(`no token is set (${channel}Token)`))
  const owner = ownerOf(rt, bot)
  if (owner === '') return void (await fail(`no owner id is set (${bot.adapter.id}OwnerId)`))
  const chat = chatKey(bot.key, owner)
  // Every session's record of this chat, its own newest: a restart or a second session still knows the burst (v1.1, 15).
  const others = out.sender === undefined ? [] : (await readSessions($, rt)).filter(one => one.id !== rt.me).map(one => one.lastSent)
  const isFirst = out.sender !== undefined && needsSenderLine([...others, rt.lastSent], chat, out.sender, await $.clock.now(), rt.settings.senderLineMs)
  const text = mask(isFirst ? withSender : out.text, tokensOf(rt))
  const sent = await bot.adapter.send(netOf($), bot.token, owner, text, out.buttons)
  if (!sent.ok || sent.messageId === undefined) return void (await fail(sent.reason ?? 'not sent'))
  rt.lastSent = { ...rt.lastSent, [chat]: { sender: out.sender ?? '', at: await $.clock.now() } }
  const key = sentKey(bot.key, owner, sent.messageId)
  rt.sentIds = [...rt.sentIds, key].slice(-SENT_KEEP)
  if (out.source !== undefined && out.source !== '') rt.sources = Object.fromEntries([...Object.entries(rt.sources), [key, out.source]].slice(-SENT_KEEP))
  if (out.notice !== undefined && out.notice !== '') rt.notices = Object.fromEntries([...Object.entries(rt.notices), [key, out.notice]].slice(-SENT_KEEP))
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
      await sendOut($, rt, { kind, channel: item.channel, notice: item.notice.id, source: item.notice.source, sender: item.notice.source, text: noticeText(kind, item.notice, false), ...(buttons === undefined ? {} : { buttons }) })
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
  if (!rt.isInteractive || bot.state !== 'ok' || rt.ended) return
  // A bot this session sends through is read while relay is on; an inbox bot whatever enabled says (it is the sending
  // switch), but never with no owner id: every message would be dropped and confirmed, so it is not read at all, and
  // /relay setup's look (no offset, no wait) still finds who wrote.
  if (bot.inbox !== undefined ? bot.ownerId === '' : !(bot.sends && rt.settings.enabled)) return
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
  // A collect run may have read the bot since this session last did: start from the poll file, not from memory.
  bot.lead.poll = await readPoll($, rt, bot)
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
  if (now >= bot.lead.backoffUntil) {
    try {
      await pollUpdates($, rt, bot, epoch)
    } catch (error) {
      // A file error must not end polling (the heartbeat would keep the lease and nobody would read the bot): wait, then try again.
      bot.lead.backoffMs = backoff(bot.lead.backoffMs)
      bot.lead.backoffUntil = (await $.clock.now()) + bot.lead.backoffMs
      $.ui.log(`${NAME}: poll failed: ${messageOf(error)}`, { to: 'debug' })
    }
  }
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
  if (bot.inbox !== undefined) {
    await withBot(bot, () => takeUpdates($, rt, bot, poll, reply.items, reply.next, leaderCheck($, rt, bot, epoch)))
    return
  }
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
      await handleUpdate($, rt, bot, poll, sessions, up)
    } catch (error) {
      $.ui.log(`${NAME}: could not handle an update: ${messageOf(error)}`, { to: 'debug' })
    }
  }
}

/** One update: dropped (not the owner, R10), answered in the chat, or saved as feedback (R6, R23). Sends nothing on. */
async function handleUpdate($: EngineInterface, rt: Runtime, bot: Bot, poll: PollState, sessions: SessionInfo[], up: RelayUpdate): Promise<void> {
  const routed = route(up, sessions, bot.ownerId, bot.key, poll.notes ?? {})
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
    if (asked.ok && asked.messageId !== undefined) {
      poll.notes = Object.fromEntries([...Object.entries(poll.notes ?? {}), [asked.messageId, routed.note.messageId]].slice(-NOTES_KEEP))
      await writeJson($, paths.poll(rt, bot), poll)
    }
    return
  }
  const mark = routed.save
  // A note answering a plugin's notice names that notice, as a tap does (relay-phone-v1, 13).
  const notice = mark.notice ?? noticeOfSent(sessions, sentKey(bot.key, up.chat, mark.messageId))
  const row: RelayFeedback = {
    at: await $.clock.now(),
    kind: mark.kind,
    value: mask(mark.value, tokensOf(rt)),
    channel: bot.adapter.id,
    messageId: mark.messageId,
    ...(mark.about === undefined ? {} : { message: oneLine(mask(mark.about, tokensOf(rt)), 200) }),
    ...(notice === undefined || notice === '' ? {} : { notice }),
    ...(routed.sender === undefined ? {} : { project: routed.sender.project, session: routed.sender.id }),
  }
  // Added to the file's text as it is: a failed read or a line that does not parse must never wipe earlier feedback.
  const file = paths.feedback(rt, bot)
  const kept = (await $.fs.exists(file).catch(() => true)) ? await $.fs.read(file).catch(() => undefined) : ''
  if (kept === undefined) $.ui.log(`${NAME}: feedback was not saved: ${file} could not be read`, { to: 'debug' })
  else await $.fs.write(file, `${kept}${kept === '' || kept.endsWith('\n') ? '' : '\n'}${JSON.stringify(row)}\n`).catch(error => $.ui.log(`${NAME}: could not write ${file}: ${messageOf(error)}`, { to: 'debug' }))
  if (routed.tapId !== undefined) await bot.adapter.answerTap(net, bot.token, routed.tapId, SAY.saved(mark.value))
  else if (mark.kind === 'note') await bot.adapter.send(net, bot.token, up.chat, SAY.noteSaved, undefined, up.messageId)
}

// ── The inbox (inbox v1): collector.ts does the work, with the files and the network handed to it here ──────────

/** One piece of inbox work at a time per bot (a poll and the done check share the reader's file). */
function withBot<T>(bot: Bot, work: () => Promise<T>): Promise<T> {
  const run = bot.lead.queue.then(work)
  bot.lead.queue = run.then(() => undefined, () => undefined)
  return run
}

/** The files, the network and the hub, as the collector gets them; every reason it sees is masked. */
function ioOf($: EngineInterface, rt: Runtime): Io {
  const hide = (text: string): string => mask(text, tokensOf(rt))
  return {
    net: netOf($),
    now: () => $.clock.now(),
    read: path => $.fs.read(path).then(text => text, () => undefined),
    write: async (path, data) => void (await $.fs.write(path, data)),
    version: path => $.fs.stat(path).then(stat => stat.version ?? 0, () => 0),
    // A write kept waiting by another session's (ELOCKED) is a miss: the caller reads and tries again.
    writeAt: (path, text, version) => $.fs.write(path, text, { ifVersion: version }).then(result => result.isSet, () => false),
    exists: path => $.fs.exists(path).catch(() => false),
    rename: (from, to) => $.fs.rename(from, to),
    remove: path => $.fs.remove(path),
    size: path => $.fs.stat(path).then(stat => stat.size, () => undefined),
    list: path => $.fs.list(path),
    async bytes(url) {
      try {
        const feed = $.http.stream(url, { method: 'GET', timeoutMs: HTTP_FILE_TIMEOUT_MS }, { as: 'bytes' })
        const pieces: string[] = []
        for await (const piece of feed) if (piece.base64 !== undefined) pieces.push(piece.base64)
        const response = await feed.result
        if (!response.ok) return { ok: false, status: response.status, reason: `the download answered ${response.status}` }
        return { ok: true, ...joinBase64(pieces) }
      } catch (error) {
        return { ok: false, reason: hide(`the download failed: ${messageOf(error)}`) }
      }
    },
    async curl(url, out) {
      // The address (it holds the token) goes on standard input, never in the arguments a process list shows.
      const config = `url = "${url.replace(/["\\]/g, char => `\\${char}`)}"\n`
      const argv = ['curl', '-sS', '-f', '-L', '--create-dirs', '--max-time', String(Math.floor(CURL_TIMEOUT_MS / 1000) - 10), '-K', '-', '-o', out]
      try {
        const done = await $.process.run(argv, { stdin: config, timeoutMs: CURL_TIMEOUT_MS })
        return done.exitCode === 0 ? { ok: true } : { ok: false, reason: hide(`curl failed (${done.exitCode}): ${oneLine(done.stderr, 200)}`) }
      } catch (error) {
        const reason = hide(messageOf(error))
        return { ok: false, reason: `curl did not run: ${reason}`, ...(/ENOENT|not found|failed to start/i.test(reason) ? { isMissing: true } : {}) }
      }
    },
    publish: async event => {
      if (!rt.isCollectRun) await publish($, { topic: 'x.relay.item', data: event })
    },
    debug: text => $.ui.log(hide(text), { to: 'debug' }),
  }
}

/** An inbox bot as the collector reads it. */
const readerOf = (bot: Bot): Reader | undefined =>
  bot.inbox === undefined ? undefined : { adapter: bot.adapter, token: bot.token, ownerId: bot.ownerId, key: bot.key, name: bot.name.replace(/^@/, ''), route: bot.inbox }

/** The collector's view of one inbox bot: its reader's files, the plugins' tags, the notices sent through it, the lease check. */
async function inboxContext($: EngineInterface, rt: Runtime, bot: Bot, reader: Reader, poll: PollState | undefined, isMine: () => Promise<boolean>): Promise<Context> {
  const io = ioOf($, rt)
  const sessions = await readSessions($, rt)
  const notes = poll?.notes ?? {}
  return {
    io,
    dir: rt.dir,
    reader,
    inbox: rt.inbox,
    state: parseItemsState(await readKept($, inboxPaths(rt.dir).state(bot.key))),
    pending: parsePending(await readKept($, inboxPaths(rt.dir).pending(bot.key))),
    tagsOf: routeTags(reader.route, askedTags(await readAsks(io, rt.dir))).tagsOf,
    sourceOf: messageId => {
      const key = sentKey(bot.key, bot.ownerId, notes[messageId] ?? messageId)
      return sessions.find(one => one.sources?.[key] !== undefined)?.sources?.[key]
    },
    noticeOf: messageId => noticeOfSent(sessions, sentKey(bot.key, bot.ownerId, notes[messageId] ?? messageId)),
    isMine,
  }
}

/** Writes the reader's two files (recent items, pending downloads), only while it still holds the lease. */
async function saveInbox($: EngineInterface, rt: Runtime, bot: Bot, ctx: Context): Promise<void> {
  await guard(ctx)
  await writeWhole($, inboxPaths(rt.dir).state(bot.key), ctx.state)
  await writeWhole($, inboxPaths(rt.dir).pending(bot.key), { items: ctx.pending })
}

/** The hub notice a message relay sent carried, by its sent key; undefined for Claude's own moments and unknown messages. */
const noticeOfSent = (sessions: readonly SessionInfo[], key: string): string | undefined => sessions.find(one => one.notices?.[key] !== undefined)?.notices?.[key]

/** Whether a message is one relay sent (a notice, a moment, an open note box): a reply to it is feedback (R6). */
const isRelayMessage = (sessions: readonly SessionInfo[], bot: Bot, poll: PollState, chat: string, messageId: string): boolean =>
  poll.notes?.[messageId] !== undefined || sessions.some(one => one.sentIds.includes(sentKey(bot.key, chat, messageId)))

/**
 * A batch of an inbox bot's updates, in order (a session's poll and a collect run alike). The owner's messages become
 * items; a reply to one of relay's own messages stays feedback, as on any bot, and is an item too when the plugin
 * whose notice it answers is linked to the bot; a "Who is this for?" tap sorts one; everything else is handled as on
 * any bot. A file that fails puts its message on the pending list and the offset moves on (design, "The store").
 * Before every write the lease is read back: another holder stops the batch at once (`lost`).
 */
async function takeUpdates($: EngineInterface, rt: Runtime, bot: Bot, poll: PollState, items: readonly RelayUpdate[], next: string, isMine: () => Promise<boolean>): Promise<{ saved: Entry[]; lost?: true }> {
  const reader = readerOf(bot)
  if (reader === undefined) return { saved: [] }
  learn(poll, items, bot.ownerId)
  poll.isReady = true
  const ctx = await inboxContext($, rt, bot, reader, poll, isMine)
  const sessions = await readSessions($, rt)
  const net = netOf($)
  const saved: Entry[] = []
  const savePoll = async (): Promise<void> => {
    await guard(ctx)
    await writeJson($, paths.poll(rt, bot), poll)
  }
  try {
    for (const up of items) {
      const past = bot.adapter.past?.(up.key) ?? next
      if (poll.seen.includes(up.key)) {
        poll.offset = past
        continue
      }
      if (isOwnerMessage(up, bot.ownerId)) {
        const isReplyToItem = up.replyTo !== undefined && ctx.state.entries.some(one => one.messageId === up.replyTo && one.chat === up.chat)
        const isFeedback = up.replyTo !== undefined && !isReplyToItem && isRelayMessage(sessions, bot, poll, up.chat, up.replyTo)
        // Every message is an item (goal 1): a reply to a notice goes to its plugin when linked (rule 1), else the rules go on.
        const taken = await takeMessage(ctx, up)
        if (taken.status === 'pending') {
          addPending(ctx, up, taken.reason, await $.clock.now())
        } else if (taken.status === 'saved') saved.push(taken.entry)
        // The reader's files first, then the offset: a crash between them re-reads the message, never loses its entry.
        await saveInbox($, rt, bot, ctx)
        poll.offset = past
        poll.seen = remember(poll.seen, [up.key])
        await savePoll()
        if (isFeedback) await handleUpdate($, rt, bot, poll, sessions, up)
        continue
      }
      poll.offset = past
      poll.seen = remember(poll.seen, [up.key])
      await savePoll()
      const answer = up.from === bot.ownerId && up.isPrivate ? await takeTap(ctx, up) : undefined
      if (answer !== undefined && up.tap !== undefined) await bot.adapter.answerTap(net, bot.token, up.tap.tapId, answer)
      else await handleUpdate($, rt, bot, poll, sessions, up)
    }
    poll.offset = next
    await savePoll()
    await saveInbox($, rt, bot, ctx)
  } catch (error) {
    if (!(error instanceof LeaseLost)) throw error
    return { saved, lost: true }
  }
  return { saved }
}

/**
 * The reader's beat (a session leader's heartbeat, and each collect run): pending downloads tried again, unsorted
 * items sorted again with the routes as they are now, and the done reaction on what the plugins finished.
 */
async function inboxBeat($: EngineInterface, rt: Runtime, bot: Bot, poll: PollState | undefined, isMine: () => Promise<boolean>): Promise<{ saved: Entry[]; lost?: true }> {
  const reader = readerOf(bot)
  if (reader === undefined) return { saved: [] }
  const ctx = await inboxContext($, rt, bot, reader, poll, isMine)
  try {
    const before = JSON.stringify([ctx.state, ctx.pending])
    const saved = await retryPending(ctx)
    await retryMissing(ctx)
    await resortUnsorted(ctx)
    await markDone(ctx)
    if (JSON.stringify([ctx.state, ctx.pending]) !== before) await saveInbox($, rt, bot, ctx)
    return { saved }
  } catch (error) {
    if (!(error instanceof LeaseLost)) throw error
    return { saved: [], lost: true }
  }
}

/** A session leader's lease check: its poll is still current and no other reader holds the bot. */
const leaderCheck = ($: EngineInterface, rt: Runtime, bot: Bot, epoch: number) => async (): Promise<boolean> =>
  bot.lead.epoch === epoch && !isLeaseTaken(parseLease(await readJson($, paths.lease(rt, bot))), rt.me, await $.clock.now())

const readPoll = async ($: EngineInterface, rt: Runtime, bot: Bot): Promise<PollState> => {
  const stored = await readJson($, paths.poll(rt, bot))
  const saved = isRecord(stored) ? stored : {}
  return {
    isReady: saved.isReady === true,
    offset: typeof saved.offset === 'string' ? saved.offset : '',
    seen: Array.isArray(saved.seen) ? saved.seen.map(String) : [],
    candidates: Array.isArray(saved.candidates) ? (saved.candidates.filter(isRecord) as { id: string; name: string }[]) : [],
    // Open note boxes survive a restart: a note typed into one later is still saved on its message (R23).
    notes: isRecord(saved.notes) ? Object.fromEntries(Object.entries(saved.notes).filter(([, id]) => typeof id === 'string')) as Record<string, string> : {},
  }
}

/** One line of log/collect.jsonl: what a collect run did with each bot; never a message's text. */
type CollectRow = { bot: string; result: string; saved?: { key: string; kind: string }[]; pending?: number; error?: string }

/**
 * `/relay collect`: each inbox bot whose lease is missing or stale is read with no wait, its messages saved and sorted,
 * its pending files tried again, its unsorted items sorted again, its done items marked, and its lease given back. The
 * lease is renewed every HEARTBEAT_MS while the run works, and read back before every write: a bot whose lease another
 * reader took is left at once. A bot a session reads is left alone (design, "Who collects").
 */
async function collect($: EngineInterface, rt: Runtime): Promise<string> {
  if (rt.inbox.routes.length === 0) return 'relay collect: no inbox bots (inboxRoutes is empty), so there is nothing to collect.'
  await checkInbox($, rt)
  const me = `${COLLECT_READER}${rt.me}`
  const net = netOf($)
  const rows: CollectRow[] = []
  for (const route of rt.inbox.routes) {
    const bot = rt.bots.find(one => one.inbox === route)
    if (bot === undefined) {
      // Not found among the checked bots: no token for it, or Telegram rejected it, or the network could not be reached.
      rows.push({ bot: `@${route.bot}`, result: 'failed', error: 'no working token for this bot (none set, rejected, or Telegram not reached)' })
      continue
    }
    if (bot.ownerId === '') {
      rows.push({ bot: `@${route.bot}`, result: 'failed', error: 'no Telegram id yet: nothing was read; run /relay inbox' })
      continue
    }
    const label = `@${bot.name.replace(/^@/, '')}`
    const lease = parseLease(await readJson($, paths.lease(rt, bot)))
    if (leaseAction(lease, me, await $.clock.now()) !== 'take') {
      rows.push({ bot: label, result: `left alone: ${await whoReads($, rt, lease)} reads it` })
      continue
    }
    const since = await $.clock.now()
    const take = async (): Promise<void> => writeJson($, paths.lease(rt, bot), { sessionId: me, heartbeatAt: await $.clock.now(), since })
    const isMine = async (): Promise<boolean> => parseLease(await readJson($, paths.lease(rt, bot)))?.sessionId === me
    await take()
    if (!(await isMine())) {
      rows.push({ bot: label, result: 'left alone: another reader took it at the same moment' })
      continue
    }
    // The lease is renewed while the run works, so a long download never looks stale to a session.
    const renew = $.clock.every(HEARTBEAT_MS, () => void isMine().then(mine => (mine ? take() : undefined)).catch(() => undefined))
    const row: CollectRow = { bot: label, result: 'collected', saved: [] }
    const add = (entries: readonly Entry[]) => (row.saved = [...(row.saved ?? []), ...entries.map(entry => ({ key: entry.key, kind: entry.kind }))])
    try {
      const poll = await readPoll($, rt, bot)
      let lost = false
      for (let round = 0; round < COLLECT_ROUNDS && !lost; round += 1) {
        const reply = await bot.adapter.updates(net, bot.token, poll.offset, 0)
        if (!reply.ok) {
          row.result = 'failed'
          row.error = mask(reply.reason ?? 'not read', tokensOf(rt))
          break
        }
        if (reply.items.length === 0) break
        const taken = await takeUpdates($, rt, bot, poll, reply.items, reply.next, isMine)
        add(taken.saved)
        lost = taken.lost === true
      }
      if (!lost) {
        const beat = await inboxBeat($, rt, bot, poll, isMine)
        add(beat.saved)
        lost = beat.lost === true
      }
      if (lost) row.result = 'stopped: another reader took the bot'
      const pending = parsePending(await readJson($, inboxPaths(rt.dir).pending(bot.key))).length
      if (pending > 0) row.pending = pending
    } catch (error) {
      // A reader file that cannot be read (or any other failure) stops this bot for this run only; nothing was guessed.
      row.result = 'failed'
      row.error = mask(oneLine(messageOf(error), 200), tokensOf(rt))
    } finally {
      renew.cancel()
      // Given back only while it still names this run: a reader that took over keeps its lease.
      if (await isMine()) await writeJson($, paths.lease(rt, bot), { sessionId: '', heartbeatAt: 0, since: 0 })
    }
    rows.push(row)
  }
  const at = await $.clock.now()
  const ok = rows.every(row => row.result !== 'failed')
  const lines = (await readLines($, inboxPaths(rt.dir).collectLog)).slice(-(COLLECT_LOG_KEEP - 1))
  await writeLines($, inboxPaths(rt.dir).collectLog, [...lines, { at, ok, bots: rows }])
  const said = (row: CollectRow): string =>
    `  ${row.bot}: ${row.result}${row.saved === undefined ? '' : `, ${row.saved.length} saved`}${row.pending === undefined ? '' : `, ${row.pending} file${row.pending === 1 ? '' : 's'} to try again`}${row.error === undefined ? '' : ` (${row.error})`}`
  return ['relay collect:', ...rows.map(said)].join('\n')
}

/** Who reads a bot by its lease: a session (and its project), a collect run, or nobody. */
async function whoReads($: EngineInterface, rt: Runtime, lease: Lease | null): Promise<string> {
  if (lease === null || !isLeaseTaken(lease, '', await $.clock.now())) return 'nobody now'
  if (lease.sessionId.startsWith(COLLECT_READER)) return 'the scheduled collect run'
  if (lease.sessionId === rt.me) return 'this session'
  const session = asSession(await readJson($, paths.session(rt, lease.sessionId)))
  return `session ${lease.sessionId.slice(0, 8)}${session === null ? '' : ` (${session.project})`}`
}

/**
 * Tells the owner once, through the hub (its Home tab), about each plugin that asks to read a bot and is in no route.
 * A plugin that had a route and lost it (an edit of inboxRoutes dropped it, even the last one) is told once more, as a
 * warning: what the owner sends that bot stops reaching it, and nothing else would say so (found 2026-12-10: a memory
 * bot unread for 4 days). asks-told.json: {"told": ["<plugin>:<why>"], "linked": ["<plugin>"]}; an older file is the
 * told list alone.
 */
async function tellAsks($: EngineInterface, rt: Runtime): Promise<void> {
  const raw = await readJson($, `${rt.dir}/asks-told.json`)
  const saved = (Array.isArray(raw) ? { told: raw } : (raw ?? {})) as { told?: unknown; linked?: unknown }
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])
  const linked = new Set(rt.inbox.routes.flatMap(route => route.plugins))
  const wasLinked = new Set(list(saved.linked))
  const asks = await readAsks(ioOf($, rt), rt.dir)
  // A linked plugin's ask is forgotten as told, so losing its route later tells the owner again.
  const linkedKeys = new Set(asks.filter(ask => linked.has(ask.plugin)).map(ask => `${ask.plugin}:${ask.why}`))
  const told = new Set(list(saved.told).filter(key => !linkedKeys.has(key)))
  const keep = new Set(linked)
  const send = async (notice: Parameters<typeof $.mods.notify>[0], plugin: string, key?: string) => {
    try {
      await $.mods.notify(notice)
      if (key !== undefined) told.add(key)
    } catch {
      // The hub did not answer: a lost route stays marked, so the next session warns again.
      if (wasLinked.has(plugin)) keep.add(plugin)
      else if (key !== undefined) told.add(key) // an ask: /relay status shows it anyway
    }
  }
  for (const ask of asks) {
    const key = `${ask.plugin}:${ask.why}`
    if (linked.has(ask.plugin) || told.has(key)) continue
    await send(wasLinked.has(ask.plugin)
      ? lostNotice(ask.plugin)
      : { level: 'info', title: `${ask.plugin} asks to read a bot`, body: `${ask.why === '' ? '' : `${ask.why}\n`}Run /relay inbox ${ask.plugin} to set it up.`, topic: 'x.relay.ask' }, ask.plugin, key)
  }
  // A plugin linked by hand with no ask file is watched too.
  for (const plugin of wasLinked) if (!linked.has(plugin) && !asks.some(ask => ask.plugin === plugin)) await send(lostNotice(plugin), plugin)
  const next = { told: [...told].sort(), linked: [...keep].sort() }
  if (JSON.stringify(next) !== JSON.stringify(raw)) await writeJson($, `${rt.dir}/asks-told.json`, next)
}

/** The warning for a plugin whose route was taken out of inboxRoutes. */
const lostNotice = (plugin: string) => ({
  level: 'warning' as const,
  title: `${plugin} lost its bot`,
  body: `inboxRoutes no longer names ${plugin}, so what you send its bot does not reach it.\nRun /relay inbox ${plugin} to link it again.`,
  topic: 'x.relay.ask',
})

/** The inbox part of /relay status (design, "Observability"). */
async function inboxStatus($: EngineInterface, rt: Runtime, named: ReadonlyMap<string, Bot>): Promise<string[]> {
  const io = ioOf($, rt)
  const where = inboxPaths(rt.dir)
  const asks = await readAsks(io, rt.dir)
  const linked = new Set(rt.inbox.routes.flatMap(route => route.plugins))
  const waitingAsks = asks.filter(ask => !linked.has(ask.plugin))
  if (rt.inbox.routes.length === 0 && waitingAsks.length === 0) return ['Inbox: off (inboxRoutes is empty)']
  const lines = ['Inbox:']
  const today = localTime(await $.clock.now()).day
  for (const route of rt.inbox.routes) {
    const plugins = route.plugins.map(plugin => (plugin === route.fallback ? `${plugin}*` : plugin)).join(', ')
    const bot = named.get(route.bot.toLowerCase())
    if (bot === undefined) {
      lines.push(`  @${route.bot} → ${plugins}: no token for this bot (set it in telegramToken, telegramProjectTokens or telegramInboxTokens)`)
      continue
    }
    if (bot.ownerId === '') {
      lines.push(`  ${bot.name} (${bot.key}) → ${plugins}: waits for your Telegram id (run /relay inbox): not read until it is set`)
      continue
    }
    const reader = await whoReads($, rt, parseLease(await readJson($, paths.lease(rt, bot))))
    const saved = (await io.list(`${where.items(bot.key)}/${today}`).catch(() => [])).filter(entry => entry.kind === 'dir').length
    const pending = parsePending(await readJson($, where.pending(bot.key))).length
    const missing = parseItemsState(await readJson($, where.state(bot.key))).entries.filter(entry => (entry.missing ?? []).length > 0).length
    lines.push(`  ${bot.name} (${bot.key}) → ${plugins}: read by ${reader}; ${saved} saved today${pending === 0 ? '' : `; ${pending} waiting for a file`}${missing === 0 ? '' : `; ${missing} with a mailbox line to write again`}`)
    for (const clash of routeTags(route, askedTags(asks)).clashes) lines.push(`    tag #${clash.tag} is asked by ${clash.plugins.join(' and ')}${clash.plugins.length === 1 ? ' but is another plugin\'s name' : ''} on this bot: it counts for none (names still work)`)
  }
  const runs = (await readLines($, where.collectLog)).filter(isRecord)
  const last = runs.at(-1)
  const clock = (at: number): string => new Date(at).toISOString().replace('T', ' ').slice(0, 16)
  if (last === undefined) lines.push('  Last collect run: none yet')
  else {
    const bots = (Array.isArray(last.bots) ? last.bots : []).filter(isRecord)
    lines.push(`  Last collect run: ${clock(Number(last.at))} UTC, ${last.ok === true ? 'ok' : 'with errors'}: ${bots.map(one => `${String(one.bot)} ${String(one.result)}${Array.isArray(one.saved) ? ` (${one.saved.length} saved)` : ''}`).join(', ') || 'nothing'}`)
  }
  const unsorted = mailKeys((await io.read(where.mail(UNSORTED))) ?? '')
  lines.push(`  Unsorted: ${unsorted.length === 0 ? 'none' : `${unsorted.length}: ${unsorted.slice(-STATUS_SHOWS).join(', ')} (tap a button under "Who is this for?" in the chat, or give the bot a default)`}`)
  lines.push(`  Asks waiting: ${waitingAsks.length === 0 ? 'none' : waitingAsks.map(ask => `${ask.plugin}${ask.why === '' ? '' : ` ("${oneLine(ask.why, 60)}")`}`).join(', ')}`)
  if (waitingAsks.length > 0) lines.push('    Run /relay inbox to let a plugin read a bot.')
  const boxes: string[] = []
  for (const entry of await io.list(where.mailDir).catch(() => [])) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl') || entry.name === `${UNSORTED}.jsonl`) continue
    const plugin = entry.name.slice(0, -'.jsonl'.length)
    const keys = mailKeys((await io.read(where.mail(plugin))) ?? '')
    const done = doneKeys((await io.read(where.done(plugin))) ?? '')
    boxes.push(`${plugin} ${keys.length} (${keys.filter(key => done.has(key)).length} done)`)
  }
  lines.push(`  Mailboxes: ${boxes.length === 0 ? 'none yet' : boxes.join(' · ')}`)
  lines.push(`  Store: ${((await sizeOf(io, `${rt.dir}/items`)) / 1_048_576).toFixed(1)} MB in ${rt.dir}/items`)
  const damaged = (await io.list(rt.dir).catch(() => [])).filter(entry => entry.kind === 'file' && entry.name.includes('.damaged-')).map(entry => entry.name)
  if (damaged.length > 0) lines.push(`  Damaged files kept aside (relay went on from empty): ${damaged.join(', ')}`)
  const platform = await platformOf($)
  if (platform !== undefined) {
    let isOn = true
    for (const path of jobPaths(platform, rt.home, rt.dir)) if (!(await $.fs.exists(path).catch(() => false))) isOn = false
    const errors = ((await io.read(`${rt.dir}/log/collect-errors.txt`)) ?? '').trim().split('\n').at(-1) ?? ''
    const removed = !isOn && errors.includes(REMOVED_ITSELF) ? ` (it removed itself: ${oneLine(errors, 160)})` : ''
    // Three runs in a row that failed with no sign of a model call: the job still runs, but the owner should know.
    const failing = ((await io.read(`${rt.dir}/${FAILING_FILE}`)) ?? '').split('\n').map(line => line.trim()).filter(line => line !== '')
    const state = !isOn ? `off${removed} (/relay schedule on)` : failing.length >= 3 ? `failing (${oneLine(failing.at(-1) ?? '', 160)})` : `on, every ${rt.inbox.collectMinutes} min`
    lines.push(`  Scheduled collect: ${state}`)
  }
  return lines
}

/** The system the session runs on, as the schedule knows them; undefined elsewhere. */
async function platformOf($: EngineInterface): Promise<Platform | undefined> {
  const platform = await $.session.info().then(info => info.platform, () => undefined)
  return platform === 'macos' ? 'macos' : platform === 'linux' || platform === 'wsl' ? 'linux' : platform === 'windows' ? 'windows' : undefined
}

/** `/relay schedule on|off`: writes or removes the OS job that runs `/relay collect` every inboxCollectMinutes. */
async function schedule($: EngineInterface, rt: Runtime, word: string): Promise<string> {
  const platform = await platformOf($)
  if (platform === undefined) return 'relay schedule: this system has no scheduler relay knows (macOS, Linux and Windows do).'
  if (word !== 'on' && word !== 'off') return `relay schedule on | off: the job ${JOB_NAME} runs /relay collect every ${rt.inbox.collectMinutes} minutes.`
  const run = (argv: readonly string[]) => $.process.run(argv, { timeoutMs: 30_000 }).catch(error => ({ exitCode: 127, stdout: '', stderr: messageOf(error) }))
  const files = jobPaths(platform, rt.home, rt.dir)
  if (word === 'off') {
    const job = jobFor({ platform, claude: '', home: rt.home, dir: rt.dir, minutes: rt.inbox.collectMinutes, path: '', uid: await uidOf($, platform) })
    for (const argv of job.off) await run(argv)
    for (const path of files) await $.fs.remove(path).catch(() => undefined)
    return `relay schedule: off. The job ${JOB_NAME} is removed; messages are read only while a session is open.`
  }
  const found = await run(platform === 'windows' ? ['where', 'claude'] : ['/bin/sh', '-lc', 'command -v claude'])
  // On Windows `where` may list an extensionless npm shim before claude.cmd: take the first one a job can run.
  const listed = found.exitCode === 0 ? found.stdout.split(/\r?\n/).map(line => line.trim()).filter(line => line !== '') : []
  const claude = (platform === 'windows' ? listed.find(line => /\.(exe|cmd|bat|com)$/i.test(line)) : undefined) ?? listed[0] ?? ''
  if (claude === '') return 'relay schedule: the claude program was not found on your PATH, so no job was written.'
  const configDir = (await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) ?? ''
  const job = jobFor({ platform, claude, home: rt.home, dir: rt.dir, minutes: rt.inbox.collectMinutes, path: (await $.env.get('PATH').catch(() => undefined)) ?? '', uid: await uidOf($, platform), configDir })
  for (const file of job.files) await $.fs.write(file.path, file.text)
  let failed = ''
  for (const [index, argv] of job.on.entries()) {
    const done = await run(argv)
    // Taking out an older copy first may fail when there is none; only the last step must work.
    if (done.exitCode !== 0 && index === job.on.length - 1) failed = oneLine(`${argv[0]} failed (${done.exitCode}): ${done.stderr}`, 200)
  }
  if (failed !== '') return `relay schedule: the job file is written (${job.files.map(file => file.path).join(', ')}) but ${failed}`
  return [
    `relay schedule: on. ${JOB_NAME} runs "claude ${'-p --no-session-persistence "/relay collect"'}" every ${rt.inbox.collectMinutes} minutes${rt.inbox.routes.length === 0 ? ' (inboxRoutes is empty: it will find nothing to collect)' : ''}.`,
    `Job file: ${job.files.map(file => file.path).join(', ')}. Each run's result: /relay status, "Last collect run".`,
  ].join('\n')
}

const uidOf = async ($: EngineInterface, platform: Platform): Promise<string | undefined> =>
  platform !== 'macos' ? undefined : $.process.run(['id', '-u']).then(done => done.stdout.trim(), () => undefined)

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
      if (!isSeen) handleEntry(rt, entry)
    }
  } finally {
    rt.isConsuming = false
  }
}

/**
 * A tap settles its request. A reply is never made a prompt: relay sends nothing on to Claude (routing.ts), and any
 * file that can reach this folder must not be able to type as the owner.
 */
function handleEntry(rt: Runtime, entry: InboxEntry): void {
  if (entry.kind === 'tap' && entry.requestId !== undefined && entry.verdict !== undefined && rt.waiting.has(entry.requestId)) rt.answers.set(entry.requestId, entry.verdict)
}

// ── Lifecycle ────────────────────────────────────────────────────────────────────────────────────────

/** Checks each bot's token with its app (R13) and tells the hub how the channel stands. */
async function checkBots($: EngineInterface, rt: Runtime): Promise<void> {
  const net = netOf($)
  for (const adapter of ADAPTERS) {
    if (rt.isCollectRun) break
    const bot = sendingBot(rt, adapter.id)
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
  await checkInbox($, rt)
}

/**
 * Checks every token not checked yet and marks the inbox bots: those whose name is in inboxRoutes. With no routes
 * nothing is checked here, so a relay without an inbox makes no more calls than before (inbox v1).
 */
async function checkInbox($: EngineInterface, rt: Runtime): Promise<void> {
  if (rt.inbox.routes.length === 0) return
  for (const bot of rt.bots) {
    await checkOne($, rt, bot)
    bot.inbox = bot.state === 'ok' ? routeOf(rt.inbox.routes, bot.name) : undefined
  }
}

/** Asks the app who a bot not checked yet is: its name and key once it answers (a bot the network missed stays unchecked). */
async function checkOne($: EngineInterface, rt: Runtime, bot: Bot): Promise<void> {
  if (bot.state !== 'unchecked') return
  const checked = await bot.adapter.check(netOf($), bot.token)
  bot.state = checked.ok ? 'ok' : checked.isUnreachable ? 'unchecked' : 'rejected'
  bot.reason = mask(checked.reason ?? '', tokensOf(rt))
  if (checked.ok) {
    bot.name = checked.name
    bot.key = `${bot.adapter.id}-${checked.botId}`
  }
}

/** What a switched-on item means, in the person's words. */
const plain = (item: string): string => (item === 'relay' ? 'relay itself' : item === 'result messages' ? 'messages from your plugins' : item === 'results only (Claude finished off)' ? 'only results in this chat (Claude\'s own "finished" messages are off)' : item)

/** The two lines /relay inbox and /relay setup end with: which bots receive and which bot sends notices (token file v1.1). */
async function whoSendsLines($: EngineInterface, rt: Runtime): Promise<string[]> {
  const receives = rt.inbox.routes.length === 0 ? 'No bot reads your messages yet: run /relay inbox <plugin>.' : `Bots I read: ${rt.inbox.routes.map(one => `@${one.bot} (for ${one.plugins.join(', ')})`).join('; ')}.`
  const sender = homeBot(rt)
  if (sender === undefined) return [receives, `Nothing can send to your phone yet: put a bot token in ${TOKEN_FILE} (/relay inbox new says where).`]
  await checkOne($, rt, sender)
  const name = sender.name || `a bot Telegram ${sender.state === 'rejected' ? 'rejected' : 'did not answer yet'}`
  const next = !rt.settings.enabled ? 'Relay is off: /relay inbox <plugin> turns it on.' : ownerOf(rt, sender) === '' ? 'They start once your Telegram id is set.' : 'Try it now: /relay test'
  return [receives, `Messages from your plugins arrive from ${name}. ${next}`]
}

/** Adds the tokens in relay's bots.env to the inbox bots (the plugin options stay as they were). Problems name a line, never a token. */
async function loadTokenFile($: EngineInterface, rt: Runtime): Promise<string[]> {
  const text = await $.fs.read(`${rt.dir}/${TOKEN_FILE}`).then(read => read, () => '')
  const { tokens, problems, notices } = parseTokenFile(typeof text === 'string' ? text : '')
  for (const problem of problems) if (!rt.problems.includes(problem)) rt.problems.push(problem)
  if (tokens.length > 0) rt.options = { ...rt.options, telegramInboxTokens: withTokens(rt.options.telegramInboxTokens, tokens) }
  rt.fileSender = notices
  return problems
}

/**
 * Reads bots.env again and, when no option gives this session a sending bot, sends through the file's bot (token file
 * v1.1): a bot added, or the # notices mark moved, counts at once. A bot from an option is never replaced; a collect run sends nothing.
 */
async function refreshTokenFile($: EngineInterface, rt: Runtime): Promise<string[]> {
  const problems = await loadTokenFile($, rt)
  const adapter = ADAPTERS.find(one => one.id === 'telegram')
  if (adapter === undefined || rt.isCollectRun) return problems
  const current = sendingBot(rt, adapter.id)
  if (current !== undefined && (!current.fromFile || current.token === rt.fileSender)) return problems
  if (current !== undefined) {
    current.sends = false
    current.fromFile = false
  }
  if (rt.fileSender === '') return problems
  const known = rt.bots.find(bot => bot.token === rt.fileSender)
  if (known !== undefined) {
    known.sends = true
    known.fromFile = true
  } else rt.bots.unshift(newBot(adapter, rt.fileSender, readBot(rt.options, adapter.id).ownerId, true, undefined, true))
  return problems
}

/** Makes bots.env when it is missing: comments only, readable by its owner alone (chmod 600; Windows keeps it in the user's own folder). */
async function makeTokenFile($: EngineInterface, rt: Runtime): Promise<string> {
  const path = `${rt.dir}/${TOKEN_FILE}`
  if (!(await $.fs.exists(path).catch(() => false))) {
    await $.fs.write(path, TOKEN_FILE_TEMPLATE)
    if ((await platformOf($)) !== 'windows') await $.process.run(['chmod', '600', path], { timeoutMs: 10_000 }).catch(() => undefined)
  }
  return path
}

async function startUp($: EngineInterface, rt: Runtime): Promise<void> {
  // HOME, else (on Windows, where it is usually unset) USERPROFILE, else HOMEDRIVE and HOMEPATH. Literal names: the engine lists them.
  const variable = (value: string | undefined): string => value ?? ''
  rt.home = homeOf({
    HOME: variable(await $.env.get('HOME').catch(() => undefined)),
    USERPROFILE: variable(await $.env.get('USERPROFILE').catch(() => undefined)),
    HOMEDRIVE: variable(await $.env.get('HOMEDRIVE').catch(() => undefined)),
    HOMEPATH: variable(await $.env.get('HOMEPATH').catch(() => undefined)),
  })
  rt.dir = `${rt.home}/${STATE_DIR}`
  await loadTokenFile($, rt)
  rt.me = await $.session.id()
  rt.root = await $.session.root().catch(() => '')
  rt.project = baseNameOf(rt.root) || 'project'
  // The engine lists the variables a module reads, so the name is spelled here; it is COLLECT_ENV.
  rt.isCollectRun = !rt.isInteractive && (await $.env.get('RELAY_COLLECT').catch(() => undefined)) === '1'
  for (const adapter of ADAPTERS) {
    const bot = readBot(rt.options, adapter.id, rt.problems)
    const chosen = tokenFor(bot, rt.root, rt.home)
    // No option applies here: notices go out through bots.env's bot (token file v1.1). Options still win.
    const fromFile = chosen.token === '' && adapter.id === 'telegram' && rt.fileSender !== ''
    const token = fromFile ? rt.fileSender : chosen.token
    // A scheduled collect run sends nothing: every bot it holds is a candidate inbox.
    if (token !== '' && !rt.isCollectRun) rt.bots.push(newBot(adapter, token, bot.ownerId, true, chosen.folder, fromFile))
    // With an inbox, every other bot is a candidate too: any session may read an inbox bot, whoever's token it is.
    if (rt.inbox.routes.length === 0) continue
    for (const one of allTokens(bot)) if (!rt.bots.some(known => known.token === one.token)) rt.bots.push(newBot(adapter, one.token, bot.ownerId, false))
  }
  const done = await readJson($, paths.done(rt, rt.me))
  if (isRecord(done)) {
    rt.doneFrom = isRecord(done.from) ? Object.fromEntries(Object.entries(done.from).filter((pair): pair is [string, number] => typeof pair[1] === 'number')) : {}
    rt.doneKeys = Array.isArray(done.keys) ? done.keys.map(String) : []
  }
  for (const problem of rt.problems) $.ui.log(`${NAME}: ${problem}`, { to: 'debug' })
  // A scheduled collect run, every few minutes, leaves no trace in the hub and no session file (design, "Who collects").
  if (rt.isCollectRun) return
  try {
    for (const adapter of ADAPTERS) await $.mods.registerChannel({ id: adapter.id, title: adapter.title, audience: 'me', delivery: 'push', status: 'connecting' })
    await $.mods.hello({ version: '0.5.0', publishes: ['channel.inbound', 'approval.answered', 'x.relay.undelivered', 'x.relay.item'], consumes: [] })
  } catch (error) {
    $.ui.log(`${NAME}: the hub did not answer: ${messageOf(error)}`, { to: 'debug' })
  }
  const hasInbox = rt.inbox.routes.length > 0
  if (!rt.settings.enabled && !hasInbox) {
    if (rt.isInteractive) await tellAsks($, rt) // a route just taken out still warns with sending off
    return checkBots($, rt)
  }
  await saveSelf($, rt)
  await checkBots($, rt)
  if (!rt.isInteractive) return
  await tellAsks($, rt)
  rt.timers.push($.clock.every(HEARTBEAT_MS, () => void heartbeat($, rt).catch(error => $.ui.log(`${NAME}: ${messageOf(error)}`, { to: 'debug' }))))
  rt.timers.push($.clock.every(INBOX_MS, () => void consumeInbox($, rt).catch(() => undefined)))
  for (const bot of rt.bots) await tickLease($, rt, bot)
}

/** Every ten seconds: this session's file (its heartbeat) and each bot's lease. */
async function heartbeat($: EngineInterface, rt: Runtime): Promise<void> {
  if (rt.settings.enabled && rt.bots.some(bot => bot.sends && bot.state === 'unchecked')) await checkBots($, rt)
  else if (rt.bots.some(bot => bot.state === 'unchecked')) await checkInbox($, rt)
  await saveSelf($, rt)
  for (const bot of rt.bots) await tickLease($, rt, bot)
  // The leader of an inbox bot shows what the plugins finished (the done reaction).
  for (const bot of rt.bots) {
    if (bot.inbox === undefined || !bot.lead.isVerified) continue
    const epoch = bot.lead.epoch
    await withBot(bot, () => inboxBeat($, rt, bot, bot.lead.poll, leaderCheck($, rt, bot, epoch)))
  }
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

const USAGE = [
  '/relay inbox         set up the inbox in a few questions (/relay inbox <plugin> for one plugin, /relay inbox new for another bot, /relay inbox remove @bot for a bot you deleted, /relay inbox <plugin> @bot to link a plugin to a named bot)',
  '/relay setup         find your user id and check the bot',
  '/relay status        each bot, the leader, the last messages sent and held, the inbox',
  '/relay test          send a test message',
  '/relay collect       read the inbox bots no session reads now, then stop',
  '/relay schedule on   collect every inboxCollectMinutes with no session open (off removes the job)',
].join('\n')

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
  await checkInbox($, rt)
  const lines = [`relay: ${rt.settings.enabled ? 'on' : 'off (enabled = false): nothing is sent'}`, `Kinds: ${KINDS.map(kind => `${kind} ${rt.settings.kinds[kind]}${kind === 'result' && rt.settings.isResultAsDone ? ` (${SAME_AS_DONE})` : ''}`).join(' · ')}`]
  for (const adapter of ADAPTERS) {
    const bot = readBot(rt.options, adapter.id)
    const mine = sendingBot(rt, adapter.id)
    lines.push(`${adapter.title}:`)
    const tokens = allTokens(bot)
    if (tokens.length === 0) lines.push(`  no token set (${adapter.id}Token)`)
    for (const one of tokens) {
      const checked = await adapter.check(net, one.token)
      const state = checked.ok ? `${checked.name} (connected)` : `rejected: ${mask(checked.reason ?? '', tokensOf(rt))}`
      lines.push(`  ${one.where}: ${state}${mine?.token === one.token ? ' ← this session' : ''}`)
      if (mine?.token === one.token && checked.ok) mine.name = mine.name || checked.name
    }
    if (mine !== undefined) lines.push(`  sends notices: ${mine.name || 'a bot not checked yet'} (${fromWhere(mine)})`)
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
  const named = new Map(rt.bots.filter(bot => bot.state === 'ok').map(bot => [bot.name.replace(/^@/, '').toLowerCase(), bot]))
  lines.push(...(await inboxStatus($, rt, named)))
  const problems = [
    ...rt.problems,
    ...rt.inbox.routes.filter(route => !named.has(route.bot.toLowerCase())).map(route => `inboxRoutes: @${route.bot} has no working token in telegramToken, telegramProjectTokens or telegramInboxTokens`),
  ]
  if (problems.length > 0) lines.push('Settings problems:', ...problems.map(problem => `  ${problem}`))
  return lines.join('\n')
}

async function setupText($: EngineInterface, rt: Runtime): Promise<string> {
  const net = netOf($)
  const lines: string[] = []
  for (const adapter of ADAPTERS) {
    const bot = sendingBot(rt, adapter.id)
    if (bot === undefined) {
      lines.push(`${adapter.title}: no token. Create a bot (README, Setup), then put its token in ${TOKEN_FILE}: /relay inbox new says where.`)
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
      lines.push('If one is yours, run /relay inbox <plugin>: it asks "Is this you?" and saves it. relay never picks one for you.')
    }
  }
  lines.push(...(await whoSendsLines($, rt)))
  return lines.join('\n')
}

/** The plugin names inboxRoutes accepts (settings.ts, PLUGIN_NAME). */
const PLUGIN_OK = /^[A-Za-z0-9][\w.-]{0,39}$/

/** Saves one relay setting the way /config does. The words are the person's, never the field's name or a token. */
async function saveSetting($: EngineInterface, rt: Runtime, field: string, value: string | boolean, what: string): Promise<string | undefined> {
  const done = await $.config.set({ key: `${NAME}.${field}`, value }).catch(error => ({ deny: messageOf(error) }))
  if (done.deny !== undefined) return `Your ${what} was not saved (${mask(done.deny, tokensOf(rt))}).`
  rt.options = { ...rt.options, [field]: value }
  rt.inbox = readInboxSettings(rt.options, [])
  // A switch turned on here sends at once in this session, with no restart (relay-phone-v1, 11).
  rt.settings = readSettings(rt.options)
  return undefined
}

/** A relay setting as /config holds it now (an edit made in this session shows); the session's own copy when /config cannot be read. */
async function liveSetting($: EngineInterface, rt: Runtime, field: string): Promise<string> {
  try {
    const row = (await $.config.list()).find(one => one.key === `${NAME}.${field}`)
    if (typeof row?.value === 'string' || typeof row?.value === 'boolean' || typeof row?.value === 'number') return String(row.value)
  } catch {
    // /config could not be read: the session's own copy stands.
  }
  return String(rt.options[field] ?? '')
}

/**
 * `/relay inbox [plugin]`: the whole inbox setup in plain questions (docs/design/relay-inbox-setup-v1.md). Each step
 * is skipped when already known, so a second run resumes. It prints `ready: @bot -> plugin` or the one thing missing.
 */
async function inboxSetup($: EngineInterface, rt: Runtime, args: string): Promise<string> {
  const adapter = ADAPTERS[0]
  if (adapter === undefined) return 'relay inbox: no chat app is built in.'
  const net = netOf($)
  const ask = (question: string, options: string[]): Promise<string | undefined> => $.ui.ask(question, options).then(answer => answer, error => void $.ui.log(`${NAME}: the question could not be asked (${messageOf(error)})`, { to: 'debug' }))
  const lineProblems = await refreshTokenFile($, rt)
  const filePath = await makeTokenFile($, rt)
  const NEW_BOT = [
    `Put your bot's token in this file: ${filePath}`,
    'One line:  @your_bot_username=<the token>   Save it, send your bot "hi" in Telegram, then run /relay inbox <plugin> again.',
    'No bot yet? In Telegram open @BotFather, send /newbot, and it gives you the token.',
    ...(lineProblems.length > 0 ? [`Found in the file: ${lineProblems.join('; ')}.`] : []),
    'For Claude reading this: help the person one step at a time. Never ask them to paste the token in the chat, and never print the token or the file.',
  ].join('\n')
  if (args.trim() === 'new') return NEW_BOT
  const removing = /^remove\s+@?([A-Za-z0-9_]+)\s*$/.exec(args.trim())
  if (removing !== null) {
    const before = (await liveSetting($, rt, 'inboxRoutes')).trim()
    const after = removeBot(before, removing[1] ?? '')
    if (after === before) return `relay inbox: @${removing[1]} is not in the inbox list, so nothing was changed.`
    const failed = await saveSetting($, rt, 'inboxRoutes', after, 'inbox list')
    if (failed !== undefined) return failed
    return `Removed @${removing[1]} from the bots relay reads. Its messages are not collected any more.`
  }
  // 1. Which bot: the ones relay already holds a working token for.
  const bots: { token: string; name: string; botId: string }[] = []
  for (const one of allTokens(readBot(rt.options, adapter.id))) {
    if (bots.some(bot => bot.token === one.token)) continue
    const checked = await adapter.check(net, one.token)
    if (checked.ok) bots.push({ token: one.token, name: checked.name.replace(/^@/, ''), botId: checked.botId })
  }
  if (bots.length === 0) return NEW_BOT
  const routed = (name: string): InboxRoute | undefined => routeOf(rt.inbox.routes, name)
  let bot = bots[0]
  const given = args.trim().split(/\s+/)[0] ?? ''
  // A bot named after the plugin (/relay inbox second-nature @my_bot) is the one to use, even when the plugin is already on another bot.
  const named = (args.trim().split(/\s+/)[1] ?? '').replace(/^@/, '').toLowerCase()
  const already = given === '' ? [] : bots.filter(one => routed(one.name)?.plugins.includes(given))
  if (named !== '') {
    bot = bots.find(one => one.name.toLowerCase() === named)
    if (bot === undefined) return `relay inbox: @${named} is not one of your bots (${bots.map(one => '@' + one.name).join(', ')}), nothing was changed.`
  } else if (already.length === 1) bot = already[0]
  else if (bots.length > 1) {
    const picked = await ask('Which bot should collect your messages?', [...bots.slice(0, 3).map(one => `@${one.name}`), 'A new bot'])
    if (picked === undefined) return 'relay inbox: no answer, nothing was changed.'
    if (picked === 'A new bot') return NEW_BOT
    bot = bots.find(one => `@${one.name}` === picked) ?? bots.find(one => one.name === picked.replace(/^@/, ''))
  }
  if (bot === undefined) return 'relay inbox: that is not one of your bots, nothing was changed.'
  // 2. Which plugin: given, or the plugins that asked and are not in this bot's route yet.
  let plugin = args.trim().split(/\s+/)[0] ?? ''
  if (plugin === '') {
    const linked = new Set(routed(bot.name)?.plugins ?? [])
    const asking = [...new Set((await readAsks(ioOf($, rt), rt.dir)).map(one => one.plugin))].filter(name => !linked.has(name))
    if (asking.length === 0) return 'relay inbox: which plugin is it for? Run /relay inbox <plugin>, for example /relay inbox second-nature.'
    plugin = asking[0] ?? ''
    if (asking.length > 1) plugin = (await ask('Which plugin should it collect for?', asking.slice(0, 4))) ?? ''
    if (plugin === '') return 'relay inbox: no answer, nothing was changed.'
  }
  if (!PLUGIN_OK.test(plugin)) return `relay inbox: "${oneLine(plugin, 40)}" is not a plugin name.`
  // 3. Who the owner is: kept when set; else the ids that wrote to the bot, the person says yes to one.
  let owner = (await liveSetting($, rt, `${adapter.id}OwnerId`)).trim()
  if (owner === '') {
    // The same look /relay setup makes: the leader's poll file while a lease is held, else one look of our own.
    const key = `${adapter.id}-${bot.botId}`
    let who: { id: string; name: string }[] = []
    if (isLeaseTaken(parseLease(await readJson($, `${rt.dir}/lease-${key}.json`)), '', await $.clock.now())) {
      const stored = await readJson($, `${rt.dir}/poll-${key}.json`)
      who = isRecord(stored) && Array.isArray(stored.candidates) ? (stored.candidates.filter(isRecord) as { id: string; name: string }[]) : []
    } else {
      const peek = await adapter.updates(net, bot.token, '', 0)
      if (!peek.ok) return `relay inbox: could not look at @${bot.name} (${mask(peek.reason ?? '', tokensOf(rt))}). Try again in a minute.`
      const poll: PollState = { isReady: false, offset: '', seen: [], candidates: [] }
      learn(poll, peek.items, '')
      who = poll.candidates
    }
    if (who.length === 0) return `relay inbox: now send @${bot.name} any message, such as hi, then run /relay inbox again.`
    const label = (one: { id: string; name: string }): string => `${one.name} (${one.id})`
    const said = who.length === 1 ? await ask(`Is this you: ${label(who[0] as { id: string; name: string })}?`, ['Yes', 'No']) : await ask('Which of these is you?', [...who.slice(-3).map(label), 'None of these'])
    const mine = who.length === 1 ? (said === 'Yes' ? who[0] : undefined) : who.find(one => label(one) === said)
    if (mine === undefined) return 'relay inbox: your Telegram id was not confirmed, so nothing was changed.'
    const failed = await saveSetting($, rt, `${adapter.id}OwnerId`, mine.id, 'Telegram id')
    if (failed !== undefined) return failed
    owner = mine.id
  }
  // 4. The route, merged into what is there.
  const before = (await liveSetting($, rt, 'inboxRoutes')).trim()
  const merged = addRoute(before, bot.name, plugin)
  if (merged !== before) {
    const failed = await saveSetting($, rt, 'inboxRoutes', merged, 'bot and plugin')
    if (failed !== undefined) return failed
  }
  // 5. The schedule, so messages are collected with no session open.
  const job = await schedule($, rt, 'on')
  if (!job.startsWith('relay schedule: on')) return `relay inbox: almost: ${job.split('\n')[0]}`
  // 6. What the plugin's notices need, turned on here: the person said yes to the purpose, never to a setting (relay-phone-v1, 11).
  const turned: string[] = []
  if ((await liveSetting($, rt, 'enabled')) !== 'true') {
    const failed = await saveSetting($, rt, 'enabled', true, 'relay switch')
    if (failed !== undefined) return failed
    turned.push('relay')
  }
  if (!['always', 'away'].includes((await liveSetting($, rt, 'result')).trim())) {
    const failed = await saveSetting($, rt, 'result', 'always', 'result messages switch')
    if (failed !== undefined) return failed
    turned.push('result messages')
    // Claude's own "finished" would land in the same chat (DJ's first complaint): offered once, as a purpose, never changed unasked.
    if (['always', 'away'].includes((await liveSetting($, rt, 'done')).trim())) {
      const off = await ask('Claude\'s own "Claude finished" messages also come to this chat. Keep this chat for results only?', ['Yes, results only', 'No, keep both'])
      if (off === 'Yes, results only') {
        const failed = await saveSetting($, rt, 'done', 'off', 'Claude finished switch')
        if (failed !== undefined) return failed
        turned.push('results only (Claude finished off)')
      }
    }
  }
  return [
    `ready: @${bot.name} -> ${plugin}`,
    ...(turned.length > 0 ? [`I switched on for you: ${turned.map(plain).join(', ')}.`] : []),
    `What you send @${bot.name} goes to ${plugin}. It is saved every ${rt.inbox.collectMinutes} minutes, even when no Claude chat is open.`,
    'Chats that are already open pick this up when you restart them.',
    ...(await whoSendsLines($, rt)),
  ].join('\n')
}

async function testMessage($: EngineInterface, rt: Runtime): Promise<string> {
  if (!rt.settings.enabled) return 'relay is off (enabled = false): /relay inbox <plugin> turns it on.'
  const bot = homeBot(rt)
  if (bot === undefined) return 'No token is set: run /relay setup.'
  const owner = ownerOf(rt, bot)
  if (owner === '') return 'No owner id is set: run /relay setup.'
  await checkOne($, rt, bot)
  const sent = await bot.adapter.send(netOf($), bot.token, owner, SAY.test(where(rt)))
  if (!sent.ok) return `Not delivered: ${mask(sent.reason ?? '', tokensOf(rt))}`
  return `Sent a test message through ${bot.name || bot.adapter.title}.`
}

async function runRelay($: EngineInterface, rt: Runtime, args: string): Promise<string> {
  await ensureStarted($, rt)
  const word = args.trim().split(/\s+/)[0] ?? ''
  // bots.env is read again, so a bot added (or the # notices mark moved) since the session started counts now (token file v1.1).
  if (['setup', 'status', 'test', 'inbox'].includes(word)) await refreshTokenFile($, rt)
  if (word === 'setup') return setupText($, rt)
  if (word === 'status') return statusText($, rt)
  if (word === 'test') return testMessage($, rt)
  if (word === 'inbox') return inboxSetup($, rt, args.trim().split(/\s+/).slice(1).join(' '))
  if (word === 'collect') return collect($, rt)
  if (word === 'schedule') return schedule($, rt, args.trim().split(/\s+/)[1] ?? '')
  return USAGE
}

async function registerCommand($: EngineInterface): Promise<void> {
  try {
    await $.command.register({ name: 'relay', description: 'relay: send Claude Code moments to your phone, and collect what you send your bots (inbox, setup, status, test, collect, schedule)', argumentHint: 'inbox | setup | status | test | collect | schedule on|off', immediate: true })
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
