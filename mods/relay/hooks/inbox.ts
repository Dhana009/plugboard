// The inbox's rules, with no file or network of their own: what an owner's message to an inbox bot becomes (an item),
// which item it belongs with (`about`), which plugin it is for (the sorter), and when it is done.
// The rules of an item (its kind, links, file name, `about`, the write-once store) come from second-nature's shares
// collector, DJ's own plugin (second-nature/plugin/shares/collect.py: _kind, _file, _reason_of, save_message; items.py:
// item_dir, write_new), moved into relay so every plugin's bot shares them. The sorter and the done rule are
// docs/design/relay-inbox-v1.md's.
import type { RelayItem, RelayMedia, RelayUpdate } from '../types'
import type { InboxRoute } from './settings'

export type ItemKind = RelayItem['kind']

export const ITEM_FILE = 'item.json'
/** The mailbox of items no rule sorted yet (`mail/_unsorted.jsonl`); a plugin's name never starts with `_`. */
export const UNSORTED = '_unsorted'
/** The kinds whose `about` may be the last link sent before them (a voice note giving a link's reason). */
const SPOKEN: readonly ItemKind[] = ['voice', 'audio']

/** What the reader remembers of a recent item (`items-<bot>.json`), so `about`, replies and taps need no search. */
export type Entry = {
  /** `u:<update id>`: unique for this bot only. */
  id: string
  /** `<bot key>/<id>`: unique on the computer; mailboxes, the unsorted list and done marks name items by it. */
  key: string
  /** The item's folder. */
  path: string
  messageId: string
  chat: string
  kind: ItemKind
  /** When the owner sent it, ms. */
  at: number
  /** Every plugin it was sorted to; empty while it waits unsorted. */
  plugins: string[]
  /** Those of `plugins` whose mailbox line could not be written yet: tried again at every beat and collect. */
  missing?: string[]
  isUnsorted?: boolean
  /** Every plugin it went to has marked it done (and the done reaction was put on). */
  isDone?: boolean
}

/** A bot's reader's own file: its recent items. */
export type ItemsState = { entries: Entry[] }

/**
 * A message whose file failed to download (`pending-<bot>.json`, written by the lease holder alone): what is needed to
 * write its item later, when the first failure was, and when to try again. The offset has moved on past it.
 */
export type Pending = { update: RelayUpdate; first: number; retryAt: number; waitMs: number; reason: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseItemsState(value: unknown): ItemsState {
  const raw = isRecord(value) ? value : {}
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).filter(isRecord).filter(one => typeof one.id === 'string' && typeof one.key === 'string' && typeof one.path === 'string') as unknown as Entry[]
  return {
    entries: entries.map(one => ({
      ...one,
      plugins: Array.isArray(one.plugins) ? one.plugins.map(String) : [],
      ...(Array.isArray(one.missing) && one.missing.length > 0 ? { missing: one.missing.map(String) } : { missing: undefined }),
    })),
  }
}

export function parsePending(value: unknown): Pending[] {
  const raw = isRecord(value) && Array.isArray(value.items) ? value.items : []
  return (raw.filter(isRecord).filter(one => isRecord(one.update) && typeof one.update.key === 'string' && typeof one.first === 'number') as unknown as Pending[]).map(one => ({
    ...one,
    retryAt: typeof one.retryAt === 'number' ? one.retryAt : one.first,
    waitMs: typeof one.waitMs === 'number' ? one.waitMs : 0,
    reason: typeof one.reason === 'string' ? one.reason : '',
  }))
}

/** Keeps the newest `keep` entries, and every older one still waiting to be sorted or done. */
export const trimEntries = (entries: readonly Entry[], keep: number): Entry[] =>
  entries.filter((one, index) => index >= entries.length - keep || one.isUnsorted === true || (one.plugins.length > 0 && one.isDone !== true))

/** A message from the owner in the private chat (not a tap, not a reaction): what an inbox bot keeps. */
export const isOwnerMessage = (up: RelayUpdate, ownerId: string): boolean =>
  ownerId !== '' && up.from === ownerId && up.isPrivate && up.tap === undefined && up.reaction === undefined

/** The kind of a message: its file's kind first, then a link, text, or other (collect.py, _kind). */
export function kindOf(up: RelayUpdate): ItemKind {
  if (up.media !== undefined) return up.media.kind
  if ((up.links ?? []).length > 0) return 'link'
  return up.text !== '' ? 'text' : 'other'
}

/**
 * The extension of a sender's file name, kept only when the name is a plain name (no `/`, `\\`, `:` or control
 * character) and the extension is 1 to 10 ASCII letters or digits; else `bin`. The name itself is never a path.
 */
export function extensionOf(name: string): string {
  if (/[/\\:\u0000-\u001f]/.test(name)) return 'bin'
  const cut = name.lastIndexOf('.')
  const ext = cut < 0 ? '' : name.slice(cut + 1)
  return /^[A-Za-z0-9]{1,10}$/.test(ext) ? ext.toLowerCase() : 'bin'
}

