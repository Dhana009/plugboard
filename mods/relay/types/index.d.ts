// relay's contract: the types its parts share and the event it publishes. Self-contained, types only.
// A plugin never needs these to send: it calls the hub's `hubNotify` (README, "The contract").

/** The five kinds of message the owner switches on and off (requirements R14). */
export type RelayKind = 'permission' | 'blocked' | 'question' | 'done' | 'notice'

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
}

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
  send: (net: RelayNet, token: string, chat: string, text: string, buttons?: readonly RelayButton[], replyTo?: string) => Promise<RelaySent>
  /** What arrived after `after` (polling), waiting up to `waitSeconds` for something new. Never confirms what it was not asked past. */
  updates: (net: RelayNet, token: string, after: string, waitSeconds: number) => Promise<RelayUpdates>
  /** Answers a tap with a short text the app shows the tapper. */
  answerTap: (net: RelayNet, token: string, tapId: string, text: string) => Promise<void>
  /** Opens the text box for a note on a message: a prompt the owner's reply goes to, tied to that message. */
  askNote: (net: RelayNet, token: string, chat: string, messageId: string, prompt: string, placeholder: string) => Promise<RelaySent>
  /** Takes the buttons off a message once its question is settled. */
  clearButtons: (net: RelayNet, token: string, chat: string, messageId: string) => Promise<void>
}
