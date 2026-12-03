// The engine beneath relay in its tests: files, Telegram, the session, the clock, all in memory.
// Adapted from Plagemes, claude-mods telegram-bridge (MIT), tests/fake.ts: the in-memory Telegram (updates,
// sends, taps) and the file system; relay's version serves several bots by token and any API address.
import { mock } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'
import type { On } from 'claude-code'

export const HOME = '/home/me'
export const DIR = `${HOME}/.claude/plugboard/relay`
export const ROOT = '/work/shop'
export const ME = 'sess-aaaa1111'
export const OTHER = 'sess-bbbb2222'
export const TOKEN = '111111:AAEdefaultTokenForTests0123456789ab'
export const PROJECT_TOKEN = '222222:BBEprojectTokenForTests012345678cd'
export const OWNER = '4242'
export const STRANGER = '555'
export const API = 'https://api.telegram.org'

/** The settings of a configured install: relay on, a token, the owner. */
export const ON = { enabled: true, telegramToken: TOKEN, telegramOwnerId: OWNER } as const
/** The same with every kind switched to always. */
export const ALL = { ...ON, permission: 'always', blocked: 'always', question: 'always', done: 'always', notice: 'always' } as const

export type Sent = { token: string; chat: string; id: number; text: string; buttons: { label: string; data: string }[]; replyTo?: number }

/** Telegram in memory: one bot per token, what waits for getUpdates, every call and every message sent. */
export type FakeTelegram = {
  /** The address the fake answers on; anything else is a 404. */
  base: string
  bots: Map<string, { id: number; username: string }>
  /** Tokens Telegram refuses (401). */
  rejected: Set<string>
  /** No network: every call rejects. */
  isDown: boolean
  /** Every call hangs until the test's clock passes this long (a network that never answers). */
  hangMs: number
  updates: Map<string, Record<string, unknown>[]>
  nextUpdate: number
  nextMessage: number
  calls: { token: string; method: string; body: Record<string, unknown>; timeoutMs?: number }[]
  sent: Sent[]
}

export type World = {
  clock: MockClock
  files: Map<string, string>
  tg: FakeTelegram
  /** Prompts plugins submitted (replies from the phone). */
  submitted: { text: string; asUser: boolean }[]
  /** Lines written to the transcript or the debug log. */
  logs: { text: string; to: string }[]
}

const json = (status: number, body: unknown) => ({ value: { status, ok: status >= 200 && status < 300, headers: { 'content-type': 'application/json' }, text: JSON.stringify(body) } })

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))

function bot(seen: World, token: string, method: string, body: Record<string, unknown>) {
  const tg = seen.tg
  const me = tg.bots.get(token)
  if (me === undefined || tg.rejected.has(token)) return json(401, { ok: false, error_code: 401, description: 'Unauthorized' })
  switch (method) {
    case 'getMe':
      return json(200, { ok: true, result: { id: me.id, is_bot: true, first_name: 'Bot', username: me.username } })
    case 'getUpdates': {
      const offset = typeof body.offset === 'number' ? body.offset : 0
      const waiting = (tg.updates.get(token) ?? []).filter(update => Number(update.update_id) >= offset)
      if (offset > 0) tg.updates.set(token, waiting)
      return json(200, { ok: true, result: waiting })
    }
    case 'sendMessage': {
      tg.nextMessage += 1
      const markup = body.reply_markup as { inline_keyboard?: { text: string; callback_data: string }[][] } | undefined
      const reply = body.reply_parameters as { message_id?: number } | undefined
      tg.sent.push({
        token,
        chat: String(body.chat_id),
        id: tg.nextMessage,
        text: String(body.text),
        buttons: (markup?.inline_keyboard ?? []).flat().map(button => ({ label: button.text, data: button.callback_data })),
        ...(reply?.message_id !== undefined ? { replyTo: reply.message_id } : {}),
      })
      return json(200, { ok: true, result: { message_id: tg.nextMessage, chat: { id: Number(body.chat_id) } } })
    }
    case 'editMessageReplyMarkup': {
      const target = tg.sent.find(one => one.token === token && one.id === Number(body.message_id))
      if (target !== undefined) target.buttons = []
      return json(200, { ok: true, result: true })
    }
    case 'answerCallbackQuery':
      return json(200, { ok: true, result: true })
    default:
      return json(404, { ok: false, error_code: 404, description: `no method ${method}` })
  }
}

