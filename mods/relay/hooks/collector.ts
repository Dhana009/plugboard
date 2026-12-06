// The collector: an inbox bot's messages become items in the store, sorted to plugins' mailboxes, with a reaction.
// Run by the lease's leader inside a session (each poll) and by `/relay collect` with no session open. It touches
// files and the network only through the `Io` register.tsx hands it (the engine refuses `$` in an imported function).
// Its rules come from second-nature's shares collector, DJ's own plugin (second-nature/plugin/shares/collect.py:
// save_message, _react; items.py: write_new), as docs/design/relay-inbox-v1.md moves them into relay; the pending
// list (a failed download never holds the offset) and the lease checks before each write are the design's own.
import type { RelayAdapter, RelayItem, RelayItemEvent, RelayMail, RelayMedia, RelayNet, RelayUpdate } from '../types'
import { HTTP_FILE_MAX, ITEMS_KEEP } from './constants'
import { backoff } from './lease'
import { ITEM_FILE, UNSORTED, aboutOf, askData, doneKeys, fileNameOf, folderOf, itemOf, kindOf, localTime, mailKeys, mailLines, parseAskData, sortItem, trimEntries } from './inbox'
import type { Entry, ItemsState, Pending, Sorted } from './inbox'
import type { InboxRoute, InboxSettings } from './settings'

/** Every file and network call the collector makes. Reasons it returns never hold a token (register.tsx masks them). */
export type Io = {
  net: RelayNet
  now: () => Promise<number>
  read: (path: string) => Promise<string | undefined>
  write: (path: string, data: string | { base64: string }) => Promise<void>
  /** The version a file stands at, 0 when missing (for `writeAt`). */
  version: (path: string) => Promise<number>
  /** Writes only while the file still stands at `version` (0: only while missing); false on a miss. */
  writeAt: (path: string, text: string, version: number) => Promise<boolean>
  exists: (path: string) => Promise<boolean>
  rename: (from: string, to: string) => Promise<void>
  remove: (path: string) => Promise<void>
  size: (path: string) => Promise<number | undefined>
  list: (path: string) => Promise<{ name: string; kind: 'file' | 'dir' | 'other'; size: number }[]>
  /** Downloads a body as bytes through the engine (at most 4 MiB). `status`: the server answered, with an error. */
  bytes: (url: string) => Promise<{ ok: true; base64: string; length: number } | { ok: false; reason: string; status?: number }>
  /** Downloads to `out` with curl, the address given on standard input. `isMissing`: curl could not start. */
  curl: (url: string, out: string) => Promise<{ ok: true } | { ok: false; reason: string; isMissing?: boolean }>
  /** `x.relay.item` on the hub, in an open session (a collect run says nothing to the hub). */
  publish: (event: RelayItemEvent) => Promise<void>
  debug: (text: string) => void
}

/** One inbox bot as its reader sees it. */
export type Reader = {
  adapter: RelayAdapter
  token: string
  ownerId: string
  /** relay's key for the bot, `<app>-<bot id>`: its folder in items/, and it names the lease, poll and pending files. */
  key: string
  /** Its username without @, for people. */
  name: string
  route: InboxRoute
}

/** Where the inbox keeps things, under relay's folder (README, "What it stores"). */
export const inboxPaths = (dir: string) => ({
  items: (bot: string): string => `${dir}/items/${bot}`,
  state: (bot: string): string => `${dir}/items-${bot}.json`,
  pending: (bot: string): string => `${dir}/pending-${bot}.json`,
  mail: (plugin: string): string => `${dir}/mail/${plugin}.jsonl`,
  done: (plugin: string): string => `${dir}/done/${plugin}.jsonl`,
  mailDir: `${dir}/mail`,
  asks: `${dir}/asks`,
  collectLog: `${dir}/log/collect.jsonl`,
})

