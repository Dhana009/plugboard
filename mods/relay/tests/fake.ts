// The engine beneath relay in its tests: files, Telegram, the session, the clock, all in memory.
// Adapted from Plagemes, claude-mods telegram-bridge (MIT), tests/fake.ts: the in-memory Telegram (updates,
// sends, taps) and the file system; relay's version serves several bots by token and any API address.
// The inbox's parts (files to download, reactions, media messages, a second reader's 409, curl, the OS scheduler's
// commands) are relay's own, for tests/inbox.test.ts.
import { mock } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'
import type { On } from 'claude-code'

/**
 * The test engine hands an `fs.*` hook the path it resolved: on Windows `/home/me/x` arrives as `D:\\home\\me\\x` (or under the
 * working folder, if read as relative). The
 * fake keys its files by the path with `/` only and no drive letter, so a test finds `/home/me/x` on every system
 * (Windows CI found the hub's fakes missing every file written there; relay's fake had the same pattern).
 */
export const norm = (path: string): string => {
  const slashed = path.replace(/\\/g, '/').replace(/^[A-Za-z]:(?=\/)/, '')
  // Seen as relative (no drive), the path may come with the working folder in front: cut back to the test's home.
  const at = slashed.indexOf('/home/me/')
  return at > 0 ? slashed.slice(at) : slashed
}

/** A Map keyed by `norm`ed paths, whichever spelling a hook or a test uses. */
export class PathMap<V> extends Map<string, V> {
  constructor(entries: Iterable<readonly [string, V]> = []) {
    super()
    for (const [path, value] of entries) this.set(path, value)
  }
  override get(path: string): V | undefined {
    return super.get(norm(path))
  }
  override has(path: string): boolean {
    return super.has(norm(path))
  }
  override set(path: string, value: V): this {
    return super.set(norm(path), value)
  }
  override delete(path: string): boolean {
    return super.delete(norm(path))
  }
}

export const HOME = '/home/me'
export const DIR = `${HOME}/.claude/plugboard/relay`
export const ROOT = '/work/shop'
export const ME = 'sess-aaaa1111'
export const OTHER = 'sess-bbbb2222'
export const TOKEN = '111111:AAEdefaultTokenForTests0123456789ab'
export const PROJECT_TOKEN = '222222:BBEprojectTokenForTests012345678cd'
/** A bot used only as an inbox (telegramInboxTokens): it belongs to no session. */
export const INBOX_TOKEN = '333333:CCEinboxTokenForTests0123456789abcde'
export const OWNER = '4242'
export const STRANGER = '555'
export const API = 'https://api.telegram.org'

/** The settings of a configured install: relay on, a token, the owner. */
export const ON = { enabled: true, telegramToken: TOKEN, telegramOwnerId: OWNER } as const
/**
 * The same with every kind switched to always, and the sender line on every message (senderLineMinutes 0, as before
 * relay 0.6.0): the contract test (R5) reads each message's second line, and runs unchanged.
 */
export const ALL = { ...ON, permission: 'always', blocked: 'always', question: 'always', done: 'always', notice: 'always', senderLineMinutes: 0 } as const

export type Sent = { token: string; chat: string; id: number; text: string; buttons: { label: string; data: string }[]; replyTo?: number; entities?: { type: string; offset: number; length: number }[] }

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
  /** Files the bots received, by file id: where getFile says they are, and their bytes (as text). */
  files: Map<string, { path: string; content: string; size: number }>
  /** How many more downloads of a file fail (a 500), by file id. */
  failing: Map<string, number>
  /** Tokens another reader is polling: getUpdates answers 409 (one reader per bot). */
  conflict: Set<string>
  /** Downloads of a file's bytes through the engine, by file path. */
  downloads: string[]
}

