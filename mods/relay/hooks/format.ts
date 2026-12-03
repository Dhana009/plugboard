import type { RelayKind } from '../types'
import { TEXT_KEEP } from './constants'
import { redactText } from './shared/secrets'
import type { SecretCategory } from './shared/secrets'

/** What leaves the machine for the owner: secrets, card numbers and IBANs are masked (as Plagemes' telegram-bridge does). */
const OWNER_KINDS: ReadonlySet<SecretCategory> = new Set(['secrets', 'cards', 'ibans'])
/** `NAME=value` where NAME holds KEY, TOKEN, SECRET or PASSWORD: masked whatever the value looks like (R17). */
const NAMED_SECRET = /\b([A-Za-z_][A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Za-z0-9_]*)(\s*=\s*)("[^"\n]*"|'[^'\n]*'|[^\s"';&|]+)/gi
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

/** Shortens a long text, saying it was cut. */
export const cap = (text: string, max = TEXT_KEEP): string => (text.length <= max ? text : `${text.slice(0, max - 14).trimEnd()} …(truncated)`)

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

const GLYPH: Record<RelayKind, string> = { permission: '🔐', blocked: '⛔', question: '❓', done: '✅', notice: '🔔' }

/** A plugin's notice, as the hub handed it (title, body, link, which plugin). */
export function noticeText(kind: RelayKind, notice: { level: string; title: string; body?: string; url?: string; source: string; topic?: string }, where: Where): string {
  const isFailure = kind === 'done' && (notice.level === 'error' || notice.level === 'critical' || (notice.topic ?? '').endsWith('.failed'))
  const glyph = isFailure ? '❌' : notice.level === 'critical' ? '🚨' : GLYPH[kind]
  const lines = [`${label(where)} · from ${notice.source}`, `${glyph} ${notice.title}`]
  if (notice.body !== undefined && notice.body.trim() !== '') lines.push(cap(notice.body.trim()))
  if (notice.url !== undefined && notice.url !== '') lines.push(notice.url)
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

/** Claude Code's own moments: a permission or input waited on, blocked, a long turn done, a turn failed (R21). */
export function claudeText(moment: 'permission' | 'blocked' | 'question' | 'done' | 'failed', text: string, where: Where): string {
  const head = {
    permission: `${GLYPH.permission} Claude needs your OK at the keyboard`,
    blocked: `${GLYPH.blocked} Claude is blocked`,
    question: `${GLYPH.question} Claude is waiting for you`,
    done: `${GLYPH.done} Claude finished`,
    failed: '❌ Claude stopped on an error',
  }[moment]
  return [label(where), head, ...(text.trim() === '' ? [] : [cap(text.trim())])].join('\n')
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