/** What the collector needs for one bot: the reader, the settings, the reader's files, and the look-ups. */
export type Context = {
  io: Io
  dir: string
  reader: Reader
  inbox: InboxSettings
  state: ItemsState
  /** Messages whose file waits for another try (`pending-<bot>.json`). */
  pending: Pending[]
  /** The tags that sort to each of the bot's plugins (`routeTags`). */
  tagsOf: (plugin: string) => readonly string[]
  /** The plugin whose notice relay sent as this message, when it was one (rule 1). */
  sourceOf: (messageId: string) => string | undefined
  /** The hub notice id that message carried, when relay sent it as a plugin's notice (relay-phone-v1, 13). */
  noticeOf?: (messageId: string) => string | undefined
  /** Whether this reader still holds the bot's lease: read back before every write for the bot. */
  isMine: () => Promise<boolean>
}

/** Another reader took the bot's lease: stop work on the bot at once; the new holder reads again what was not written. */
export class LeaseLost extends Error {
  constructor() {
    super('another reader holds the lease')
  }
}

/** Throws LeaseLost unless this reader still holds the lease (design, "Who collects"). */
export async function guard(ctx: Context): Promise<void> {
  if (!(await ctx.isMine())) throw new LeaseLost()
}

const nonce = (): string => Math.random().toString(36).slice(2, 10)
const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))
const baseOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const keyOf = (reader: Reader, id: string): string => `${reader.key}/${id}`

/** Moves a file written aside into place, unless something is there already: an existing file is never replaced. */
async function place(io: Io, aside: string, path: string): Promise<boolean> {
  if (await io.exists(path)) {
    await io.remove(aside).catch(() => undefined)
    return false
  }
  await io.rename(aside, path)
  return true
}

/** Writes a file once (items.py, write_new): written aside, then moved into place; false when it was there already. */
export async function writeOnce(io: Io, path: string, data: string | { base64: string }): Promise<boolean> {
  if (await io.exists(path)) return false
  const aside = `${parentOf(path)}/.${baseOf(path)}.${nonce()}.tmp`
  await io.write(aside, data)
  return place(io, aside, path)
}

type Fetched = { ok: true } | { ok: false; isFinal: boolean; reason: string }

/**
 * Downloads a message's file into the item's folder. relay never judges "too big" itself: only the app refusing the
 * file as too big is final, and curl missing for a file that needs it. Anything else is worth another try (pending).
 * One rule by the size the app reports: at most 4 MiB through the engine, more by curl; with no size, the engine
 * first and curl when it refuses.
 */
async function download(ctx: Context, media: RelayMedia, folder: string, name: string): Promise<Fetched> {
  const { io, reader } = ctx
  const { adapter, token } = reader
  if (adapter.getFile === undefined || adapter.fileUrl === undefined) return { ok: false, isFinal: true, reason: `${adapter.title} files cannot be downloaded` }
  const found = await adapter.getFile(io.net, token, media.fileId)
  if (!found.ok || found.path === undefined) {
    const reason = found.reason ?? 'no file'
    return found.isTooBig === true ? { ok: false, isFinal: true, reason: `${adapter.title} would not hand the file over as too big: ${reason}` } : { ok: false, isFinal: false, reason }
  }
  const url = adapter.fileUrl(token, found.path)
  const size = found.size ?? media.size
  const target = `${folder}/${name}`
  const aside = `${folder}/.${name}.${nonce()}.tmp`
  const keep = async (): Promise<Fetched> => {
    try {
      await guard(ctx)
    } catch (error) {
      await io.remove(aside).catch(() => undefined)
      throw error
    }
    await place(io, aside, target)
    return { ok: true }
  }
  let reason = ''
  if (size === undefined || size <= HTTP_FILE_MAX) {
    const got = await io.bytes(url)
    if (got.ok && (size === undefined || got.length === size)) {
      await io.write(aside, { base64: got.base64 })
      return keep()
    }
    // The server answered with an error, or the engine failed on a file it can carry: try again later.
    if (!got.ok && (got.status !== undefined || size !== undefined)) return { ok: false, isFinal: false, reason: got.reason }
    // No size and refused (maybe for size), or bytes that do not add up to the size (a hook re-read them): curl.
    reason = got.ok ? `the download gave ${got.length} of ${size ?? '?'} bytes` : got.reason
  }
  const curled = await io.curl(url, aside)
  if (curled.ok) {
    const wrote = await io.size(aside)
    if (size === undefined || wrote === size) return keep()
    await io.remove(aside).catch(() => undefined)
    return { ok: false, isFinal: false, reason: `curl gave ${wrote ?? 0} of ${size} bytes` }
  }
  await io.remove(aside).catch(() => undefined)
  if (curled.isMissing === true && (size === undefined || size > HTTP_FILE_MAX)) return { ok: false, isFinal: true, reason: 'curl is not installed, and this file needs it (over 4 MB, or of unknown size)' }
  return { ok: false, isFinal: false, reason: reason !== '' ? reason : curled.reason }
}

