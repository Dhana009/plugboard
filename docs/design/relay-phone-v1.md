# relay on the phone: plain text, short notices, a briefing chat

Written 2026-12-06. Status: v1 built (relay 0.5.0); v1.1 built (relay 0.6.0, below). The contract for what relay's messages look like on a phone and which
switch lets each one out. The code is `mods/relay/hooks/format.ts` (the plain-text pass, the notice's first line),
`kinds.ts` and `settings.ts` (the `result` kind), `register.tsx` (`/relay inbox` turning on what a plugin needs, a
reply's notice id). This contract is only ever added to: each version keeps every promise the one before made, and
it keeps every promise of [relay-token-file-v1.md](relay-token-file-v1.md) and the inbox contract v1.

## Context and scope

**Terms.** *relay* is plugboard's mod in `mods/relay/` that sends Claude Code moments and plugins' notices to the
owner's phone over Telegram, and collects what the owner sends their bots (the *inbox*). A *notice* is what a plugin
sends through the hub's `hubNotify`; *Claude's own moments* are the messages relay makes itself (a permission waited
on, a question, blocked, a long turn finished, a turn failed). A *kind* is one of relay's switches (`off`, `always`,
`away`). *DJ* is plugboard's owner; his words are quoted as written. *The hub* is plugboard's `mods-hub`, which
routes every plugin's notice to the toast and to channels such as relay's (`mods/mods-hub/README.md`). *search-once*
is DJ's research plugin, which sends his daily briefing through the hub. *R1* to *R23* are relay's numbered
requirements, each guarded by the test of that name in `mods/relay/tests/relay.test.ts` (R2: a message says which chat
it came from; R8: a permission's text is shown exactly as written). *The inbox contract v1* and its sorting rules
(*inbox rule 1*: a reply goes to the plugin whose message it answers) are in [relay-inbox-v1.md](relay-inbox-v1.md).

**The problem.** DJ read his briefing bot's chat on his phone, 2026-12-06: "The formatting is not good. You're showing
stars, all these things. How do I understand? Give very neat formatting, follow the standards... If you are sending
file paths, what should I understand? I cannot open here from MacBook file path... Check all the things, user
experience also." What the chat showed, in order:

1. "✅ Claude finished" messages carry Claude's answer as written, in Markdown: `**bold**` shows its stars, and code
   spans, `- ` lists and `#` headings show their marks. They also land in the briefing bot's chat, which is for
   briefings only.
2. Every plugin notice starts "[learning-mode · Research design lead-1] · from search-once": the project and a chat
   title that mean nothing for a briefing item.
3. A notice's `url` is added as the last line even when it is a file path on the computer, which a phone cannot open.
4. Setting up took steps in `/config`. DJ: "by default keep all these things turned on... the user cannot fit all
   the things": `/relay inbox <plugin>` must turn on what the plugin needs itself; the person only says yes to the
   purpose. relay still ships off for anyone who has set nothing up.

**Assumptions:**
- Assumption: Telegram shows a message sent with no `parse_mode` as plain text, so any Markdown mark arrives as a
  literal character (relay's adapter sends no `parse_mode`: `hooks/adapters/telegram.ts`).
- Assumption: a plugin that reports a result (`.result`, `.finished`, `.failed`) wants it read on the phone when
  the person linked it to a bot; Claude's own "finished" is noise there unless the person asked for it.

## Goals and non-goals

Goals: every message reads as clean text on a phone; a plugin's notice is short and starts with its plugin; no link
that a phone cannot open; a briefing chat can carry briefings without Claude's own "finished"; `/relay inbox <plugin>`
leaves relay ready for that plugin's notices with no other step; a reply to a briefing item reaches its plugin with
the notice it answers.

Non-goals: Telegram's own formatting (`parse_mode` HTML or MarkdownV2): one wrong escape makes Telegram refuse the
whole message, and plain text cannot fail that way; per-bot routing of kinds (see Alternatives); changing a
permission's text (R8: it is shown exactly as written, marks and all).

## The design

### a) Plain text for the phone

1. **One pass, before masking.** Claude's own moments (their text) and plugins' notices (title and body) go through
   `plain()` before they are cut and masked. A permission's detail (a command, a file, what it would write) is not
   changed: the person must read exactly what would run (R8).
2. **What changes.** `**bold**`, `__bold__`, `*italic*`, `_italic_` and `~~struck~~` lose their marks; a code
   span loses its backticks; a fenced code block loses its fence lines and keeps its lines as written; a heading
   (`# ` to `###### `) keeps its words; `[text](url)` becomes `text url` (the url once when the text is the url);
   an image `![alt](url)` the same; a list item `- `, `* ` or `+ ` becomes `• ` (indent kept, numbered items kept);
   a quote's `> ` is dropped; a rule line (`---`, `***`) is dropped; a table row `| a | b |` becomes `a · b` and
   its `|---|` line is dropped. `snake_case_words` and a lone `*` or `2 * 3` are left alone.
3. **Lines kept.** Line breaks stay; three or more blank lines become one blank line.
4. **Cut cleanly.** A text longer than `TEXT_KEEP` (3,000 characters) is cut at the last line break or space before
   the limit (not inside a word), and ends ` …(truncated)` as before. When the last 200 characters before the limit
   hold no space or line break (a long address, a block of base64), the text is cut at the limit where it stands.

### b) A plugin's notice: a short first line, links a phone can open

5. **First line.** A plugin's notice starts `from <plugin>`, nothing more. Claude's own moments keep
   `[project · chat title]`, where several chats must be told apart (R2).
6. **Links.** A notice's `url` is added as the last line only when it starts with `http://` or `https://`. A file
   path, a `file:` address or anything else is left out.

### c) The briefing chat: a `result` kind

7. **A new kind, `result`.** A plugin's notice whose `topic` ends in `.result`, `.finished` or `.failed` is kind
   `result` (it was `done`). `kind: 'question'` still wins over a topic; `risk.blocked` and `error.repeated` are
   still `blocked`. Claude's own "Claude finished" and "Claude stopped on an error" stay kind `done`.
8. **Old settings keep working.** The `result` switch has a fourth value, `same as done`, its default: while it
   holds that value (or is not set at all) `result` follows `done`. A person who set `done = always` keeps getting
   both, as before; the contract tests (`tests/contract.test.ts`, `tests/inbox.test.ts`) run unchanged.
9. **Shipped off.** With nothing set, `done` is `off`, so `result` is off: relay still sends nothing until the
   person turns it on.
10. **The glyph.** A `result` is ✅, or ❌ when the level is `error` or `critical` or the topic ends `.failed`, as a
    plugin's `done` was.

### d) `/relay inbox <plugin>` turns on what the plugin's notices need

11. **Turned on, said once.** After the bot, the owner id, the route and the schedule, `/relay inbox` sets relay on
    (`enabled`) and `result` to `always` when they are not on already (a `result` of `away`, chosen by the person,
    is on and is kept), and says so in one line: `Turned on: relay, result messages` (only what it changed). The
    same session sends with the new values at once, with no restart.
12a. **Results only, asked once.** When this run turns `result` on and Claude's own `done` is on (`always` or
    `away`), `/relay inbox` asks one question: "Claude's own "Claude finished" messages also come to this chat. Keep
    this chat for results only?" (`Yes, results only` / `No, keep both`). Yes sets `done` to `off` and adds
    `results only (Claude finished off)` to the "Turned on" line; No changes nothing. Nothing is turned off without
    that yes, so a person who set `done = always` keeps getting both until they say otherwise (promise 8). A later
    run, with `result` already on, does not ask again.
12. **No `/config` in any instruction.** No text relay prints tells the person to open `/config`: where it said
    so it now names the `/relay` command that does the step (`/relay inbox <plugin>` turns relay on and saves the
    Telegram id).

### e) Replies to a briefing item

13. **The reply reaches the plugin with its notice.** A reply to one of a plugin's notice messages, on a bot linked
    to that plugin, is saved as an item in the plugin's mailbox (inbox rule 1, as in v1); its `item.json` holds
    `reply_to` (the message it answered, v1) and a new field `notice`: the hub notice id that message carried, or
    `null` (inbox contract v1: a field added, none changed). The note in `feedback/<bot>.jsonl` carries the same
    `notice` id, as a tap's already did.

## Alternatives considered

For (c), how Claude's own "finished" stays out of a briefing chat:

- **A new kind `result` for plugins' reports, following `done` until set (chosen).** Good: one switch the person
  understands ("results" vs "Claude finished"); `/relay inbox` can turn it on without turning on Claude's own
  "finished"; old settings keep their meaning. Bad: a sixth switch in `/config`, and a fourth value (`same as done`)
  that only `result` has.
- **Per-bot routing: Claude's own moments to one bot, plugins' notices to another.** Good: each chat gets one kind of
  message even with every kind on. Bad: a person with one bot (the usual case) gains nothing; it needs a second bot
  and a new setting naming which bot carries what; more to set up, against DJ's "the user cannot fit all the things".
- **Move Claude's own "finished" to a new kind instead.** Good: plugins' results stay `done` as documented. Bad: a
  person who turned `done` on to hear when Claude finishes would need a new switch to keep that; the promise
  "done = a long turn finished" would move.
- **Keep `done` for both and let `/relay inbox` turn `done` on.** Bad: it is exactly what put "Claude finished"
  into DJ's briefing chat.

For (a): Telegram's HTML `parse_mode` would keep bold and code. Bad: every `<`, `>` and `&` in Claude's text must
be escaped and one miss makes Telegram refuse the whole message; plain text never fails to send.

## Cross-cutting concerns

- **Secrets:** the plain pass runs before masking, so a token or key that the pass would join or split is still
  masked in the text that leaves. No new place holds a token.
- **Files written:** none new. `item.json` gains `notice`; a session's file gains `notices` (the sent message → the
  hub notice id), read by the inbox reader as `sources` already is.
- **Settings:** `result` is added to `plugin.json`'s `userConfig` (options `same as done`, `off`, `always`,
  `away`; default `same as done`). `/relay status` lists it with the kinds.
