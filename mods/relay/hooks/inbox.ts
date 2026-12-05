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
  id: string
  /** The item's folder. */
  path: string
  messageId: string
  chat: string
  kind: ItemKind
  /** When the owner sent it, ms. */
  at: number
  /** The plugins it was sorted to; empty while it waits unsorted. */
  plugins: string[]
  isUnsorted?: boolean
  /** Every plugin it went to has marked it done (and the done reaction was put on). */
  isDone?: boolean
}

/** A bot's reader's own file: its recent items, and the first failure of each download that keeps failing. */
export type ItemsState = { entries: Entry[]; failing: Record<string, number> }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseItemsState(value: unknown): ItemsState {
  const raw = isRecord(value) ? value : {}
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).filter(isRecord).filter(one => typeof one.id === 'string' && typeof one.path === 'string') as unknown as Entry[]
  const failing = isRecord(raw.failing) ? (Object.fromEntries(Object.entries(raw.failing).filter(([, at]) => typeof at === 'number')) as Record<string, number>) : {}
  return { entries: entries.map(one => ({ ...one, plugins: Array.isArray(one.plugins) ? one.plugins.map(String) : [] })), failing }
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

/** Keeps a sender's file name harmless as a name in the item's folder. */
const safeName = (name: string): string => name.replace(/[/\\\u0000-\u001f]/g, '_').slice(0, 120)

/** The fixed name a message's file is saved under (collect.py, _file): voice.oga, audio.<ext>, photo.jpg, video.mp4, document-<name>. */
export function fileNameOf(media: RelayMedia): string {
  const original = media.fileName ?? ''
  if (media.kind === 'voice') return 'voice.oga'
  if (media.kind === 'photo') return 'photo.jpg'
  if (media.kind === 'video') return 'video.mp4'
  if (media.kind === 'audio') return safeName(`audio.${original.includes('.') ? original.slice(original.lastIndexOf('.') + 1) : 'bin'}`)
  return safeName(`document-${original === '' ? 'file.bin' : original}`)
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
  const earlier = entries.filter(one => one.chat === up.chat && one.kind === 'link' && one.at <= at && one.id !== up.key)
  const last = earlier.at(-1)
  return last !== undefined && at - last.at <= aboutMs ? last.id : null
}

/** item.json, contract v1. `app` is the adapter's id: the key of the app's own ids (`telegram`). */
export function itemOf(input: { up: RelayUpdate; bot: string; app: string; at: number; file: string | null; fileError: string | null; about: string | null }): RelayItem {
  const { up } = input
  return {
    v: 1,
    id: up.key,
    bot: input.bot,
    date: localTime(input.at).iso,
    kind: kindOf(up),
    text: up.text,
    links: up.links ?? [],
    file: input.file,
    file_error: input.fileError,
    about: input.about,
    reply_to: up.replyTo ?? null,
    [input.app]: { message_id: up.messageId, chat_id: up.chat },
  }
}

/** The plugin tags a text starts with, lower case, without `#` (`#sn #research look` → sn, research). */
export function leadingTags(text: string): string[] {
  const tags: string[] = []
  let rest = text.trimStart()
  for (let match = /^#([\w.-]+)(?:\s+|$)/.exec(rest); match !== null; match = /^#([\w.-]+)(?:\s+|$)/.exec(rest)) {
    tags.push((match[1] ?? '').toLowerCase())
    rest = rest.slice(match[0].length)
  }
  return tags
}

/** Where an item goes, and by which rule; or the plugins to ask about. */
export type Sorted = { to: string[]; by: 'only' | 'reply' | 'tag' | 'default' } | { ask: string[] }

/**
 * The sorter (design, "The sorter"). A bot with one plugin needs none. Else the first rule that matches decides:
 * 1 reply (where the replied item went, or the plugin whose notice it answers, if linked here), 2 the tags the text
 * starts with, 3 the bot's `*` default, 4 ask the owner.
 */
export function sortItem(route: InboxRoute, text: string, replyPlugins: readonly string[], tagOf: (plugin: string) => string): Sorted {
  if (route.plugins.length === 1) return { to: [...route.plugins], by: 'only' }
  const replied = route.plugins.filter(plugin => replyPlugins.includes(plugin))
  if (replied.length > 0) return { to: replied, by: 'reply' }
  const tags = leadingTags(text)
  const tagged = route.plugins.filter(plugin => tags.includes(tagOf(plugin).replace(/^#/, '').toLowerCase()))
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

/** The ids a plugin marked done: each line of `done/<plugin>.jsonl` is `"u:1"`, `{"id":"u:1"}` or a bare `u:1`. */
export function doneIds(text: string): Set<string> {
  const ids = new Set<string>()
  for (const line of text.split('\n')) {
    const raw = line.trim()
    if (raw === '') continue
    try {
      const value = JSON.parse(raw) as unknown
      if (typeof value === 'string') ids.add(value)
      else if (isRecord(value) && typeof value.id === 'string') ids.add(value.id)
    } catch {
      ids.add(raw)
    }
  }
  return ids
}

/** The ids in a mailbox's lines (`{"id", ...}` each). */
export const mailIds = (text: string): string[] =>
  text.split('\n').flatMap(line => {
    try {
      const value = JSON.parse(line) as unknown
      return isRecord(value) && typeof value.id === 'string' ? [value.id] : []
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
