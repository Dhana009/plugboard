// One sender line per burst (docs/design/relay-phone-v1.md, v1.1, 15): a plugin's "from <plugin>" line is kept on
// the first message of a burst and left off the next ones. Pure: register.tsx reads and writes the records.

/** The last message each chat got from one session: who it was from ('' for Claude's own moments) and when. */
export type LastSent = Record<string, { sender: string; at: number }>

/** A chat as the records name it: the bot's key and the chat, so two bots in one chat are two chats. */
export const chatKey = (bot: string, chat: string): string => `${bot}/${chat}`

/**
 * Whether a message from `sender` to `chat` needs its sender line: yes unless the chat's last message (across every
 * session's records, so a restart or a second session counts) came from the same plugin less than `windowMs` ago.
 * A burst ends after `windowMs` without a message from it, or when any other message lands between. Safe on a coarse
 * clock: two records with the same time and different senders, or a time ahead of now (the clock moved back),
 * show the line. `windowMs` 0 shows it on every message, as before relay 0.6.0.
 */
export function needsSenderLine(records: readonly (LastSent | undefined)[], chat: string, sender: string, now: number, windowMs: number): boolean {
  if (windowMs <= 0) return true
  const found = records.flatMap(one => (one?.[chat] === undefined ? [] : [one[chat]]))
  if (found.length === 0) return true
  const at = Math.max(...found.map(one => one.at))
  if (found.some(one => one.at === at && one.sender !== sender)) return true
  const since = now - at
  return !(since >= 0 && since < windowMs)
}

/** The records as a session file holds them, anything malformed dropped. */
export function parseLastSent(value: unknown): LastSent | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const out: LastSent = {}
  for (const [chat, one] of Object.entries(value as Record<string, unknown>)) {
    const rec = one as { sender?: unknown; at?: unknown }
    if (typeof one === 'object' && one !== null && typeof rec.sender === 'string' && typeof rec.at === 'number') out[chat] = { sender: rec.sender, at: rec.at }
  }
  return out
}