- **Testing** (`tests/phone.test.ts`), one test per harm: a reply with bold, a code span, a list, a heading, a link
  and a table arrives as clean text; a long text is cut between words; a notice starts `from <plugin>` and drops a
  local path but keeps an https link; a plugin's `.result` goes out with `result` on and `done` off, while
  Claude's own "finished" is held; `done = always` with `result` unset still sends both; `/relay inbox` turns on
  relay and `result` and says so, and a briefing sent next reaches the phone; a reply to a briefing item lands in the
  plugin's mailbox with the notice id and the message it answered; with `done` on, `/relay inbox` asks once, and only a
  yes turns `done` off.
- **Platforms:** no new path, process or file; CI green on Mac, Linux and Windows before done.

## v1.1: real bold and one sender line per burst (relay 0.6.0)

Added 2026-12-06. DJ, reading search-once briefings on his phone: "Have some spacing... You can have the **text**...
highlighting something", and "You don't need 'from search-once' in every message; you can be in one line". He chose
format A of four mock-ups he was shown (`~/.claude/say-it-once/message-formats.html`, on his computer only): each
message has a bold title and bold labels such as **Why:**, a blank line between items, the link on its last line,
and plain text otherwise. Every promise of v1 holds, except promise 5's "A plugin's notice starts `from <plugin>`,
nothing more", now true of a burst's first message only (15); `senderLineMinutes 0` gives v1's behaviour back.

