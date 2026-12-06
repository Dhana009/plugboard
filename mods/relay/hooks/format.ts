import type { RelayKind } from '../types'
import { TEXT_KEEP } from './constants'
import { redactText } from './shared/secrets'
import type { SecretCategory } from './shared/secrets'

/** What leaves the machine for the owner: secrets, card numbers and IBANs are masked (as Plagemes' telegram-bridge does). */
const OWNER_KINDS: ReadonlySet<SecretCategory> = new Set(['secrets', 'cards', 'ibans'])
/** `NAME=value` where NAME holds KEY, TOKEN, SECRET or PASSWORD: masked whatever the value looks like (R17). */
const NAMED_SECRET = /\b([A-Za-z_][A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Za-z0-9_]*)(\s*=\s*)("[^"\n]*"|'[^'\n]*'|[^\s"';&|\uE000\uE001]+)/gi
export const MASK = '[masked]'

/**
 * Makes a text safe to send (R17): every token relay knows becomes `[token]`, named secrets and API keys are masked.
 * Nothing else changes; a permission whose text this would change is not asked on the phone (R8).
 */
export function mask(text: string, tokens: readonly string[] = []): string {
  let out = text
  for (const token of tokens) if (token.length >= 8) out = out.split(token).join('[token]')
  out = out.replace(NAMED_SECRET, (_all, name: string, eq: string) => `${name}${eq}${MASK}`)
  return redactText(out, { enabled: OWNER_KINDS }).text
}