/** The owner (or anyone) writes to a bot privately, maybe replying to one of its messages. */
export function say(seen: World, input: { from: string; text: string; replyTo?: number; token?: string; name?: string; chat?: { id: number; type: string } }): void {
  const token = input.token ?? TOKEN
  seen.tg.nextUpdate += 1
  const list = seen.tg.updates.get(token) ?? []
  list.push({
    update_id: seen.tg.nextUpdate,
    message: {
      message_id: 9000 + seen.tg.nextUpdate,
      from: { id: Number(input.from), is_bot: false, first_name: input.name ?? (input.from === OWNER ? 'Owner' : 'Stranger') },
      chat: input.chat ?? { id: Number(input.from), type: 'private' },
      date: 0,
      text: input.text,
      ...(input.replyTo !== undefined ? { reply_to_message: { message_id: input.replyTo, from: { id: 1, is_bot: true } } } : {}),
    },
  })
  seen.tg.updates.set(token, list)
}

/** Someone taps a button under a bot's message. */
export function tap(seen: World, input: { from: string; messageId: number; data: string; token?: string }): void {
  const token = input.token ?? TOKEN
  seen.tg.nextUpdate += 1
  const list = seen.tg.updates.get(token) ?? []
  list.push({
    update_id: seen.tg.nextUpdate,
    callback_query: {
      id: `cb${seen.tg.nextUpdate}`,
      from: { id: Number(input.from), is_bot: false, first_name: 'Someone' },
      message: { message_id: input.messageId, chat: { id: Number(input.from === OWNER ? OWNER : input.from), type: 'private' }, date: 0 },
      data: input.data,
    },
  })
  seen.tg.updates.set(token, list)
}

/** The owner (or anyone) puts emoji on a bot's message ([] takes theirs off). */
export function react(seen: World, input: { from: string; messageId: number; emojis: string[]; token?: string }): void {
  const token = input.token ?? TOKEN
  seen.tg.nextUpdate += 1
  const list = seen.tg.updates.get(token) ?? []
  list.push({
    update_id: seen.tg.nextUpdate,
    message_reaction: {
      chat: { id: Number(input.from), type: 'private' },
      message_id: input.messageId,
      user: { id: Number(input.from), is_bot: false, first_name: 'Owner' },
      date: 0,
      old_reaction: [],
      new_reaction: input.emojis.map(emoji => ({ type: 'emoji', emoji })),
    },
  })
  seen.tg.updates.set(token, list)
}

/** The messages a bot sent to a chat, oldest first. */
export const sentTo = (seen: World, chat = OWNER): Sent[] => seen.tg.sent.filter(one => one.chat === chat)

/** Another session's file, as that session writes it (sessions/<id>.json). */
export const otherSession = (input: { id?: string; project?: string; lastSeen: number; sentIds?: string[]; waiting?: string[]; ended?: boolean }): [string, string] => [
  `${DIR}/sessions/${input.id ?? OTHER}.json`,
  JSON.stringify({ id: input.id ?? OTHER, project: input.project ?? 'blog', lastSeen: input.lastSeen, ended: input.ended ?? false, sentIds: input.sentIds ?? [], waiting: input.waiting ?? [] }),
]