/**
 * Changes a mailbox safely beside another bot's reader writing the same one: `changed`, `same` (nothing to change)
 * or `failed` (it could not be read or written; never guessed as empty).
 */
async function changeLines(io: Io, path: string, change: (text: string) => string | undefined): Promise<'changed' | 'same' | 'failed'> {
  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const version = await io.version(path)
      const text = version === 0 ? '' : await io.read(path)
      if (text === undefined) break
      const next = change(text)
      if (next === undefined) return 'same'
      if (await io.writeAt(path, next, version)) return 'changed'
    }
  } catch {
    // A file that cannot be read or written: the caller tries again later.
  }
  io.debug(`relay: could not change ${baseOf(path)}`)
  return 'failed'
}

/** Adds a line to a mailbox unless the item is in it already (idempotent by key): `written`, `there` or `failed`. */
export async function appendMail(io: Io, path: string, line: RelayMail): Promise<'written' | 'there' | 'failed'> {
  const done = await changeLines(io, path, text => (mailKeys(text).includes(line.key) ? undefined : `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${JSON.stringify(line)}\n`))
  return done === 'changed' ? 'written' : done === 'same' ? 'there' : 'failed'
}

/** Takes an item off the unsorted list (the only mailbox relay ever takes a line from). */
// A miss leaves the line; the next resort finds the item already in its mailboxes (no second line) and drops it then.
const dropUnsorted = (io: Io, dir: string, key: string): Promise<'changed' | 'same' | 'failed'> =>
  changeLines(io, inboxPaths(dir).mail(UNSORTED), text =>
    mailKeys(text).includes(key) ? text.split('\n').filter(line => line.trim() !== '' && !mailKeys(line).includes(key)).map(line => `${line}\n`).join('') : undefined,
  )

/** The plugins an item already went to, from the mailboxes (when the reader's own file lost it). */
async function mailedTo(io: Io, dir: string, key: string): Promise<{ plugins: string[]; isUnsorted: boolean }> {
  const plugins: string[] = []
  let isUnsorted = false
  for (const entry of await io.list(inboxPaths(dir).mailDir).catch(() => [])) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue
    const plugin = entry.name.slice(0, -'.jsonl'.length)
    if (!mailKeys((await io.read(inboxPaths(dir).mail(plugin))) ?? '').includes(key)) continue
    if (plugin === UNSORTED) isUnsorted = true
    else plugins.push(plugin)
  }
  return { plugins, isUnsorted: isUnsorted && plugins.length === 0 }
}

export type Taken =
  | { status: 'saved' | 'had'; entry: Entry; sorted?: Sorted }
  | { status: 'pending'; reason: string }

/**
 * One message from the owner: saved as an item (with its file), 🤝, then sorted. `pending`: its file could not be
 * downloaded yet; nothing was written, and the caller keeps it on the pending list. `first`, for a pending message,
 * is when its download first failed: past inboxGiveUpHours the item is written without the file.
 */
