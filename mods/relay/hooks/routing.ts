// Which session an update belongs to. The idea (reply routing by the sent message's id, the session's heartbeat)
// is Plagemes', claude-mods telegram-bridge (MIT), hooks/routing.ts; relay routes only replies and taps, and
// never guesses a session for a message that replies to nothing.
import type { RelayUpdate } from '../types'
import { LIVE_MS } from './constants'
import { SAY } from './format'

/** What the leader reads of each session's file (`sessions/<id>.json`, written by that session alone). */
export type SessionInfo = {
  id: string
  project: string
  lastSeen: number
  ended: boolean
  /** `sentKey` of every message it sent: the bot, the chat and the message id. */
  sentIds: string[]
  /** The permission requests it waits on now. */
  waiting: string[]
}

/** How a sent message is remembered: two bots can both have message 501 in the owner's chat. */
export const sentKey = (bot: string, chat: string, messageId: string): string => `${bot}/${chat}:${messageId}`

/** A tap's data: the request id and the answer. The core makes it; the app only carries it. */
export const tapData = (requestId: string, verdict: 'allow' | 'deny'): string => `r:${requestId}:${verdict}`

export const parseTap = (data: string): { requestId: string; verdict: 'allow' | 'deny' } | null => {
  const match = /^r:([\w-]{1,48}):(allow|deny)$/.exec(data)
  return match === null ? null : { requestId: match[1] ?? '', verdict: match[2] === 'allow' ? 'allow' : 'deny' }
}

export const isLive = (session: SessionInfo, now: number): boolean => !session.ended && now - session.lastSeen <= LIVE_MS

/** Where an update goes: a session's inbox, an answer in the chat (or to the tap), or nowhere. */
export type Route =
  | { to: string; kind: 'reply'; text: string }
  | { to: string; kind: 'tap'; requestId: string; verdict: 'allow' | 'deny' }
  | { to: null; say: string; tapId?: string }
  | { to: null; drop: 'not the owner' | 'not the private chat' | 'empty' }

/**
 * Routes one update (R6–R10, R22): anyone but the owner id from the settings is dropped unread (with no owner set,
 * everyone is); a tap goes to the one session waiting on its request id, else "already answered"; a reply goes to
 * the session that sent the message it replies to, else "not delivered" when that session ended; a message that
 * replies to nothing is told to reply to one.
 */
export function route(update: RelayUpdate, sessions: readonly SessionInfo[], ownerId: string, now: number, bot: string): Route {
  if (ownerId === '' || update.from !== ownerId) return { to: null, drop: 'not the owner' }
  if (!update.isPrivate) return { to: null, drop: 'not the private chat' }
  if (update.tap !== undefined) {
    const tap = parseTap(update.tap.data)
    const asker = tap === null ? undefined : sessions.find(one => one.waiting.includes(tap.requestId) && isLive(one, now))
    if (tap === null || asker === undefined) return { to: null, say: SAY.alreadyAnswered, tapId: update.tap.tapId }
    return { to: asker.id, kind: 'tap', requestId: tap.requestId, verdict: tap.verdict }
  }
  if (update.text.trim() === '') return { to: null, drop: 'empty' }
  if (update.replyTo === undefined) return { to: null, say: SAY.replyToSomething }
  const sent = sentKey(bot, update.chat, update.replyTo)
  const sender = sessions.find(one => one.sentIds.includes(sent))
  if (sender === undefined) return { to: null, say: SAY.replyToSomething }
  if (!isLive(sender, now)) return { to: null, say: SAY.ended }
  return { to: sender.id, kind: 'reply', text: update.text }
}
