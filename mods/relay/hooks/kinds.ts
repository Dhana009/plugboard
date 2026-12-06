import type { RelayKind } from '../types'
import type { Settings } from './settings'

/** What kindOf reads of a hub notice: the hub's own fields, nothing new (design, "The contract"). */
export type KindInput = { kind?: string; topic?: string }

/** Topics that mean Claude or a plugin is stuck on something it cannot do itself. */
const BLOCKED_TOPICS: readonly string[] = ['risk.blocked', 'error.repeated']
/** Topic endings of the hub's standard "it finished" and "it failed" events: a plugin's result. */
const RESULT_ENDINGS: readonly string[] = ['.result', '.finished', '.failed']

/**
 * The kind of a notice a plugin sent through `hubNotify` (the README's kinds table, one row per branch):
 * `kind: 'question'` is a question; `topic` `risk.blocked` or `error.repeated` is blocked; a `topic` ending in
 * `.result`, `.finished` or `.failed` is a result (it was done until relay-phone-v1; `result` follows `done` until set);
 * anything else is a notice. `kind: 'question'` wins over a topic.
 * A permission never comes from a plugin: only Claude Code's own dialog can be answered.
 */
export function kindOf(notice: KindInput): RelayKind {
  if (notice.kind === 'question') return 'question'
  const topic = notice.topic ?? ''
  if (BLOCKED_TOPICS.includes(topic)) return 'blocked'
  if (RESULT_ENDINGS.some(ending => topic.endsWith(ending))) return 'result'
  return 'notice'
}

/** What the session waits on, as session.state says it: undefined while busy or idle. */
export type Waiting = string | undefined

/**
 * One message per wait (R21): a new wait (a permission prompt, input, a dialog) is told once; the same wait raised
 * again, or the session going busy or idle, tells nothing. A permission prompt is a "permission", any other wait a
 * "question". Notice only: relay offers no buttons (an org plugin refuses a personal mod's allow).
 */
export function waitNotice(state: { status: string; waitingFor?: string }, last: Waiting): { now: Waiting; tell?: { kind: 'permission' | 'question'; detail: string } } {
  const now = state.status === 'waiting' ? state.waitingFor ?? 'input needed' : undefined
  if (now === undefined || now === last) return { now }
  if (now === 'permission prompt') return { now, tell: { kind: 'permission', detail: '' } }
  return { now, tell: { kind: 'question', detail: now === 'input needed' ? '' : `Open: ${now}` } }
}

/** Whether a message goes out, and if not, why (shown by /relay status). */
export type Decision = { send: true } | { send: false; reason: string }

/**
 * Every rule about what goes out, for plugins' notices and Claude Code's own events alike: the main switch (R15),
 * then the kind's switch (R14), then "away" against the hub's presence (R16). `presence` is undefined when the
 * hub did not answer: an away-only kind is then held, never guessed.
 */
export function decide(kind: RelayKind, settings: Pick<Settings, 'enabled' | 'kinds'>, presence: string | undefined): Decision {
  if (!settings.enabled) return { send: false, reason: 'relay is off (enabled = false)' }
  const rule = settings.kinds[kind]
  if (rule === 'off') return { send: false, reason: `${kind} is off` }
  if (rule === 'away' && presence !== 'away') {
    return { send: false, reason: presence === undefined ? `${kind} is away-only and the hub did not say where you are` : `${kind} is away-only and you are ${presence}` }
  }
  return { send: true }
}