14. **Bold.** A balanced `**word**` in a message's text arrives as real Telegram bold: `plain()` turns the pair into
    two private-use marks (U+E000, U+E001; any found in the input are dropped first), which pass masking and cutting
    untouched; the Telegram adapter strips them and sends `entities: [{ type: 'bold', offset, length }]`, offsets in
    UTF-16 code units, counted on the text Telegram gets, so emoji and non-Latin text shift nothing. Still no
    `parse_mode` (the non-goal stands: nothing to escape). Every other mark is stripped as in (a); an unbalanced or
    empty `**` is only stripped; stars inside a code span or a code block stay as written; a permission's detail
    never passes `plain()` (R8). A cut (`TEXT_KEEP`, and Telegram's 4,096) never ends inside a bold span: the span
    it would split is cut off whole, or, when that leaves nothing, the words stay without bold; entities are
    counted after the cut, so none points past the text. A text with no bold sends no `entities` field (a plugin
    that sends no stars sees no change).
15. **One sender line per burst.** A plugin's `from <plugin>` line is on its first message to a chat (a bot and
    its owner chat) and left off the next ones while each comes less than `senderLineMinutes` (relay's
    `userConfig`, default 10; `0` = every message) after the chat's last message. The burst ends when that many
    minutes pass, or when any other message lands in the chat between (another plugin's notice, Claude's own moment),
    so a line-less message always follows one from the same plugin. Claude's own moments keep `[project · chat
    title]` and are not changed. The record (`lastSent`: per chat, the sender and the time; `''` for Claude's own)
    is in each session's own file, `sessions/<session>.json` (one writer per file); the decision reads every
    session's record and takes the newest, so a restart or a second session keeps the burst. Coarse clocks
    (Windows): two newest records with the same time and different senders, or a time ahead of now, show the line.
    A held message is logged with its sender line.
16. **Other channels.** relay formats only its own channel. The hub's toast line (`noticeLine`, mods-hub 1.2.3)
    takes the `**` out, and only that, so the toast shows the words without stars; what the hub keeps and hands to
    channels still holds them (17).
17. **The path.** The hub hands title and body to relay with `**` pairs as the plugin wrote them: it folds the
    title's whitespace to one line, masks secrets and cuts the body to its own limit (a cut pair is then only
    stripped). relay's step is the only one that reads them.

Cross-cutting, for v1.1. *Privacy:* what leaves the computer is unchanged: the same masked text as v1, now with bold
spans; the burst record holds a plugin's name and a time, never text. *Observability:* `/relay status` shows each
sent and held message with its sender line as it went out; a malformed `lastSent` record is dropped and the line
shown. *Untrusted input:* v1.1 reads nothing new from the phone; replies stay data for the plugin that reads them, as
in the inbox contract. *The owner's files:* relay writes only under `~/.claude/plugboard/relay/` and changes nothing
else; the hub change touches only the toast's text.

Tests (`tests/bold.test.ts`; the toast in `mods/mods-hub/tests/router.test.ts`), one per harm: stars shown instead of bold, and bold shifted after emoji and non-Latin
text; a no-star message changed or sent with `parse_mode`; a cut inside a bold span or an entity past the text; the
sender line missing on a burst's first message, repeated inside one, or missing after another sender; a restart
losing the burst; `0` and a coarse clock dropping the line.