/**
 * The name a message's file is saved under, always `<kind>.<ext>` (design, "Paths never hold the sender's text"):
 * voice.oga, photo.jpg, video.mp4, audio.<ext>, document.<ext>; and the name the sender gave, kept as text only.
 */
export function fileNameOf(media: RelayMedia): { name: string; original: string | null } {
  const original = media.fileName === undefined || media.fileName === '' ? null : media.fileName
  const fixed = { voice: 'voice.oga', photo: 'photo.jpg', video: 'video.mp4' } as const
  const name = media.kind === 'audio' || media.kind === 'document' ? `${media.kind}.${extensionOf(original ?? '')}` : fixed[media.kind]
  return { name, original }
}

/** The item's folder name: its update's id (`u:812345` → `812345`). */
export const folderOf = (key: string): string => key.replace(/^[a-z]+:/, '').replace(/[^\w-]/g, '_')

const pad = (value: number): string => String(value).padStart(2, '0')

/** A time as the computer's own clock reads it: ISO 8601 with its offset, and the day (as collect.py's astimezone). */
export function localTime(ms: number): { iso: string; day: string } {
  const offset = -new Date(ms).getTimezoneOffset()
  const local = new Date(ms + offset * 60_000).toISOString().slice(0, 19)
  const sign = offset >= 0 ? '+' : '-'
  return { iso: `${local}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`, day: local.slice(0, 10) }
}

/**
 * The item this message belongs with (collect.py, _reason_of): the item it replies to; else, for a voice note or
 * audio, the last link item from the same chat sent at most `aboutMs` before it. Null when none.
 */
export function aboutOf(up: RelayUpdate, at: number, entries: readonly Entry[], aboutMs: number): string | null {
  const replied = up.replyTo === undefined ? undefined : entries.find(one => one.messageId === up.replyTo && one.chat === up.chat)
  if (replied !== undefined) return replied.id
  if (!SPOKEN.includes(kindOf(up))) return null
  // A pending item is written late, so the entries are put in the order the owner sent them.
  const earlier = entries.filter(one => one.chat === up.chat && one.kind === 'link' && one.at <= at && one.id !== up.key).sort((a, b) => a.at - b.at)
  const last = earlier.at(-1)
  return last !== undefined && at - last.at <= aboutMs ? last.id : null
}

/** item.json, contract v1. `bot` is relay's key for the bot; `app` is the adapter's id, the key of the app's own ids (`telegram`). */
export function itemOf(input: { up: RelayUpdate; bot: string; botName: string; app: string; at: number; file: string | null; fileName: string | null; fileError: string | null; about: string | null; notice?: string | null }): RelayItem {
  const { up } = input
  return {
    v: 1,
    key: `${input.bot}/${up.key}`,
    id: up.key,
    bot: input.bot,
    bot_name: input.botName,
    date: localTime(input.at).iso,
    kind: kindOf(up),
    text: up.text,
    links: up.links ?? [],
    file: input.file,
    file_name: input.fileName,
    file_error: input.fileError,
    about: input.about,
    reply_to: up.replyTo ?? null,
    notice: input.notice ?? null,
    [input.app]: { message_id: up.messageId, chat_id: up.chat },
  }
}

