// relay's contract: the types its parts share and the event it publishes. Self-contained, types only.
// A plugin never needs these to send: it calls the hub's `hubNotify` (README, "The contract").

/**
 * The kinds of message the owner switches on and off (requirements R14). `result` is a plugin's report (a topic ending
 * in .result, .finished or .failed); `done` is Claude Code's own "finished" or "stopped on an error" (relay-phone-v1).
 */
export type RelayKind = 'permission' | 'blocked' | 'question' | 'done' | 'result' | 'notice'

/** One kind's switch: never, always, or only while the hub says the owner is away. */
export type RelayRule = 'off' | 'always' | 'away'

/** Published as `x.relay.undelivered` when a message could not be sent (R18), so a plugin can react. */
export type RelayUndelivered = { notice: string; kind: RelayKind; channel: string; reason: string }

/** One HTTP call, as the core hands it to an adapter (the engine refuses `$` passed to an imported function). */
export type RelayNet = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; timeoutMs: number },
) => Promise<{ status: number; text: string }>

/** A button under a message: its label, and the data that comes back when it is tapped. */
export type RelayButton = { label: string; data: string }

/** A reply or a tap from the app, in the core's own shape: the core never reads an app's format. */
export type RelayUpdate = {
  /** Unique per update, so nothing is handled twice. */
  key: string
  /** Who wrote or tapped: the app's user id, and a display name (for /relay setup only). */
  from: string
  fromName: string
  chat: string
  /** Whether the chat is the private chat with the bot (not a group). */
  isPrivate: boolean
  /** The message itself, and the message it replies to. */
  messageId: string
  replyTo?: string
  text: string
  /** A tapped button: the id to answer it by, and its data. */
  tap?: { tapId: string; data: string }
  /** An emoji reaction put on the message: the emojis now on it ([] when the owner took theirs off). */
  reaction?: string[]
  /** The text of the message a tap or a reply is about, as the app sent it back (for the feedback file). */
  about?: string
  /** When a message was sent, in milliseconds since the epoch (absent when the app did not say). Inbox v1. */
  date?: number
  /** The file a message carries, if any (inbox v1). */
  media?: RelayMedia
  /** Every link in the message's text or caption, in order, once each (inbox v1; absent when none). */
  links?: string[]
}

/** A file a message carries, as the core needs it to save the file beside its item (inbox v1). */
export type RelayMedia = {
  /** A round video note is a `video`. */
  kind: 'voice' | 'audio' | 'photo' | 'video' | 'document'
  /** The app's id of the file, to ask for its download address. */
  fileId: string
  /** The name the sender's file had (audio and documents), when the app says. */
  fileName?: string
  /** Its size in bytes, when the app says. */
  size?: number
}

/** Where a file can be downloaded from, or why not. `isTooBig`: the app refused this file as too big, for good. */
export type RelayFile = { ok: boolean; path?: string; size?: number; reason?: string; isTooBig?: boolean; isUnreachable?: boolean }

/**
 * One saved message of an inbox bot: `item.json` in `items/<bot>/<yyyy-mm-dd>/<update id>/`, written once. The inbox
 * contract, v1: fields may be added, none removed or changed (README, "The inbox contract").
 */
export type RelayItem = {
  v: 1
  /** `<bot>/<id>`: unique on the computer. Mailboxes, the unsorted list and done marks name items by it. */
  key: string
  /** `u:<update id>`: unique for its bot only. */
  id: string
  /** relay's key for the bot, `telegram-<numeric bot id>`: it never changes, even if the bot is renamed. */
  bot: string
  /** The bot's username, for people. */
  bot_name: string
  /** When the owner sent it, ISO 8601 with the computer's offset. */
  date: string
  kind: 'text' | 'link' | 'voice' | 'audio' | 'photo' | 'video' | 'document' | 'other'
  text: string
  links: string[]
  /** The file's name in the item's folder, `<kind>.<ext>`, or null. */
  file: string | null
  /** The name the sender gave the file, as text only (never a path), or null. */
  file_name: string | null
  /** Why the message's file is not there, or null. */
  file_error: string | null
  /** The id of the item this one belongs with, or null. */
  about: string | null
  /** The app's id of the message this one replies to, or null. */
  reply_to: string | null
  /** The hub notice id the message it replies to carried (a plugin's notice relay sent), or null. Added in relay 0.5.0 (relay-phone-v1, 13). */
  notice?: string | null
} & { [app: string]: unknown }

