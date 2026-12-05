// The collector: an inbox bot's messages become items in the store, sorted to plugins' mailboxes, with a reaction.
// Run by the lease's leader inside a session (each poll) and by `/relay collect` with no session open. It touches
// files and the network only through the `Io` register.tsx hands it (the engine refuses `$` in an imported function).
// Its rules come from second-nature's shares collector, DJ's own plugin (second-nature/plugin/shares/collect.py:
// save_message, _react; items.py: write_new), as docs/design/relay-inbox-v1.md moves them into relay.
import type { RelayAdapter, RelayItemEvent, RelayMail, RelayMedia, RelayNet, RelayUpdate } from '../types'
import { HTTP_FILE_MAX, ITEMS_KEEP } from './constants'
import { ITEM_FILE, UNSORTED, aboutOf, askData, doneIds, fileNameOf, folderOf, itemOf, kindOf, localTime, mailIds, parseAskData, sortItem, trimEntries } from './inbox'
import type { Entry, ItemsState, Sorted } from './inbox'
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
  /** The bot's username without @: its folder in items/ and its name in mail lines. */
  bot: string
  /** `<app>-<bot id>`: names the lease, the poll file and the reader's own file. */
  key: string
  route: InboxRoute
}

/** Where the inbox keeps things, under relay's folder (README, "What it stores"). */
export const inboxPaths = (dir: string) => ({
  items: (bot: string): string => `${dir}/items/${bot}`,
  state: (key: string): string => `${dir}/items-${key}.json`,
  mail: (plugin: string): string => `${dir}/mail/${plugin}.jsonl`,
  done: (plugin: string): string => `${dir}/done/${plugin}.jsonl`,
  mailDir: `${dir}/mail`,
  asks: `${dir}/asks`,
  collectLog: `${dir}/log/collect.jsonl`,
})

/** What the collector needs for one bot: the reader, the settings, the reader's state, and two look-ups. */
export type Context = {
  io: Io
  dir: string
  reader: Reader
  inbox: InboxSettings
  state: ItemsState
  /** The tag a plugin asked for (`asks/<plugin>.json`), else its name. */
  tagOf: (plugin: string) => string
  /** The plugin whose notice relay sent as this message, when it was one (rule 1). */
  sourceOf: (messageId: string) => string | undefined
}

const nonce = (): string => Math.random().toString(36).slice(2, 10)
const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))
const baseOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const megabytes = (bytes: number): string => `${Math.round(bytes / 1_048_576)} MB`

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
 * Downloads a message's file into the item's folder. Over the app's limit, or with no curl for a file over 4 MB, is
 * final (the item is kept without it); anything else is worth another try. Up to 4 MB through the engine, larger by curl.
 */
async function download(io: Io, reader: Reader, media: RelayMedia, folder: string, name: string): Promise<Fetched> {
  const { adapter, token } = reader
  const limit = adapter.fileLimit ?? Number.POSITIVE_INFINITY
  const tooBig = `the file is over ${adapter.title}'s ${megabytes(limit)} download limit`
  if (media.size !== undefined && media.size > limit) return { ok: false, isFinal: true, reason: tooBig }
  if (adapter.getFile === undefined || adapter.fileUrl === undefined) return { ok: false, isFinal: true, reason: `${adapter.title} files cannot be downloaded` }
  const found = await adapter.getFile(io.net, token, media.fileId)
  if (!found.ok || found.path === undefined) return { ok: false, isFinal: found.isTooBig === true, reason: found.isTooBig === true ? tooBig : (found.reason ?? 'no file') }
  const url = adapter.fileUrl(token, found.path)
  const size = found.size ?? media.size
  const target = `${folder}/${name}`
  const aside = `${folder}/.${name}.${nonce()}.tmp`
  let reason = ''
  if (size === undefined || size <= HTTP_FILE_MAX) {
    const got = await io.bytes(url)
    if (got.ok && (size === undefined || got.length === size)) {
      await io.write(aside, { base64: got.base64 })
      await place(io, aside, target)
      return { ok: true }
    }
    if (!got.ok && got.status !== undefined) return { ok: false, isFinal: false, reason: got.reason }
    reason = got.ok ? `the download gave ${got.length} of ${size ?? '?'} bytes` : got.reason
  }
  const curled = await io.curl(url, aside)
  if (curled.ok) {
    const wrote = await io.size(aside)
    if (size === undefined || wrote === size) {
      await place(io, aside, target)
      return { ok: true }
    }
    await io.remove(aside).catch(() => undefined)
    return { ok: false, isFinal: false, reason: `curl gave ${wrote ?? 0} of ${size} bytes` }
  }
  await io.remove(aside).catch(() => undefined)
  if (curled.isMissing === true && size !== undefined && size > HTTP_FILE_MAX) return { ok: false, isFinal: true, reason: `curl is not installed, and a file over ${megabytes(HTTP_FILE_MAX)} needs it` }
  return { ok: false, isFinal: false, reason: reason !== '' ? reason : curled.reason }
}

