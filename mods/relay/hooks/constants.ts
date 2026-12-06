/**
 * The fixed numbers and names of the core, in one place (the owner's settings live in plugin.json's userConfig and
 * are read by settings.ts; an app's own numbers, like Telegram's address, live in its adapter).
 * The lease and liveness numbers are Plagemes', claude-mods telegram-bridge (MIT), kept as the design says.
 */

/** The mod's name, as the hub and the debug log know it. */
export const NAME = 'relay'

/** Where relay keeps its files, under the person's home: one writer per file. */
export const STATE_DIR = '.claude/plugboard/relay'

/** Each session writes its heartbeat file this often, and the leader renews its lease. */
export const HEARTBEAT_MS = 10_000
/** A lease this stale is taken over by another session. */
export const LEASE_STALE_MS = 30_000
/** A session whose heartbeat is older than this has ended (R7). */
export const LIVE_MS = 45_000
/** Each session reads its inbox this often. */
export const INBOX_MS = 2_000

/** Start-up waits this long after session.start has returned, so a session's start never waits on the network. */
export const START_DELAY_MS = 400

/** Every app call but the long poll gives up after this (R19: answer within 5 s). */
export const CALL_TIMEOUT_MS = 5_000
/** How long one long poll waits for news, and the cap of the call that carries it. */
export const POLL_WAIT_SECONDS = 25
export const POLL_TIMEOUT_MS = 30_000
/** The pause between two polls, and the longest pause after failures (doubling from the first). */
export const POLL_GAP_MS = 500
export const POLL_BACKOFF_FIRST_MS = 5_000
export const POLL_BACKOFF_MAX_MS = 5 * 60_000

/** How long a permission waits for a tap before the dialog is the keyboard's alone (Plagemes: 10 minutes). */
export const PERMISSION_WAIT_MS = 10 * 60_000
/** The pause between two looks at the inbox while a permission waits. */
export const PERMISSION_PACE_MS = 1_000

/** How many log lines each session keeps, how many sent and held messages /relay status shows. */
export const LOG_KEEP = 50
export const STATUS_SHOWS = 5
/** How many sent message ids a session remembers for reply routing, and update keys the leader remembers. */
export const SENT_KEEP = 300
export const SEEN_KEEP = 2_000
/** How many open note boxes the leader remembers (the box's message id and the message the note is about). */
export const NOTES_KEEP = 50
/** The chat's title is read from the last this-many bytes of its transcript, at most once a minute. */
export const TITLE_TAIL_BYTES = 512 * 1024
export const TITLE_EVERY_MS = 60_000
/** How many strangers /relay setup lists (id and name only). */
export const CANDIDATES_KEEP = 5

/** The longest text kept of a body or a command shown in a message, before the app's own limit. */
export const TEXT_KEEP = 3_000

// ── Inbox v1 (docs/design/relay-inbox-v1.md) ──────────────────────────────────────────────────────────

/** A file whose reported size is at most this is downloaded through the engine (every `$.http` call carries at most 4 MiB); a larger one by curl. */
export const HTTP_FILE_MAX = 4_194_304
/** How long one download may take: through the engine, and by curl (a process runs ten minutes at most). */
export const HTTP_FILE_TIMEOUT_MS = 120_000
export const CURL_TIMEOUT_MS = 590_000
/** How many recent items a bot's reader remembers (for `about`, replies and taps); items waiting for "done" are kept too. */
export const ITEMS_KEEP = 1_000
/** How many lines log/collect.jsonl keeps (one per scheduled run). */
export const COLLECT_LOG_KEEP = 50
/** The most getUpdates calls one collect run makes per bot (each brings up to 100 updates). */
export const COLLECT_ROUNDS = 20
/** The environment variable the scheduled job sets, so its run leaves no session file and says nothing to the hub. */
export const COLLECT_ENV = 'RELAY_COLLECT'
/** A collect run's name in a bot's lease, so /relay status can tell it from a session. */
export const COLLECT_READER = 'collect:'
/** The OS job `/relay schedule on` writes, by the same name on every system. */
export const JOB_NAME = 'plugboard-relay-collect'
/** The fallback of `senderLineMinutes` (plugin.json has the same default): a plugin's sender line once per burst this long (relay-phone-v1.1, 15). */
export const SENDER_LINE_DEFAULT_MINUTES = 10

/** The fallback numbers of the inbox settings (plugin.json has the same defaults). */
export const INBOX_DEFAULTS = { collectMinutes: 5, aboutMinutes: 10, giveUpHours: 24, savedReaction: '🤝', doneReaction: '👍' } as const