/** One line, at most `max` characters: for logs and status lines. */
export const oneLine = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, Math.max(1, max - 1))}…` : flat
}

/**
 * Shortens a long text, saying it was cut: at the last line break or space before the limit, never inside a word
 * (a word longer than the last 200 characters is cut where it stands).
 */
export function cap(text: string, max = TEXT_KEEP): string {
  if (text.length <= max) return text
  const room = text.slice(0, max - 14)
  const gap = Math.max(room.lastIndexOf('\n'), room.lastIndexOf(' '))
  return `${closeCut(gap >= room.length - 200 && gap > 0 ? room.slice(0, gap) : room)} …(truncated)`
}

// ── Bold (relay-phone-v1.1, 14) ──────────────────────────────────────────────────────────────────────
// plain() turns a balanced `**word**` into these two marks (Unicode private-use characters, which no text of
// Claude's or a plugin's carries: plain() drops any it finds first). They pass masking and cutting untouched; the
// adapter turns them into the app's own bold (Telegram: an entity) or drops them. A permission's detail never goes
// through plain(), so its stars stay as written (R8).

/** Where a bold span starts and ends, in a text plain() made. */
export const BOLD_OPEN = '\uE000'
export const BOLD_CLOSE = '\uE001'
const MARKS = /[\uE000\uE001]/g

/** The text with the bold marks dropped: for the log, a status line, any app that has no bold. */
export const unmark = (text: string): string => text.replace(MARKS, '')

/**
 * The text without its marks, and each bold span as an offset and a length in UTF-16 code units (JavaScript's own
 * string units, which Telegram's entities count too, so an emoji or a non-Latin letter shifts nothing). An opening
 * mark with no closing one, a closing one with no opening, and an empty span are dropped.
 */
export function boldOf(text: string): { text: string; spans: { offset: number; length: number }[] } {
  const spans: { offset: number; length: number }[] = []
  let out = ''
  let start = -1
  for (const char of text) {
    if (char === BOLD_OPEN) {
      if (start < 0) start = out.length
    } else if (char === BOLD_CLOSE) {
      if (start >= 0 && out.length > start) spans.push({ offset: start, length: out.length - start })
      start = -1
    } else out += char
  }
  return { text: out, spans }
}

/**
 * The start of a text that was cut, never ending inside a bold span: a span left open is cut off whole (the text
 * ends before it); when that leaves nothing, the text keeps its words and loses its bold.
 */
export function closeCut(head: string): string {
  const open = head.lastIndexOf(BOLD_OPEN)
  if (open <= head.lastIndexOf(BOLD_CLOSE)) return head.trimEnd()
  const before = head.slice(0, open).trimEnd()
  return unmark(before) === '' ? unmark(head).trimEnd() : before
}

/**
 * Markdown as plain text for a phone (docs/design/relay-phone-v1.md, a): Telegram shows a message with no parse mode
 * as written, so every mark would show. Emphasis, code spans, fences, headings, quotes and rules lose their marks;
 * `[text](url)` becomes `text url`; a list item's dash becomes "•"; a table row becomes its cells joined by " · ".
 * Line breaks stay; `snake_case` and a lone `*` stay as written.
 */
export function plain(text: string): string {
  const out: string[] = []
  let isFence = false
  for (const raw of unmark(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      isFence = !isFence
      continue
    }
    if (isFence) {
      out.push(raw)
      continue
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(raw)) continue
    if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(raw) && raw.includes('-') && raw.includes('|')) continue
    let line = raw
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/\s+#+\s*$/, '')
      .replace(/^(\s*)(?:>\s?)+/, '$1')
      .replace(/^(\s*)[-*+]\s+(?:\[[ xX]\]\s+)?/, '$1• ')
    if (/^\s*\|.*\|\s*$/.test(line)) line = line.trim().slice(1, -1).split('|').map(cell => cell.trim()).join(' · ')
    out.push(inline(line))
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** The marks inside one line: code spans first (their text is kept as written), then links, then emphasis. */
function inline(line: string): string {
  const spans: string[] = []
  const held = line.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_all, _ticks: string, code: string) => {
    spans.push(code.trim() === '' ? code : code.trim())
    return `\u0000${spans.length - 1}\u0000`
  })
  const linked = held
    .replace(/!?\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (_all, words: string, url: string) => (words.trim() === '' || words.trim() === url ? url : `${words.trim()} ${url}`))
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
  const bare = linked
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, `${BOLD_OPEN}$1${BOLD_CLOSE}`)
    .replace(/__(?=\S)([\s\S]*?\S)__/g, '$1')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, '$1$2')
    .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1$2')
    // An unbalanced or empty `**` is only stripped (relay-phone-v1.1, 14).
    .replace(/\*\*/g, '')
  return bare.replace(/\u0000(\d+)\u0000/g, (_all, index: string) => spans[Number(index)] ?? '')
}

/** Who sent a message: the project, the session and the chat's title when it has one (R2). */
export type Where = { project: string; session: string; title?: string }
/** The first line of every message: which chat it is, `[project · chat title]`, so several chats are told apart at a glance. */
export const label = (where: Where): string => `[${where.project}${where.title === undefined || where.title === '' ? '' : ` · ${oneLine(where.title, 60)}`}]`

/**
 * The chat's title from its transcript's text: the newest title the person gave it (`custom-title`), else the newest
 * one Claude Code gave it (`ai-title`); undefined when it has none yet.
 */
export function pickTitle(transcript: string): string | undefined {
  const last = (re: RegExp): string | undefined => {
    let found: string | undefined
    for (const match of transcript.matchAll(re)) found = match[1]
    if (found === undefined) return undefined
    try {
      return (JSON.parse(`"${found}"`) as string).trim() || undefined
    } catch {
      return undefined
    }
  }
  return last(/"customTitle":"((?:[^"\\]|\\.)*)"/g) ?? last(/"aiTitle":"((?:[^"\\]|\\.)*)"/g)
}

const GLYPH: Record<RelayKind, string> = { permission: '🔐', blocked: '⛔', question: '❓', done: '✅', result: '✅', notice: '🔔' }

/** A link a phone can open: http or https only. A file path on the computer opens nothing there (relay-phone-v1, 6). */
export const isWebLink = (url: string): boolean => /^https?:\/\/\S+$/i.test(url.trim())

/** A plugin notice's first line (relay-phone-v1, 5): kept on the first message of a burst only (v1.1, 15). */
export const senderLine = (source: string): string => `from ${source}`

/**
 * A plugin's notice, as the hub handed it: `from <plugin>` (unless `withSender` is false), then the glyph and title,
 * the body, and the link when a phone can open it (relay-phone-v1, 5 and 6). The project and chat title are for
 * Claude's own moments only.
 */
export function noticeText(kind: RelayKind, notice: { level: string; title: string; body?: string; url?: string; source: string; topic?: string }, withSender = true): string {
  const isFailure = (kind === 'result' || kind === 'done') && (notice.level === 'error' || notice.level === 'critical' || (notice.topic ?? '').endsWith('.failed'))
  const glyph = isFailure ? '❌' : notice.level === 'critical' ? '🚨' : GLYPH[kind]
  const lines = [...(withSender ? [senderLine(notice.source)] : []), `${glyph} ${plain(notice.title)}`]
  const body = plain(notice.body ?? '')
  if (body !== '') lines.push(cap(body))
  if (notice.url !== undefined && isWebLink(notice.url)) lines.push(notice.url.trim())
  return lines.join('\n')
}

/**
 * The exact thing a tool asks to do, in full: its command, file, address, pattern and what it would write; else its
 * input as written (R8). Never cut: the caller does not ask on the phone when this is too long to show whole.
 */
export function detailOf(input: unknown): string {
  if (typeof input !== 'object' || input === null) return ''
  const record = input as Record<string, unknown>
  const part = (value: unknown, label?: string): string[] => (typeof value === 'string' && value !== '' ? [label === undefined ? value : `${label}:\n${value}`] : [])
  const found = [
    ...part(record.command), ...part(record.file_path), ...part(record.url), ...part(record.pattern), ...part(record.path),
    ...part(record.old_string, 'Replace'), ...part(record.new_string, 'With'), ...part(record.content, 'Content'),
  ]
  const KNOWN = ['command', 'file_path', 'url', 'pattern', 'path', 'old_string', 'new_string', 'content']
  // Every other field is shown too, as written: nothing the tool would do is left out of what the owner reads.
  const rest = Object.fromEntries(Object.entries(record).filter(([key, value]) => !(KNOWN.includes(key) && typeof value === 'string')))
  const json = JSON.stringify(rest)
  if (json !== '{}') found.push(found.length > 0 ? `Also:\n${json}` : json)
  return found.join('\n')
}

/** A permission Claude Code asks for, with the buttons' meaning in words. */
export const permissionText = (tool: string, detail: string, where: Where): string =>
  [label(where), `${GLYPH.permission} Claude asks to use ${tool}`, ...(detail === '' ? [] : [detail])].join('\n')

/** Claude Code's own moments: a permission or input waited on, blocked, a long turn done, a turn failed (R21), as plain text (relay-phone-v1, a). */
export function claudeText(moment: 'permission' | 'blocked' | 'question' | 'done' | 'failed', text: string, where: Where): string {
  const head = {
    permission: `${GLYPH.permission} Claude needs your OK at the keyboard`,
    blocked: `${GLYPH.blocked} Claude is blocked`,
    question: `${GLYPH.question} Claude is waiting for you`,
    done: `${GLYPH.done} Claude finished`,
    failed: '❌ Claude stopped on an error',
  }[moment]
  const body = plain(text)
  return [label(where), head, ...(body === '' ? [] : [cap(body)])].join('\n')
}

/** What the chat says back to the owner. */
export const SAY = {
  replyToSomething: 'Reply to one of my messages, so I know which session it is for.',
  ended: 'Not delivered: the session that sent that message has ended.',
  alreadyAnswered: 'Already answered.',
  allowed: '✅ Allowed.',
  denied: '⛔ Denied.',
  atKeyboard: 'Answered at the keyboard.',
  timedOut: 'No answer in time: Claude is asking at the keyboard instead.',
  delivered: 'Delivered.',
  saved: (value: string): string => `Saved ${value === 'like' ? '👍' : value === 'dislike' ? '👎' : value}`,
  noteSaved: '✅ Note saved.',
  notePrompt: (about: string): string => `📝 Your note on: ${about.split('\n')[0]?.slice(0, 80) ?? 'this message'}`,
  notePlaceholder: 'Your note',
  test: (where: Where): string => `${label(where)}\n👋 Test from relay: this chat will get the kinds you switched on.`,
} as const