/** Where a mailbox line goes in or out, safely beside another bot's reader writing the same mailbox. */
async function changeLines(io: Io, path: string, change: (text: string) => string | undefined): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const version = await io.version(path)
    const text = version === 0 ? '' : ((await io.read(path)) ?? '')
    const next = change(text)
    if (next === undefined) return false
    if (await io.writeAt(path, next, version)) return true
  }
  io.debug(`relay: could not change ${baseOf(path)}: another writer kept it busy`)
  return false
}

/** Adds a line to a mailbox unless the item is in it already. */
export const appendMail = (io: Io, path: string, line: RelayMail): Promise<boolean> =>
  changeLines(io, path, text => (mailIds(text).includes(line.id) ? undefined : `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${JSON.stringify(line)}\n`))

const dropMail = (io: Io, path: string, id: string): Promise<boolean> =>
  changeLines(io, path, text => (mailIds(text).includes(id) ? text.split('\n').filter(line => line.trim() !== '' && !mailIds(line).includes(id)).map(line => `${line}\n`).join('') : undefined))

/** The plugins an item already went to, from the mailboxes (when the reader's own file lost it). */
async function mailedTo(io: Io, dir: string, id: string): Promise<{ plugins: string[]; isUnsorted: boolean }> {
  const plugins: string[] = []
  let isUnsorted = false
  for (const entry of await io.list(inboxPaths(dir).mailDir).catch(() => [])) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.jsonl')) continue
    const plugin = entry.name.slice(0, -'.jsonl'.length)
    if (!mailIds((await io.read(inboxPaths(dir).mail(plugin))) ?? '').includes(id)) continue
    if (plugin === UNSORTED) isUnsorted = true
    else plugins.push(plugin)
  }
  return { plugins, isUnsorted: isUnsorted && plugins.length === 0 }
}

export type Taken =
  | { status: 'saved' | 'had'; entry: Entry; sorted?: Sorted }
  | { status: 'retry'; reason: string }

/**
 * One message from the owner: saved as an item (with its file), 🤝, then sorted. `retry`: its file could not be
 * downloaded yet and the give-up time has not passed; nothing was written, so the caller reads it again later.
 */
export async function takeMessage(ctx: Context, up: RelayUpdate): Promise<Taken> {
  const { io, reader, inbox, state } = ctx
  const now = await io.now()
  const at = up.date ?? now
  const folder = `${inboxPaths(ctx.dir).items(reader.bot)}/${localTime(at).day}/${folderOf(up.key)}`
  const known = state.entries.find(one => one.id === up.key)
  if (await io.exists(`${folder}/${ITEM_FILE}`)) {
    delete state.failing[up.key]
    if (known !== undefined) return { status: 'had', entry: known }
    // Saved before, but this reader's file does not know it: learn where it went from the mailboxes.
    const went = await mailedTo(io, ctx.dir, up.key)
    const entry: Entry = { id: up.key, path: folder, messageId: up.messageId, chat: up.chat, kind: kindOf(up), at, plugins: went.plugins, ...(went.isUnsorted ? { isUnsorted: true } : {}) }
    state.entries.push(entry)
    if (went.plugins.length > 0 || went.isUnsorted) return { status: 'had', entry }
    return { status: 'had', entry, sorted: await sortNew(ctx, entry, up) }
  }
  let file: string | null = null
  let fileError: string | null = null
  if (up.media !== undefined) {
    const name = fileNameOf(up.media)
    const got: Fetched = (await io.exists(`${folder}/${name}`)) ? { ok: true } : await download(io, reader, up.media, folder, name)
    if (got.ok) file = name
    else if (got.isFinal) fileError = got.reason
    else {
      const first = state.failing[up.key] ?? now
      state.failing[up.key] = first
      io.debug(`relay: ${reader.bot} ${up.key}: the file was not downloaded: ${got.reason}`)
      if (now - first < inbox.giveUpMs) return { status: 'retry', reason: got.reason }
      fileError = `${got.reason} (gave up after ${Math.round((now - first) / 3_600_000)} h)`
    }
  }
  delete state.failing[up.key]
  const about = aboutOf(up, at, state.entries, inbox.aboutMs)
  const item = itemOf({ up, bot: reader.bot, app: reader.adapter.id, at, file, fileError, about })
  const isNew = await writeOnce(io, `${folder}/${ITEM_FILE}`, `${JSON.stringify(item, null, 2)}\n`)
  const entry: Entry = { id: up.key, path: folder, messageId: up.messageId, chat: up.chat, kind: item.kind, at, plugins: [] }
  state.entries = trimEntries([...state.entries.filter(one => one.id !== up.key), entry], ITEMS_KEEP)
  if (!isNew) return { status: 'had', entry }
  if (inbox.savedReaction !== '') await react(io, reader, entry, inbox.savedReaction)
  return { status: 'saved', entry, sorted: await sortNew(ctx, entry, up) }
}