export async function takeMessage(ctx: Context, up: RelayUpdate, first?: number): Promise<Taken> {
  const { io, reader, inbox, state } = ctx
  const now = await io.now()
  const at = up.date ?? now
  const key = keyOf(reader, up.key)
  const folder = `${inboxPaths(ctx.dir).items(reader.key)}/${localTime(at).day}/${folderOf(up.key)}`
  const known = state.entries.find(one => one.key === key)
  if (await io.exists(`${folder}/${ITEM_FILE}`)) {
    if (known !== undefined) return { status: 'had', entry: known }
    // Saved before, but this reader's file does not know it: learn where it went from the mailboxes.
    const went = await mailedTo(io, ctx.dir, key)
    const entry: Entry = { id: up.key, key, path: folder, messageId: up.messageId, chat: up.chat, kind: kindOf(up), at, plugins: went.plugins, ...(went.isUnsorted ? { isUnsorted: true } : {}) }
    state.entries.push(entry)
    if (went.plugins.length > 0 || went.isUnsorted) return { status: 'had', entry }
    return { status: 'had', entry, sorted: await sortNew(ctx, entry, up) }
  }
  let file: string | null = null
  let fileName: string | null = null
  let fileError: string | null = null
  if (up.media !== undefined) {
    const named = fileNameOf(up.media)
    fileName = named.original
    const got: Fetched = (await io.exists(`${folder}/${named.name}`)) ? { ok: true } : await download(ctx, up.media, folder, named.name)
    if (got.ok) file = named.name
    else if (got.isFinal) fileError = got.reason
    else if (first !== undefined && now - first >= inbox.giveUpMs) fileError = `${got.reason} (gave up after ${Math.round((now - first) / 3_600_000)} h)`
    else {
      io.debug(`relay: ${reader.key} ${up.key}: the file was not downloaded: ${got.reason}`)
      return { status: 'pending', reason: got.reason }
    }
  }
  const about = aboutOf(up, at, state.entries, inbox.aboutMs)
  const notice = up.replyTo === undefined ? null : (ctx.noticeOf?.(up.replyTo) ?? null)
  const item: RelayItem = itemOf({ up, bot: reader.key, botName: reader.name, app: reader.adapter.id, at, file, fileName, fileError, about, notice })
  await guard(ctx)
  const isNew = await writeOnce(io, `${folder}/${ITEM_FILE}`, `${JSON.stringify(item, null, 2)}\n`)
  const entry: Entry = { id: up.key, key, path: folder, messageId: up.messageId, chat: up.chat, kind: item.kind, at, plugins: [] }
  state.entries = trimEntries([...state.entries.filter(one => one.key !== key), entry], ITEMS_KEEP)
  if (!isNew) return { status: 'had', entry }
  if (inbox.savedReaction !== '') await react(io, reader, entry, inbox.savedReaction)
  return { status: 'saved', entry, sorted: await sortNew(ctx, entry, up) }
}

/** Tries each pending download that is due again: saved with its file, or past the give-up time without it. */
export async function retryPending(ctx: Context): Promise<Entry[]> {
  const now = await ctx.io.now()
  const saved: Entry[] = []
  for (const one of [...ctx.pending]) {
    if (one.retryAt > now) continue
    const taken = await takeMessage(ctx, one.update, one.first)
    if (taken.status === 'pending') {
      one.reason = taken.reason
      one.waitMs = backoff(one.waitMs)
      one.retryAt = now + one.waitMs
      continue
    }
    ctx.pending = ctx.pending.filter(other => other !== one)
    if (taken.status === 'saved') saved.push(taken.entry)
  }
  return saved
}

/** A message whose file failed: on the pending list (once), to be tried again from the next beat or run. */
export function addPending(ctx: Context, up: RelayUpdate, reason: string, now: number): void {
  if (ctx.pending.some(one => one.update.key === up.key)) return
  const waitMs = backoff(0)
  ctx.pending.push({ update: up, first: now, retryAt: now + waitMs, waitMs, reason })
}

async function react(io: Io, reader: Reader, entry: Entry, emoji: string): Promise<boolean> {
  if (reader.adapter.react === undefined) return true
  const done = await reader.adapter.react(io.net, reader.token, entry.chat, entry.messageId, emoji)
  if (!done.ok) io.debug(`relay: ${reader.key} ${entry.id}: no reaction: ${done.reason ?? ''}`)
  return done.ok
}

/** The plugins a reply goes to by rule 1: where the replied item went, or the plugin whose notice it answers. */
function replyPlugins(ctx: Context, chat: string, replyTo: string | undefined, self: string): string[] {
  if (replyTo === undefined) return []
  const replied = ctx.state.entries.find(one => one.messageId === replyTo && one.chat === chat && one.key !== self)
  if (replied !== undefined) return replied.plugins
  const source = ctx.sourceOf(replyTo)
  return source === undefined ? [] : [source]
}

