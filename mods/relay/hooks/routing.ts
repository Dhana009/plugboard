// Where an update goes. The idea (reply routing by the sent message's id, the session's heartbeat) is Plagemes',
// claude-mods telegram-bridge (MIT), hooks/routing.ts. relay now keeps what the owner does to its messages (a note,
// a tap, a reaction) as feedback and sends nothing on: no session is woken and no prompt is made (DJ, 2026-12-04).
import type { RelayUpdate } from '../types'
import type { LastSent } from './burst'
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
  /** Kept for files written by older versions; nothing waits on the phone any more. */
  waiting: string[]
  /** The plugin each sent message carried (`sentKey` → the notice's source): the inbox sorts a reply to it there. */
  sources?: Record<string, string>
  /** The hub notice each sent message carried (`sentKey` → the notice's id): a reply to it names that notice (relay-phone-v1, 13). */
  notices?: Record<string, string>
  /** The last message it sent to each chat, and from whom: for one sender line per burst (relay-phone-v1.1, 15). */
  lastSent?: LastSent
}

/** How a sent message is remembered: two bots can both have message 501 in the owner's chat. */
export const sentKey = (bot: string, chat: string, messageId: string): string => `${bot}/${chat}:${messageId}`

/** The values a feedback button carries. */
export type FeedbackValue = 'like' | 'dislike' | 'note'

/** A feedback button's data: the hub notice it is on and the value. The core makes it; the app only carries it. */
export const feedbackData = (notice: string, value: FeedbackValue): string => `f:${notice.replace(/[^\w-]/g, '').slice(0, 48)}:${value}`

export const parseFeedback = (data: string): { notice: string; value: FeedbackValue } | null => {
  const match = /^f:([\w-]{0,48}):(like|dislike|note)$/.exec(data)
  return match === null ? null : { notice: match[1] ?? '', value: (match[2] ?? 'like') as FeedbackValue }
}

export const isLive = (session: SessionInfo, now: number): boolean => !session.ended && now - session.lastSeen <= LIVE_MS

/** One mark to save, before the leader stamps it. */
export type Mark = { kind: 'note' | 'tap' | 'reaction'; value: string; messageId: string; about?: string; notice?: string }

/** What to do with an update: save a mark, open the note box for a message, answer in the chat, or nothing. */
export type Route =
  | { save: Mark; sender?: SessionInfo; tapId?: string }
  | { note: { messageId: string; about?: string; notice: string }; tapId: string }
  | { say: string; tapId?: string }
  | { drop: 'not the owner' | 'not the private chat' | 'empty' }

/**
 * Routes one update (R6, R10, R22, R23): anyone but the owner id from the settings is dropped unread (with no owner
 * set, everyone is). From the owner: a reaction is saved; a 👍 or 👎 tap is saved; a 📝 tap opens the note box; a
 * reply is saved as a note on the message it replies to (or on the message a note box was opened for, `notes`);
 * a message that replies to nothing is told to reply to one; any other tap is "already answered".
 */
export function route(update: RelayUpdate, sessions: readonly SessionInfo[], ownerId: string, bot: string, notes: Readonly<Record<string, string>> = {}): Route {
  if (ownerId === '' || update.from !== ownerId) return { drop: 'not the owner' }
  if (!update.isPrivate) return { drop: 'not the private chat' }
  const senderOf = (messageId: string): SessionInfo | undefined => sessions.find(one => one.sentIds.includes(sentKey(bot, update.chat, messageId)))
  if (update.reaction !== undefined) {
    return { save: { kind: 'reaction', value: update.reaction.join('') || '(removed)', messageId: update.messageId }, sender: senderOf(update.messageId) }
  }
  if (update.tap !== undefined) {
    const mark = parseFeedback(update.tap.data)
    if (mark === null) return { say: SAY.alreadyAnswered, tapId: update.tap.tapId }
    const about = update.about === undefined ? {} : { about: update.about }
    if (mark.value === 'note') return { note: { messageId: update.messageId, notice: mark.notice, ...about }, tapId: update.tap.tapId }
    return { save: { kind: 'tap', value: mark.value, messageId: update.messageId, notice: mark.notice, ...about }, sender: senderOf(update.messageId), tapId: update.tap.tapId }
  }
  if (update.text.trim() === '') return { drop: 'empty' }
  if (update.replyTo === undefined) return { say: SAY.replyToSomething }
  const messageId = notes[update.replyTo] ?? update.replyTo
  const about = notes[update.replyTo] === undefined && update.about !== undefined ? { about: update.about } : {}
  return { save: { kind: 'note', value: update.text, messageId, ...about }, sender: senderOf(messageId) }
}