async function react(io: Io, reader: Reader, entry: Entry, emoji: string): Promise<boolean> {
  if (reader.adapter.react === undefined) return true
  const done = await reader.adapter.react(io.net, reader.token, entry.chat, entry.messageId, emoji)
  if (!done.ok) io.debug(`relay: ${reader.bot} ${entry.id}: no reaction: ${done.reason ?? ''}`)
  return done.ok
}

/** Sorts a new item: into the mailboxes the rules name, or into _unsorted with a "Who is this for?" question. */
async function sortNew(ctx: Context, entry: Entry, up: RelayUpdate): Promise<Sorted> {
  const { io, reader, state } = ctx
  const replied = up.replyTo === undefined ? undefined : state.entries.find(one => one.messageId === up.replyTo && one.chat === up.chat && one.id !== entry.id)
  const source = up.replyTo === undefined || replied !== undefined ? undefined : ctx.sourceOf(up.replyTo)
  const sorted = sortItem(reader.route, up.text, replied?.plugins ?? (source === undefined ? [] : [source]), ctx.tagOf)
  if ('to' in sorted) {
    await deliver(ctx, entry, sorted.to)
    return sorted
  }
  entry.isUnsorted = true
  await appendMail(io, inboxPaths(ctx.dir).mail(UNSORTED), { id: entry.id, bot: reader.bot, path: entry.path, at: await io.now() })
  const buttons = sorted.ask.map(plugin => ({ label: plugin, data: askData(folderOf(entry.id), plugin) }))
  const asked = await reader.adapter.send(io.net, reader.token, entry.chat, 'Who is this for?', buttons, entry.messageId)
  if (!asked.ok) io.debug(`relay: ${reader.bot} ${entry.id}: the question was not sent: ${asked.reason ?? ''}`)
  return sorted
}

/** One line per plugin in its mailbox, and `x.relay.item` in an open session. */
async function deliver(ctx: Context, entry: Entry, plugins: readonly string[]): Promise<void> {
  const at = await ctx.io.now()
  for (const plugin of plugins) {
    await appendMail(ctx.io, inboxPaths(ctx.dir).mail(plugin), { id: entry.id, bot: ctx.reader.bot, path: entry.path, at })
    await ctx.io.publish({ plugin, bot: ctx.reader.bot, id: entry.id, path: entry.path })
  }
  entry.plugins = [...new Set([...entry.plugins, ...plugins])]
  delete entry.isUnsorted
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
  await deliver(ctx, entry, [asked.plugin])
  await dropMail(io, inboxPaths(ctx.dir).mail(UNSORTED), entry.id)
  await reader.adapter.clearButtons(io.net, reader.token, up.chat, up.messageId)
  return `Sent to ${asked.plugin}.`
}

/** Puts the done reaction on every item each plugin it went to has marked done. Resolves how many. */
export async function markDone(ctx: Context): Promise<number> {
  const waiting = ctx.state.entries.filter(one => one.plugins.length > 0 && one.isDone !== true)
  if (waiting.length === 0) return 0
  const dones = new Map<string, Set<string>>()
  const doneOf = async (plugin: string): Promise<Set<string>> => {
    const known = dones.get(plugin) ?? doneIds((await ctx.io.read(inboxPaths(ctx.dir).done(plugin))) ?? '')
    dones.set(plugin, known)
    return known
  }
  let count = 0
  for (const entry of waiting) {
    let isAll = true
    for (const plugin of entry.plugins) if (!(await doneOf(plugin)).has(entry.id)) isAll = false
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

/** The tag of each plugin: the one it asked for, else its name. */
export const tagsOf = (asks: readonly Ask[]) => (plugin: string): string => asks.find(one => one.plugin === plugin && one.tag !== '')?.tag ?? plugin

/** Bytes under a folder, every level down. */
export async function sizeOf(io: Io, path: string): Promise<number> {
  let total = 0
  for (const entry of await io.list(path).catch(() => [])) {
    if (entry.kind === 'dir') total += await sizeOf(io, `${path}/${entry.name}`)
    else total += entry.size
  }
  return total
}