/** Sorts a new item: into the mailboxes the rules name, or into _unsorted with a "Who is this for?" question. */
async function sortNew(ctx: Context, entry: Entry, up: RelayUpdate): Promise<Sorted> {
  const { io, reader } = ctx
  const sorted = sortItem(reader.route, up.text, replyPlugins(ctx, up.chat, up.replyTo, entry.key), ctx.tagsOf)
  if ('to' in sorted) {
    await deliver(ctx, entry, sorted.to)
    return sorted
  }
  entry.isUnsorted = true
  await appendMail(io, inboxPaths(ctx.dir).mail(UNSORTED), { key: entry.key, path: entry.path, at: await io.now() })
  const buttons = sorted.ask.map(plugin => ({ label: plugin, data: askData(folderOf(entry.id), plugin) }))
  const asked = await reader.adapter.send(io.net, reader.token, entry.chat, 'Who is this for?', buttons, entry.messageId)
  if (!asked.ok) io.debug(`relay: ${reader.key} ${entry.id}: the question was not sent: ${asked.reason ?? ''}`)
  return sorted
}

/**
 * Sorts an item to plugins: adds them to its full list, and writes each one's mailbox line (and `x.relay.item` in an
 * open session). A line that could not be written stays on the item's `missing` list, tried again at every beat and
 * collect (appendMail adds no second line); the item is not done until nothing is missing.
 */
async function deliver(ctx: Context, entry: Entry, plugins: readonly string[]): Promise<void> {
  const at = await ctx.io.now()
  entry.plugins = [...new Set([...entry.plugins, ...plugins])]
  const missing = new Set([...(entry.missing ?? []), ...plugins])
  for (const plugin of plugins) {
    const wrote = await appendMail(ctx.io, inboxPaths(ctx.dir).mail(plugin), { key: entry.key, path: entry.path, at })
    if (wrote === 'failed') continue
    missing.delete(plugin)
    if (wrote === 'written') await ctx.io.publish({ plugin, key: entry.key, path: entry.path })
  }
  if (missing.size > 0) {
    entry.missing = [...missing]
    ctx.io.debug(`relay: ${ctx.reader.key} ${entry.id}: ${entry.missing.join(', ')}: mailbox not written yet; tried again at the next beat`)
  } else delete entry.missing
  delete entry.isUnsorted
}

/** Writes the mailbox lines an earlier sort could not (only those). Resolves how many items are now complete. */
export async function retryMissing(ctx: Context): Promise<number> {
  let complete = 0
  for (const entry of ctx.state.entries.filter(one => (one.missing ?? []).length > 0)) {
    await guard(ctx)
    await deliver(ctx, entry, entry.missing ?? [])
    if (entry.missing === undefined) complete += 1
  }
  return complete
}

/**
 * Sorts again, with the routes as they are now, every item of this bot waiting on the unsorted list: one that now
 * matches a rule goes to that mailbox and leaves the list; the rest keep waiting (design, "When inboxRoutes changes").
 * An item already sorted is never sorted again. Resolves how many moved.
 */
export async function resortUnsorted(ctx: Context): Promise<number> {
  const { io, reader } = ctx
  const waiting = mailLines((await io.read(inboxPaths(ctx.dir).mail(UNSORTED))) ?? '').filter(line => line.key.startsWith(`${reader.key}/`))
  let moved = 0
  for (const line of waiting) {
    let item: RelayItem
    try {
      item = JSON.parse((await io.read(`${line.path}/${ITEM_FILE}`)) ?? '') as RelayItem
    } catch {
      continue
    }
    const ids = (item[reader.adapter.id] ?? {}) as { message_id?: string; chat_id?: string }
    const chat = String(ids.chat_id ?? '')
    const sorted = sortItem(reader.route, item.text, replyPlugins(ctx, chat, item.reply_to ?? undefined, line.key), ctx.tagsOf)
    if (!('to' in sorted)) continue
    const known = ctx.state.entries.find(one => one.key === line.key)
    const entry: Entry = known ?? { id: item.id, key: line.key, path: line.path, messageId: String(ids.message_id ?? ''), chat, kind: item.kind, at: Date.parse(item.date) || 0, plugins: [] }
    if (known === undefined) ctx.state.entries = trimEntries([...ctx.state.entries, entry], ITEMS_KEEP)
    await guard(ctx)
    await deliver(ctx, entry, sorted.to)
    await dropUnsorted(io, ctx.dir, line.key)
    moved += 1
  }
  return moved
}