/** One line of `mail/<plugin>.jsonl` (and `mail/_unsorted.jsonl`): an item, by its key and its folder. */
export type RelayMail = { key: string; path: string; at: number }

/** Published as `x.relay.item` in an open session when an item is sorted to a plugin. */
export type RelayItemEvent = { plugin: string; key: string; path: string }

/** One mark the owner left on a message (a note, a tap, a reaction): a line of `feedback/<bot>.jsonl`, never sent on. */
export type RelayFeedback = {
  at: number
  kind: 'note' | 'tap' | 'reaction'
  /** The note's text, the tapped button's value (`like`, `dislike`) or the emojis. */
  value: string
  channel: string
  messageId: string
  /** The message it is about, its first 200 characters, when the app sent it back. */
  message?: string
  /** The hub notice the message carried, so a plugin finds the feedback on its own messages. */
  notice?: string
  /** The project and session that sent the message, when known. */
  project?: string
  session?: string
}

/** `isUnreachable`: the app could not be reached (no network), so the token is not known to be bad and is checked again. */
export type RelayCheck = { ok: boolean; name: string; botId: string; reason?: string; isUnreachable?: boolean }
export type RelaySent = { ok: boolean; messageId?: string; reason?: string }
export type RelayUpdates = { ok: boolean; items: RelayUpdate[]; next: string; reason?: string }

/** What one app does for the core (design, "The core and its adapters"). One file per app. */
export type RelayAdapter = {
  /** The hub channel id, also the prefix of the app's settings (`telegramToken`). */
  id: string
  title: string
  /** Is the token good, and the bot's name and id (R13). */
  check: (net: RelayNet, token: string) => Promise<RelayCheck>
  /**
   * Sends one message. Since relay 0.6.0 `text` may hold bold marks (U+E000 opens a span, U+E001 closes it; format.ts
   * `BOLD_OPEN`, `BOLD_CLOSE`): the adapter shows them as the app's bold or strips them, never as characters.
   */
  send: (net: RelayNet, token: string, chat: string, text: string, buttons?: readonly RelayButton[], replyTo?: string) => Promise<RelaySent>
  /** What arrived after `after` (polling), waiting up to `waitSeconds` for something new. Never confirms what it was not asked past. */
  updates: (net: RelayNet, token: string, after: string, waitSeconds: number) => Promise<RelayUpdates>
  /** Answers a tap with a short text the app shows the tapper. */
  answerTap: (net: RelayNet, token: string, tapId: string, text: string) => Promise<void>
  /** Opens the text box for a note on a message: a prompt the owner's reply goes to, tied to that message. */
  askNote: (net: RelayNet, token: string, chat: string, messageId: string, prompt: string, placeholder: string) => Promise<RelaySent>
  /** Takes the buttons off a message once its question is settled. */
  clearButtons: (net: RelayNet, token: string, chat: string, messageId: string) => Promise<void>
  /** Inbox v1. The place in the updates just past the update with this key: reading from it starts after that update. */
  past?: (key: string) => string
  /** Inbox v1. Where a message's file can be downloaded (`fileUrl` makes the address), or why not. */
  getFile?: (net: RelayNet, token: string, fileId: string) => Promise<RelayFile>
  /** Inbox v1. The download address of a file `getFile` found. It holds the token: never log or show it. */
  fileUrl?: (token: string, path: string) => string
  /** Inbox v1. Puts one emoji on a message as the bot's reaction ('' takes it off). */
  react?: (net: RelayNet, token: string, chat: string, messageId: string, emoji: string) => Promise<{ ok: boolean; reason?: string }>
}