export type World = {
  clock: MockClock
  files: Map<string, string>
  tg: FakeTelegram
  /** Prompts plugins submitted (replies from the phone). */
  submitted: { text: string; asUser: boolean }[]
  /** The questions $.ui.ask put to the person (/relay inbox), the answers they will give in order, and what $.config.set wrote. */
  asked: unknown[]
  answers: string[]
  configs: { key: string; value: unknown }[]
  /** Lines written to the transcript or the debug log. */
  logs: { text: string; to: string }[]
  /** Every process relay ran: its arguments and what it got on standard input. */
  processes: { argv: string[]; stdin?: string }[]
  /** Whether curl is installed. */
  hasCurl: boolean
  /** How long each curl download takes, on the test's clock. */
  curlMs: number
  /** Paths whose read, look (exists, stat) fails as a broken disk would, and paths whose write fails. */
  unreadable: Set<string>
  unwritable: Set<string>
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
    case 'getFile': {
      const file = tg.files.get(String(body.file_id))
      if (file === undefined) return json(400, { ok: false, error_code: 400, description: 'Bad Request: invalid file_id' })
      if (file.size > 20 * 1024 * 1024) return json(400, { ok: false, error_code: 400, description: 'Bad Request: file is too big' })
      return json(200, { ok: true, result: { file_id: body.file_id, file_size: file.size, file_path: file.path } })
    }
    case 'setMessageReaction':
      return json(200, { ok: true, result: true })
    case 'getUpdates': {
      if (tg.conflict.has(token)) return json(409, { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request; make sure that only one bot instance is running' })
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
        ...(Array.isArray(body.entities) ? { entities: body.entities as Sent['entities'] } : {}),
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

/** A message's file, as Telegram describes it in the message. A sticker is a message relay keeps as `other`, with no file. */
export type Media = { field: 'voice' | 'audio' | 'photo' | 'video' | 'video_note' | 'document' | 'sticker'; content?: string; size?: number; name?: string; isSizeHidden?: boolean }

/**
 * The owner (or anyone) sends a bot anything: text with entities, a caption, a file, maybe replying to a message.
 * `at` is when it was sent (ms; the clock's now by default). Resolves the update's and the message's ids and the file's id.
 */
export function share(seen: World, input: { from?: string; token?: string; text?: string; caption?: string; entities?: unknown[]; media?: Media; at?: number; replyTo?: number; chat?: { id: number; type: string } }): { update: number; message: number; fileId: string } {
  const token = input.token ?? TOKEN
  const from = input.from ?? OWNER
  seen.tg.nextUpdate += 1
  const update = seen.tg.nextUpdate
  const fileId = `file${update}`
  const media = input.media
  const content = media?.content ?? (media?.size !== undefined && media.size <= 6_000_000 ? 'x'.repeat(media.size) : `bytes of ${media?.field ?? ''} ${update}`)
  const size = media?.size ?? new TextEncoder().encode(content).length
  if (media !== undefined && media.field !== 'sticker') seen.tg.files.set(fileId, { path: `${media.field}/${fileId}.bin`, content, size })
  const part = { file_id: fileId, file_unique_id: `u${fileId}`, ...(media?.isSizeHidden === true ? {} : { file_size: size }), ...(media?.name === undefined ? {} : { file_name: media.name }) }
  const list = seen.tg.updates.get(token) ?? []
  list.push({
    update_id: update,
    message: {
      message_id: 9000 + update,
      from: { id: Number(from), is_bot: false, first_name: from === OWNER ? 'Owner' : 'Stranger' },
      chat: input.chat ?? { id: Number(from), type: 'private' },
      date: Math.floor((input.at ?? seen.clock.now()) / 1000),
      ...(input.text === undefined ? {} : { text: input.text }),
      ...(input.caption === undefined ? {} : { caption: input.caption }),
      ...(input.entities === undefined ? {} : { [input.caption === undefined ? 'entities' : 'caption_entities']: input.entities }),
      ...(media === undefined ? {} : media.field === 'photo' ? { photo: [{ file_id: `small${update}`, file_size: 10 }, part] } : media.field === 'sticker' ? { sticker: { file_id: fileId, emoji: '🙂' } } : { [media.field]: part }),
      ...(input.replyTo !== undefined ? { reply_to_message: { message_id: input.replyTo, from: { id: 1, is_bot: true } } } : {}),
    },
  })
  seen.tg.updates.set(token, list)
  return { update, message: 9000 + update, fileId }
}

/** The messages a bot sent to a chat, oldest first. */
export const sentTo = (seen: World, chat = OWNER): Sent[] => seen.tg.sent.filter(one => one.chat === chat)

/** Another session's file, as that session writes it (sessions/<id>.json). */
export const otherSession = (input: { id?: string; project?: string; lastSeen: number; sentIds?: string[]; waiting?: string[]; ended?: boolean }): [string, string] => [
  `${DIR}/sessions/${input.id ?? OTHER}.json`,
  JSON.stringify({ id: input.id ?? OTHER, project: input.project ?? 'blog', lastSeen: input.lastSeen, ended: input.ended ?? false, sentIds: input.sentIds ?? [], waiting: input.waiting ?? [] }),
]

/** The engine beneath the plugins. Register before the first `$` call. */
export function world(on: On, options: { now?: number; files?: Record<string, string>; base?: string; env?: Record<string, string>; platform?: string } = {}): World {
  const seen: World = {
    clock: mock.clock(on, { now: options.now ?? Date.UTC(2026, 11, 4, 12, 0, 0) }),
    files: new PathMap(Object.entries(options.files ?? {})),
    tg: {
      base: options.base ?? API,
      bots: new Map([
        [TOKEN, { id: 111111, username: 'default_bot' }],
        [PROJECT_TOKEN, { id: 222222, username: 'shop_bot' }],
        [INBOX_TOKEN, { id: 333333, username: 'memory_bot' }],
      ]),
      rejected: new Set(),
      isDown: false,
      hangMs: 0,
      updates: new Map(),
      nextUpdate: 100,
      nextMessage: 500,
      calls: [],
      sent: [],
      files: new Map(),
      failing: new Map(),
      conflict: new Set(),
      downloads: [],
    },
    submitted: [],
    asked: [],
    answers: [],
    configs: [],
    logs: [],
    processes: [],
    hasCurl: false,
    curlMs: 0,
    unreadable: new Set(),
    unwritable: new Set(),
  }
  const versions = new PathMap<number>()
  let version = 0
  const stamp = (path: string): number => {
    version += 1
    versions.set(path, version)
    return version
  }
  const isDir = (path: string): boolean => [...seen.files.keys()].some(one => one.startsWith(`${path}/`))
  mock.env(on, { HOME, PATH: '/usr/bin:/bin', ...options.env })
  mock.store(on)
  on('fs.read', (_$, e) => {
    if (seen.unreadable.has(norm(e.path))) return { deny: `EIO: ${norm(e.path)}` }
    const text = seen.files.get(norm(e.path))
    return text === undefined ? { deny: `ENOENT: ${norm(e.path)}` } : { value: text }
  })
  on('fs.write', (_$, e) => {
    if (seen.unwritable.has(norm(e.path))) return { deny: `EACCES: ${norm(e.path)}` }
    const standing = seen.files.has(norm(e.path)) ? (versions.get(norm(e.path)) ?? stamp(norm(e.path))) : 0
    if (e.ifVersion !== undefined && e.ifVersion !== standing) return { value: { isSet: false, version: standing } }
    seen.files.set(norm(e.path), e.text)
    const now = stamp(norm(e.path))
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: now } }
  })
  on('fs.list', (_$, e) => {
    const names = [...seen.files.keys()].filter(path => parentOf(path) === norm(e.path))
    const dirs = [...new Set([...seen.files.keys()].filter(path => path.startsWith(`${norm(e.path)}/`) && parentOf(path) !== norm(e.path)).map(path => path.slice(norm(e.path).length + 1).split('/')[0] ?? ''))]
    if (names.length === 0 && dirs.length === 0) return { deny: `ENOENT: ${norm(e.path)}` }
    return {
      value: [
        ...names.map(path => ({ name: path.slice(norm(e.path).length + 1), kind: 'file' as const, size: (seen.files.get(path) ?? '').length, mtimeMs: 0, isLink: false })),
        ...dirs.map(name => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })),
      ],
    }
  })
  on('fs.exists', (_$, e) => (seen.unreadable.has(norm(e.path)) ? { deny: `EIO: ${norm(e.path)}` } : { value: seen.files.has(norm(e.path)) || isDir(norm(e.path)) }))
  on('fs.stat', (_$, e) => {
    if (seen.unreadable.has(norm(e.path))) return { deny: `EIO: ${norm(e.path)}` }
    const text = seen.files.get(norm(e.path))
    if (text !== undefined) return { value: { kind: 'file' as const, size: new TextEncoder().encode(text).length, mtimeMs: 0, isLink: false, version: versions.get(norm(e.path)) ?? stamp(norm(e.path)) } }
    if (isDir(norm(e.path))) return { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false, version: 1 } }
    return { deny: `stat failed: ENOENT` }
  })
  on('fs.rename', (_$, e) => {
    const text = seen.files.get(e.from)
    if (text === undefined) return { deny: `rename failed: ENOENT` }
    seen.files.delete(e.from)
    seen.files.set(e.to, text)
    stamp(e.to)
    return { value: undefined }
  })
  on('fs.remove', (_$, e) => {
    if (!seen.files.delete(norm(e.path))) return { deny: `remove failed: ENOENT` }
    versions.delete(norm(e.path))
    return { value: undefined }
  })
  on('session.info', () => ({ value: { transcriptPath: '', platform: (options.platform ?? 'macos') as 'macos' } }) as never)
  on('http.fetch', async (_$, e) => {
    const download = /^(https?:\/\/[^/]+)\/file\/bot([^/]+)\/(.+)$/.exec(e.url)
    if (download !== null) {
      seen.tg.downloads.push(download[3] ?? '')
      if (seen.tg.isDown) return { deny: `connect ECONNREFUSED ${e.url}` }
      const file = [...seen.tg.files.entries()].find(([, one]) => one.path === download[3])
      if (file === undefined || !seen.tg.bots.has(download[2] ?? '') || download[1] !== seen.tg.base) return { value: { status: 404, ok: false, headers: {}, text: 'Not Found' } }
      const fails = seen.tg.failing.get(file[0]) ?? 0
      if (fails > 0) {
        seen.tg.failing.set(file[0], fails - 1)
        return { value: { status: 500, ok: false, headers: {}, text: 'Internal Server Error' } }
      }
      return { value: { status: 200, ok: true, headers: { 'content-type': 'application/octet-stream' }, text: file[1].content } }
    }
    const match = /^(https?:\/\/[^/]+)\/bot([^/]+)\/(\w+)$/.exec(e.url)
    const body = typeof e.init?.body === 'string' ? (JSON.parse(e.init.body) as Record<string, unknown>) : {}
    seen.tg.calls.push({ token: match?.[2] ?? '', method: match?.[3] ?? e.url, body, ...(e.init?.timeoutMs !== undefined ? { timeoutMs: e.init.timeoutMs } : {}) })
    if (seen.tg.isDown) return { deny: `connect ECONNREFUSED ${e.url}` }
    if (seen.tg.hangMs > 0) await seen.clock.sleep(seen.tg.hangMs)
    if (match === null || match[1] !== seen.tg.base) return json(404, { ok: false, description: 'wrong address' })
    return bot(seen, match[2] ?? '', match[3] ?? '', body)
  })
  on('process.run', async (_$, e) => {
    const done = (exitCode: number, stdout = '', stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    if (e.argv[0] === 'sleep') {
      await seen.clock.sleep(Number(e.argv[1] ?? 1) * 1000)
      return done(0)
    }
    seen.processes.push({ argv: [...e.argv], ...(e.init?.stdin === undefined ? {} : { stdin: e.init.stdin }) })
    if (e.argv[0] === 'curl') {
      if (!seen.hasCurl) return { deny: 'failed to start: ENOENT' }
      if (seen.curlMs > 0) await seen.clock.sleep(seen.curlMs)
      const address = /url = "([^"]+)"/.exec(e.init?.stdin ?? '')?.[1] ?? ''
      const out = e.argv[e.argv.indexOf('-o') + 1] ?? ''
      const file = [...seen.tg.files.values()].find(one => address.endsWith(`/${one.path}`))
      if (file === undefined) return done(22, '', 'curl: (22) The requested URL returned error: 404')
      seen.files.set(out, file.content)
      stamp(out)
      return done(0)
    }
    if (e.argv[0] === '/bin/sh' || e.argv[0] === 'where') return done(0, '/usr/local/bin/claude\n')
    if (e.argv[0] === 'id') return done(0, '501\n')
    if (['launchctl', 'systemctl', 'schtasks'].includes(e.argv[0] ?? '')) return done(0)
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
  on('tool.check', (_$, e) => ({ decision: (e as { tool?: string }).tool === 'AskUserQuestion' ? 'allow' : 'ask' }) as never)
  on('tool.call', async (_$, e, next) => {
    if ((e as { tool?: string }).tool !== 'AskUserQuestion') return next(e)
    seen.asked.push(e)
    const answer = seen.answers.shift()
    return (answer === undefined ? { deny: 'no one to answer' } : { result: { questions: (e as { questions?: unknown[] }).questions ?? [], answers: Object.fromEntries(((e as { questions?: { question: string }[] }).questions ?? []).map(one => [one.question, answer])) } }) as never
  })
  on('config.set', (_$, e) => {
    seen.configs.push({ key: e.key, value: e.value })
    return { value: e.value }
  })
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