/** A tap on a "Who is this for?" button: the item goes to that plugin. Resolves the text the tapper sees, or undefined when the tap is not one. */
export async function takeTap(ctx: Context, up: RelayUpdate): Promise<string | undefined> {
  const asked = up.tap === undefined ? null : parseAskData(up.tap.data)
  if (asked === null) return undefined
  const { io, reader } = ctx
  const entry = ctx.state.entries.find(one => folderOf(one.id) === asked.folder)
  if (entry === undefined) return 'That message is no longer waiting.'
  if (entry.isUnsorted !== true) return `Already sent to ${entry.plugins.join(', ') || 'a plugin'}.`
  if (!reader.route.plugins.includes(asked.plugin)) return `${asked.plugin} no longer reads this bot.`
  await guard(ctx)
  await deliver(ctx, entry, [asked.plugin])
  await dropUnsorted(io, ctx.dir, entry.key)
  await reader.adapter.clearButtons(io.net, reader.token, up.chat, up.messageId)
  return `Sent to ${asked.plugin}.`
}

/** Puts the done reaction on every item each plugin it went to has marked done (by key). Resolves how many. */
export async function markDone(ctx: Context): Promise<number> {
  // Done only when every mailbox line is written and every plugin on the full list marked it.
  const waiting = ctx.state.entries.filter(one => one.plugins.length > 0 && one.isUnsorted !== true && (one.missing ?? []).length === 0 && one.isDone !== true)
  if (waiting.length === 0) return 0
  const dones = new Map<string, Set<string>>()
  const doneOf = async (plugin: string): Promise<Set<string>> => {
    const known = dones.get(plugin) ?? doneKeys((await ctx.io.read(inboxPaths(ctx.dir).done(plugin))) ?? '')
    dones.set(plugin, known)
    return known
  }
  let count = 0
  for (const entry of waiting) {
    let isAll = true
    for (const plugin of entry.plugins) if (!(await doneOf(plugin)).has(entry.key)) isAll = false
    if (!isAll) continue
    if (ctx.inbox.doneReaction !== '' && !(await react(ctx.io, ctx.reader, entry, ctx.inbox.doneReaction))) continue
    entry.isDone = true
    count += 1
  }
  return count
}

/** A plugin's ask to read a bot (`asks/<plugin>.json`, written by that plugin). */
export type Ask = { plugin: string; why: string; tag: string }

export async function readAsks(io: Io, dir: string): Promise<Ask[]> {
  const asks: Ask[] = []
  for (const entry of await io.list(inboxPaths(dir).asks).catch(() => [])) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
    try {
      const raw = JSON.parse((await io.read(`${inboxPaths(dir).asks}/${entry.name}`)) ?? '') as Record<string, unknown>
      const plugin = typeof raw.plugin === 'string' && raw.plugin !== '' ? raw.plugin : entry.name.slice(0, -'.json'.length)
      asks.push({ plugin, why: typeof raw.why === 'string' ? raw.why : '', tag: typeof raw.tag === 'string' ? raw.tag : '' })
    } catch {
      // A file the plugin is still writing, or not JSON: read next time.
    }
  }
  return asks
}

/** The tag each plugin asked for, by plugin. */
export const askedTags = (asks: readonly Ask[]): Record<string, string> => Object.fromEntries(asks.filter(one => one.tag !== '').map(one => [one.plugin, one.tag]))

/** Bytes under a folder, every level down. */
export async function sizeOf(io: Io, path: string): Promise<number> {
  let total = 0
  for (const entry of await io.list(path).catch(() => [])) {
    if (entry.kind === 'dir') total += await sizeOf(io, `${path}/${entry.name}`)
    else total += entry.size
  }
  return total
}