/** The plugin tags a text starts with, lower case, without `#` or `/` (`#sn /research look` → sn, research). */
export function leadingTags(text: string): string[] {
  const tags: string[] = []
  let rest = text.trimStart()
  for (let match = /^[#/]([\w.-]+)(?:\s+|$)/.exec(rest); match !== null; match = /^[#/]([\w.-]+)(?:\s+|$)/.exec(rest)) {
    tags.push((match[1] ?? '').toLowerCase())
    rest = rest.slice(match[0].length)
  }
  return tags
}

/** Where an item goes, and by which rule; or the plugins to ask about. */
export type Sorted = { to: string[]; by: 'only' | 'reply' | 'tag' | 'default' } | { ask: string[] }

/** The tags of the plugins linked to one bot: each plugin's name, and the tag it asked for unless another plugin on the bot shares it. */
export type RouteTags = { tagsOf: (plugin: string) => string[]; clashes: { tag: string; plugins: string[] }[] }

const bare = (tag: string): string => tag.trim().replace(/^#/, '').toLowerCase()

/**
 * Tags count on a bot only for the plugins linked to it. A plugin's name is always its tag; the tag it asked for
 * (`asks/<plugin>.json`) is an extra one. An asked tag two of the bot's plugins share, or one that is another of its
 * plugins' name, counts for neither; their names still work (design, "The sorter", rule 2).
 */
export function routeTags(route: InboxRoute, asked: Readonly<Record<string, string>>): RouteTags {
  const names = new Set(route.plugins.map(bare))
  const owners = new Map<string, string[]>()
  for (const plugin of route.plugins) {
    const tag = bare(asked[plugin] ?? '')
    if (tag === '' || tag === bare(plugin)) continue
    owners.set(tag, [...(owners.get(tag) ?? []), plugin])
  }
  const clashes = [...owners.entries()].filter(([tag, plugins]) => plugins.length > 1 || names.has(tag)).map(([tag, plugins]) => ({ tag, plugins }))
  const clashed = new Set(clashes.map(one => one.tag))
  return {
    tagsOf: plugin => {
      const extra = bare(asked[plugin] ?? '')
      return [bare(plugin), ...(extra === '' || clashed.has(extra) ? [] : [extra])]
    },
    clashes,
  }
}

/**
 * The sorter (design, "The sorter"). A bot with one plugin needs none. Else the first rule that matches decides:
 * 1 reply (where the replied item went, or the plugin whose notice it answers, if linked here), 2 the tags of the
 * bot's plugins the text starts with (any other tag is plain text), 3 the bot's `*` default, 4 ask the owner.
 */
export function sortItem(route: InboxRoute, text: string, replyPlugins: readonly string[], tagsOf: (plugin: string) => readonly string[]): Sorted {
  if (route.plugins.length === 1) return { to: [...route.plugins], by: 'only' }
  const replied = route.plugins.filter(plugin => replyPlugins.includes(plugin))
  if (replied.length > 0) return { to: replied, by: 'reply' }
  const tags = leadingTags(text)
  const tagged = route.plugins.filter(plugin => tagsOf(plugin).some(tag => tags.includes(tag)))
  if (tagged.length > 0) return { to: tagged, by: 'tag' }
  if (route.fallback !== undefined && route.plugins.includes(route.fallback)) return { to: [route.fallback], by: 'default' }
  return { ask: [...route.plugins] }
}

/** A "Who is this for?" button's data: the item's folder and the plugin (Telegram carries at most 64 bytes). */
export const askData = (folder: string, plugin: string): string => `s:${folder}:${plugin}`.slice(0, 64)
export const parseAskData = (data: string): { folder: string; plugin: string } | null => {
  const match = /^s:([\w-]+):([A-Za-z0-9][\w.-]*)$/.exec(data)
  return match === null ? null : { folder: match[1] ?? '', plugin: match[2] ?? '' }
}

/** The items a plugin marked done, by key: each line of `done/<plugin>.jsonl` is `{"key": ...}` (a bare key or a JSON string is read too). */
export function doneKeys(text: string): Set<string> {
  const keys = new Set<string>()
  for (const line of text.split('\n')) {
    const raw = line.trim()
    if (raw === '') continue
    try {
      const value = JSON.parse(raw) as unknown
      if (typeof value === 'string') keys.add(value)
      else if (isRecord(value) && typeof value.key === 'string') keys.add(value.key)
    } catch {
      keys.add(raw)
    }
  }
  return keys
}

/** The keys in a mailbox's lines (`{"key", "path", "at"}` each). */
export const mailKeys = (text: string): string[] =>
  text.split('\n').flatMap(line => {
    try {
      const value = JSON.parse(line) as unknown
      return isRecord(value) && typeof value.key === 'string' ? [value.key] : []
    } catch {
      return []
    }
  })

/** The lines of a mailbox, as written. */
export const mailLines = (text: string): { key: string; path: string; at: number }[] =>
  text.split('\n').flatMap(line => {
    try {
      const value = JSON.parse(line) as unknown
      return isRecord(value) && typeof value.key === 'string' && typeof value.path === 'string' ? [{ key: value.key, path: value.path, at: Number(value.at) }] : []
    } catch {
      return []
    }
  })

// ── Bytes ────────────────────────────────────────────────────────────────────────────────────────────
// A download comes in pieces, each its own base64; the file is their bytes joined. No engine-specific API needed.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const VALUE = new Map([...ALPHABET].map((char, index) => [char, index]))

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0
  let held = 0
  let at = 0
  for (const char of clean) {
    held = (held << 6) | (VALUE.get(char) ?? 0)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[at] = (held >> bits) & 0xff
      at += 1
    }
  }
  return out.subarray(0, at)
}

export function toBase64(bytes: Uint8Array): string {
  let out = ''
  for (let at = 0; at < bytes.length; at += 3) {
    const [a = 0, b = 0, c = 0] = [bytes[at], bytes[at + 1], bytes[at + 2]]
    const chunk = (a << 16) | (b << 8) | c
    out += ALPHABET[(chunk >> 18) & 63]! + ALPHABET[(chunk >> 12) & 63]!
    out += at + 1 < bytes.length ? ALPHABET[(chunk >> 6) & 63]! : '='
    out += at + 2 < bytes.length ? ALPHABET[chunk & 63]! : '='
  }
  return out
}

/** Joins base64 pieces into one base64 text, and says how many bytes it holds. */
export function joinBase64(pieces: readonly string[]): { base64: string; length: number } {
  const parts = pieces.map(fromBase64)
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return { base64: toBase64(all), length: all.length }
}