/** The engine beneath the plugins. Register before the first `$` call. */
export function world(on: On, options: { now?: number; files?: Record<string, string>; base?: string } = {}): World {
  const seen: World = {
    clock: mock.clock(on, { now: options.now ?? Date.UTC(2026, 11, 4, 12, 0, 0) }),
    files: new Map(Object.entries(options.files ?? {})),
    tg: {
      base: options.base ?? API,
      bots: new Map([
        [TOKEN, { id: 111111, username: 'default_bot' }],
        [PROJECT_TOKEN, { id: 222222, username: 'shop_bot' }],
      ]),
      rejected: new Set(),
      isDown: false,
      hangMs: 0,
      updates: new Map(),
      nextUpdate: 100,
      nextMessage: 500,
      calls: [],
      sent: [],
    },
    submitted: [],
    logs: [],
  }
  mock.env(on, { HOME })
  mock.store(on)
  on('fs.read', (_$, e) => {
    const text = seen.files.get(e.path)
    return text === undefined ? { deny: `ENOENT: ${e.path}` } : { value: text }
  })
  on('fs.write', (_$, e) => {
    seen.files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.list', (_$, e) => {
    const names = [...seen.files.keys()].filter(path => parentOf(path) === e.path)
    if (names.length === 0) return { deny: `ENOENT: ${e.path}` }
    return { value: names.map(path => ({ name: path.slice(e.path.length + 1), kind: 'file' as const, size: (seen.files.get(path) ?? '').length, mtimeMs: 0, isLink: false })) }
  })
  on('http.fetch', async (_$, e) => {
    const match = /^(https?:\/\/[^/]+)\/bot([^/]+)\/(\w+)$/.exec(e.url)
    const body = typeof e.init?.body === 'string' ? (JSON.parse(e.init.body) as Record<string, unknown>) : {}
    seen.tg.calls.push({ token: match?.[2] ?? '', method: match?.[3] ?? e.url, body, ...(e.init?.timeoutMs !== undefined ? { timeoutMs: e.init.timeoutMs } : {}) })
    if (seen.tg.isDown) return { deny: `connect ECONNREFUSED ${e.url}` }
    if (seen.tg.hangMs > 0) await seen.clock.sleep(seen.tg.hangMs)
    if (match === null || match[1] !== seen.tg.base) return json(404, { ok: false, description: 'wrong address' })
    return bot(seen, match[2] ?? '', match[3] ?? '', body)
  })
  on('process.run', async (_$, e) => {
    if (e.argv[0] === 'sleep') {
      await seen.clock.sleep(Number(e.argv[1] ?? 1) * 1000)
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    return { deny: 'failed to start: ENOENT' }
  })
  on('session.id', () => ({ value: ME }))
  on('session.root', () => ({ value: ROOT }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('command.list', () => ({ value: [] }))
  // turn.complete is a notice to plugins: the engine's own result is empty.
  on('turn.complete', (_$, e) => ({ text: (e as { answer?: string }).answer ?? '' }) as never)
  on('prompt.submit', (_$, e) => {
    if (e.origin.kind === 'plugin') seen.submitted.push({ text: e.text, asUser: (e.origin as { asUser?: boolean }).asUser === true })
    return { text: e.text }
  })
  on('prompt.edit', (_$, e) => ({ text: e.text + e.inputText, cursor: e.cursor + e.inputText.length }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  // tool.check beneath relay: the engine's verdict for a call no rule allows is "ask" (a person decides).
  on('tool.check', () => ({ decision: 'ask' }) as never)
  on('classic.Notification', () => ({}))
  on('ui.log', (_$, e) => {
    seen.logs.push({ text: e.text, to: e.to ?? 'transcript' })
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  return seen
}

export const start = ($: Engine) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true } as never)

export const relay = async ($: Engine, args: string): Promise<string> =>
  (await $.command.run({ command: 'relay', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 160 } } as never)).text ?? ''

/** Moves time on in steps, so polls, heartbeats and the inbox all get their turns. */
export async function pass(seen: World, ms: number, step = 500): Promise<void> {
  for (let done = 0; done < ms; done += step) await seen.clock.advance(step)
}

/** Starts the session and lets the lease settle, so this session is the verified leader and has read the backlog. */
export async function lead($: Engine, seen: World): Promise<void> {
  await start($)
  await pass(seen, 12_000)
}
