# relay inbox v1: one collector for every plugin's bot

**Status: In review** · Owner: plugboard lead · Last checked: 2026-12-05

## Context and scope

relay ([`mods/relay`](../../mods/relay/README.md)) is plugboard's Telegram channel. This section describes relay as
released before this design, version 0.2.3 at commit `85b4177` on branch `relay`; the build of this design is in
progress on branch `relay-inbox`, where some of the parts below already exist. In 0.2.3 it sends: Claude Code's moments
and plugins' notices (`hubNotify`) go to the owner's bot, and what the owner does to those messages (a reply, a tap,
an emoji) is saved as feedback in `~/.claude/plugboard/relay/feedback/<bot>.jsonl`. It reads Telegram only inside an
open Claude Code session, one session per bot (the lease in [`hooks/lease.ts`](../../mods/relay/hooks/lease.ts)).
In 0.2.3 its adapter keeps only text (`parseUpdates` in [`hooks/adapters/telegram.ts`](../../mods/relay/hooks/adapters/telegram.ts)),
and a message that replies to nothing is answered with "reply to one of my messages".

second-nature, another of DJ's plugins, needed more: DJ sends its bot links, voice notes, photos and files during the
day, and second-nature turns them into material for later. relay could not receive them, so second-nature built its own
collector (`plugin/shares/` in second-nature: `telegram.py` 86 lines, `collect.py` 268, `items.py` 137, run by a Mac
launchd job every 5 minutes; Sources, below). DJ tested it and it works well. The request
([`relay-inbox.md`](relay-inbox.md), written by the second-nature session) and DJ's words (2026-12-05) ask plugboard
to make this common: "one scheduler which runs, which takes all the messages… and gives them to the persons who created
something like that", for any number of plugins and bots, so the next plugin with a bot writes no Telegram code.

This document designs that: one collector, the store, the sorting to plugins, and the contract a plugin relies on.
DJ settled four questions on 2026-12-05 (answers in the design below): bots and plugins link any way (one plugin many
bots, one bot many plugins); on a shared bot a message is sorted by reply, then tag, then default, then by asking; the
owner allows each plugin onto each bot; the collector does not start plugins' own jobs in v1.

**Assumptions:**

* Telegram gives a bot's updates to one `getUpdates` reader at a time; a second gets `409 Conflict`, and updates wait
  on Telegram's side at most 24 hours (Bot API, getUpdates).
* `getFile` refuses files over 20 MB (Bot API, getFile); relay learns this only from that refusal.
* A bot that is not a premium user can put one reaction on a message, chosen from Telegram's fixed list, which has 🤝 and 👍 but no check mark (Bot API, setMessageReaction and ReactionTypeEmoji; second-nature's `sharesReaction`
  setting says the same).
* `claude -p --no-session-persistence "/relay status"` runs relay's command with no model call: checked 2026-12-05,
  three runs, each `total_cost_usd` 0, `num_turns` 0, `local_command: "custom"`, about 8 seconds of wall time.
  `/relay collect` (proposed) is registered the same way (`immediate: true`).
* The mod engine can save a downloaded file's bytes: `$.http.stream(url, init, { as: 'bytes' })` gives the body as
  base64 and `$.fs.write(path, { base64 })` writes it, but every `$.http` call is limited to 4 MiB (Claude Code
  2.1.336 mod API, `http.stream`). The one download rule, by the `file_size` Telegram reports: at most 4,194,304 bytes
  (4 MiB) through `$.http`; more through `curl` run by `$.process.run`, with the
  download address given on standard input (`curl -K -`) so the bot token never appears in the process list; a file
  whose size Telegram does not report tries `$.http` first and falls back to `curl` when refused for size. `curl`
  ships with macOS, most Linux systems and Windows 10 and later; where it is missing, such a file is kept as an item
  with `file_error` saying so.
* One owner per computer: relay's owner id (`telegramOwnerId`) is the only sender whose messages are kept.

## Goals and non-goals

**Goals**

1. Every message the owner sends to an inbox bot (text, link, voice, audio, photo, video, video note, file) is saved
   once, with its file, and never changed or deleted by relay.
2. Messages are collected with no chat open, on macOS, Linux and Windows, by one collector per computer.
3. Any number of bots and plugins, linked any way the owner sets; each message reaches the plugin or plugins it is for.
4. A plugin in any language uses it by reading files; no Telegram code, no token.
5. A slow or broken plugin delays nobody else.
6. The owner sees on the phone that a message was saved, and when it was handled.
7. second-nature can move over without losing or re-collecting its existing items.

**Non-goals**

* **Starting plugins' jobs after collecting** (voice to text, preparing): DJ's answer 4. Each plugin keeps its own
  timer; a collector that runs other plugins' code could be stalled by one of them. Possible as an opt-in in v2.
* **Voice to text in relay**: second-nature's job; it may be proposed as common later, separately.
* **Messages from anyone but the owner, and group chats**: relay does not take them today (README, "What relay does not do": "no group chats or teammates"); an inbox for
  teammates needs its own design of who may send.
* **The cloud helper** that holds messages while the computer is off for more than 24 hours: optional in the request,
  needs the owner's own hosting; v2.
* **Answering or replying in the chat** beyond reactions and the "who is this for?" buttons: the inbox collects; plugins
  that want to talk use `hubNotify`.

## The design

One collector per computer reads every bot that has at least one plugin linked, saves each message as an **item** in one
**store**, and the **sorter** appends the item to the **mailbox** of each plugin it is for. Plugins read their mailbox
when they like and say when they are done. relay shows progress on the phone with a reaction.

### System-context diagram

```
 owner's phone ──▶ Telegram (holds updates ≤ 24 h)
                        │ getUpdates (one reader per bot: the lease)
        ┌───────────────┴────────────────┐
  open Claude Code session          OS scheduler, every N minutes
  (relay leader, as today)          claude -p --no-session-persistence "/relay collect"
        └───────────────┬────────────────┘
                 relay collector ──▶ items/<bot>/<day>/<update id>/  (store, written once)
                        │ sorter
                        ▼
                 mail/<plugin>.jsonl  ──▶  second-nature, research, …  (read at their pace)
                        ▲                         │
                 reaction 🤝 → 👍   ◀── done/<plugin>.jsonl
```

### Who collects: one reader per bot, two ways to run

The collector is relay's own code, run two ways, and the existing lease decides which one reads a bot at any moment:

* **Inside an open session** the lease leader already long-polls each bot (today's code). It now also saves items and
  sorts them, so messages arrive within seconds while DJ works.
* **With no session open**, the OS scheduler runs `claude -p --no-session-persistence "/relay collect"` every
  `inboxCollectMinutes` (default 5, second-nature's interval). `/relay collect` takes the lease of each linked bot only
  when it is missing or stale (older than 30 seconds, `LEASE_STALE_MS`), reads with no wait (`timeout: 0`), saves and
  sorts, releases the lease and exits. While it works it renews every lease it holds each `HEARTBEAT_MS` (10 seconds),
  as a session leader does, so a long run (a 20 MB download, retries of pending files) never looks stale. Before every
  write for a bot (an item, the poll offset, `pending-<bot>.json`) it reads the lease back, and if another holder has
  it, it stops work on that bot at once; what it had not written is read again by the new holder. When a session leads a bot, the run leaves that bot alone.

`/relay schedule on|off` writes or removes the OS job: a launchd agent on macOS, a systemd user timer on Linux, a Task
Scheduler task on Windows, each named `plugboard-relay-collect`. A second run started while one is going finds the
leases taken and exits.

Trade-off: each run starts Claude Code (about 8 seconds, measured) and loads every installed plugin's session hooks, so
the run must make no session noise (relay writes no session heartbeat in a collect run, and the session is not saved).
In return there is one copy of the Telegram code, the token stays in Claude Code's secure storage (`/config`), and the
same TypeScript runs on all three systems. A separate program would start faster but would need its own token storage
and a second copy of the adapter (Alternatives).

### The store: one item per message, written once

Each saved message is a folder `items/<bot>/<yyyy-mm-dd>/<update id>/` under `~/.claude/plugboard/relay/` (`<bot>` is
relay's key for the bot, `telegram-<numeric bot id>`, as in `lease-<bot>.json`), with
`item.json` and the file, if any. The layout and the write-once rule are second-nature's (`items.py`, `write_new`):
a file is written aside and linked into place, and an existing file is never replaced. An item is saved even if no
plugin wants it yet (it waits in "unsorted"), so nothing read from Telegram is lost.

`item.json` (contract `v: 1`; fields may be added, none removed or changed):

```json
{"v": 1, "key": "telegram-7212345678/u:812345", "id": "u:812345", "bot": "telegram-7212345678",
 "bot_name": "dj_memory_bot", "date": "2026-12-05T18:02:11+05:30",
 "kind": "voice", "text": "", "links": [], "file": "voice.oga", "file_name": null, "file_error": null,
 "about": "u:812344", "reply_to": "1234",
 "telegram": {"message_id": "1235", "chat_id": "5512345678"}}
```

* `bot`: relay's key for the bot, `telegram-<numeric bot id>` (as in `lease-<bot>.json`); it never changes, even if
  the bot is renamed. `bot_name` is the bot's username, for people.
* `id`: `u:<update id>`. Telegram counts update ids per bot, so `id` alone can repeat across bots. `key`,
  `<bot>/<id>`, is unique on the computer, and every file that names an item (mailbox, unsorted list, done marks)
  names it by `key`.
* `kind`: `text`, `link`, `voice`, `audio`, `photo`, `video`, `document`, `other` (a video note is `video`),
  decided as `_kind` in `collect.py` does today.
* `links`: every link in the text or caption, in order, once each (`_links` in `collect.py`, including UTF-16 offsets).
* `about`: the item this one belongs with: the item it replies to, or, for a voice note or audio, the last link item
  from the same chat sent at most `inboxAboutMinutes` before it (default 10, second-nature's `sharesReasonMinutes`);
  exactly that long still counts. Rule as
  `_reason_of` in `collect.py`.
* **Paths never hold the sender's text.** An item's folder is built only from the bot's numeric id, the date and the
  numeric update id. Its file is always named `<kind>.<ext>` (`voice.oga`, `photo.jpg`, `video.mp4`, `audio.<ext>`,
  `document.<ext>`), where `<ext>` is the sent file name's extension only if it is 1 to 10 ASCII letters or digits
  and the name holds no `/`, `\` or `:`, else `bin`. The name the sender gave is kept as text in `item.json` (`file_name`), never used as a path. So `/`,
  `\`, `..`, `:` and Windows' reserved names such as `CON` can never place a file outside its item folder, on any
  system. (second-nature's `document-<name>` with only `/` replaced is not carried over.)
* **Files that fail to download never hold up later messages.** Telegram's `getFile` refusing a file as too big (its
  limit is 20 MB, Bot API getFile) is final: the item is written at once without the file, `file_error` saying why.
  relay never judges "too big" itself, so a file whose size Telegram did not report is tried through `$.http`, then `curl`, as above. Any other failed download moves the message to the bot's pending list,
  `pending-<bot>.json` (written by the lease holder alone, like `poll-<bot>.json`), with the Telegram file id and the
  time of the first failure; the offset moves on and the bot's later messages are saved as items as usual. Each
  collect retries every pending download that is due (the wait after each failure doubles, from 5 seconds up to 5
  minutes, so a run may skip one). On success the item is written with its file; once `inboxGiveUpHours`
  (default 24) have passed since the first failure it is written without the file, `file_error` saying why. Because
  the offset is never held, Telegram's 24-hour hold cannot expire any later message, whatever the give-up time. The
  item's `date` is the message's own time, so a late item still sorts into its day and its `about` is worked out
  from that time. This differs from second-nature's collector, which holds the offset until the file comes.
Trade-off: write-once means a mistake in an item is never fixed in place; a later version adds fields instead. In
return plugins can trust an item never changes under them, which second-nature relies on.

### The sorter: which plugin an item is for

The owner links bots and plugins in one setting, `inboxRoutes`, one entry per bot written with the bot's username
(relay finds its key with `getMe`), `*` marking the bot's default:

```
@dj_memory_bot=second-nature; @dj_main_bot=research*,second-nature,ci-watch; @dj_shop_bot=ci-watch
```

A bot with one plugin needs no sorting. On a bot with several, the first rule that matches decides (DJ's answer 2):

1. **Reply.** A reply to an earlier item goes where that item went. A reply to a notice a plugin sent through relay
   goes to that plugin, if it is linked to this bot (the notice's source is known from the sent message's id, as
   feedback finds it today); the feedback line is still written as today, so the feedback contract is unchanged.
2. **Tag.** A tag is `#` or `/` followed by one or more letters, digits, `_`, `.` or `-`, compared without case
   (`#sn`, `/sn`, `#Second-Nature`). Tags are read only at the start of the text, after any spaces: one or more
   tags, each followed by a space or the end of the text; the tag part ends at the first word that is not a tag
   (`#sn /research look at this` has the tags `sn` and `research`; `look #sn` has none). The message goes to every
   plugin linked to this bot whose tag it carries. Each such plugin has two tags: its name (`#second-nature` or
   `/second-nature`) and, if it asked for one, its asked tag, written in `asks/<plugin>.json` without a prefix (a
   leading `#` or `/` there is ignored); both prefixes work for both. A tag that names no plugin linked to this bot is
   plain text, and sorting goes on to the next rule. An asked tag that two plugins linked to the same bot share, or
   that equals another linked plugin's name, counts for neither; `/relay status` names the clash, and the names still
   work as tags.
3. **Default.** The bot's `*` plugin.
4. **Ask.** No default: the bot answers the message with buttons, one per linked plugin ("Who is this for?
   [second-nature] [research]"). The item waits in `mail/_unsorted.jsonl` until a tap, which sends it to that plugin;
   `/relay status` lists the unsorted items so nothing is forgotten.

Sorting adds one line to `mail/<plugin>.jsonl` per plugin: `{"key", "path", "at"}`, where `key` is the item's
`key` and `path` its folder. The item itself does not
change. **When `inboxRoutes` changes:** an item already sorted is never sorted again (its mailbox lines are never
removed, moved or added to). Items waiting in `mail/_unsorted.jsonl` are sorted again at every collect, in a session
or a scheduled run, with the routes as they are then: one that now matches a rule (for example, the bot now has a
default) goes to that mailbox and leaves the unsorted list; the rest keep waiting, listed by `/relay status`, and
their buttons still work.

Trade-off: rules in a fixed order are predictable and need no model, but a message that fits none needs a tap. DJ's
recommendation for that cost: give every shared bot a default.

### Who may read which bot

A plugin asks; the owner allows (DJ's answer 3). A plugin writes `asks/<plugin>.json`
(`{"plugin", "why", "tag"}`) when it is installed or set up. relay shows each ask in `/relay status` and on the hub's
Home tab ("second-nature asks to read a bot: add it to inboxRoutes"). A plugin is sorted to from a bot only when it appears in
that bot's entry in `inboxRoutes`; removing it there stops new items reaching it, and its old mailbox stays.

Trade-off: one more step for the owner at install, in return for a plugin being sorted only the messages the owner linked
to it. This is sorting, not a lock: items and mailboxes are plain files under `~/.claude/plugboard/relay/`, and any
installed plugin can read them directly, so install only plugins you trust with your inbox.

### Reading, finishing and the reaction

A plugin reads `mail/<plugin>.jsonl` past its own mark (kept wherever it likes) and opens each item's folder. It
writes its own work in `items/<bot>/<yyyy-mm-dd>/<update id>/by/<plugin>/` and nowhere else in the item (second-nature's `said.txt` and
`prep.md` move there). When done, it appends one line `{"key"}` (the item's `key`) to `done/<plugin>.jsonl`. In an open session relay also
publishes `x.relay.item` on the hub (`{ plugin, key, path }`) so a mod can start at once.

relay puts 🤝 ("got it") on the owner's message when the item is saved and changes it to 👍 ("done") once all of these hold: the item was sorted to at least one plugin, every one of those plugins'
mail lines is written, and every one of those plugins it was sorted to
has marked it done (settings `inboxSavedReaction`, `inboxDoneReaction`; empty sends none). A plugin does not react
itself: Telegram keeps one reaction per bot per message, and two plugins on one message would overwrite each other. An item waiting in `mail/_unsorted.jsonl`, sorted to no plugin yet, keeps 🤝
until it is sorted and those plugins are done.

Trade-off: the done mark is a file the plugin must write, a small duty, in return for the owner seeing real progress
and no reaction fights.

### Settings (proposed, in relay's `/config`)

| Setting | What | Default |
|---|---|---|
| `inboxRoutes` | bots and the plugins they serve, `*` the default | empty: no inbox |
| `telegramInboxTokens` | tokens of bots used only as inboxes (secret) | empty |
| `inboxCollectMinutes` | how often the scheduled run collects | 5 |
| `inboxAboutMinutes` | a voice note this soon after a link belongs with it | 10 |
| `inboxGiveUpHours` | how long a failing download is retried | 24 |
| `inboxSavedReaction`, `inboxDoneReaction` | the two reactions (DJ's pick, 2026-12-05) | 🤝, 👍 |

A bot named in `inboxRoutes` but with no token in `telegramToken`, `telegramProjectTokens` or `telegramInboxTokens`
is named as a problem in `/relay status`. A bot that is also relay's notice bot keeps sending notices as today. Two
things change on it: a message that replies to nothing becomes an item instead of being answered "reply to one of my
messages"; and a reply to one of relay's messages is still saved as feedback, as today, and is also an item like any
other message (goal 1): sorted to the notice's plugin when that plugin is linked to the bot (sorting rule 1), else by
the other rules. So a voice reply to a notice is kept too.

### What counts as working (the tests)

The inbox contract is tested like the sending contract (`tests/contract.test.ts`): a new `tests/inbox.test.ts` runs
against the in-memory Telegram (`tests/fake.ts`), row by row, and a later relay runs it unchanged. It passes when
every row holds; one failing row fails it. The rows start from second-nature's real cases: each kind of message saved
with its file; a link then a voice note exactly 10 minutes later (linked) and 10 minutes 1 second later (not); a reply to an item; a file `getFile` refuses as too big, once with a reported size and once without (both written at once without the
file); a document named `..\CON:x.exe` (saved as `document.bin`, inside its folder); a download failing then
succeeding; a download failing for the whole give-up time while three later messages arrive (the three are saved at
once, the failing one is saved without its file after 24 hours); a stranger's message (nothing saved); a 409 from a second reader (nothing
lost, retried); each sorting rule on a bot with one plugin and with three; tags `#sn /research look` (both plugins) and `look #sn`
(no tag); an asked tag written as `#sn` in the asks file (works as `sn`); a tag of a plugin not linked to the bot (plain text); a tag
asked by two plugins on one bot (counts for neither); an unsorted item sorted to the new default at the next collect
after the owner adds one; two plugins done, then 👍; an item waiting unsorted keeps 🤝 (no 👍) until it is sorted and its plugin is done; two bots linked to one plugin, both with update 812345, one marked done (only that
item gets 👍); a session leading
while a collect run starts (the run leaves the bot alone); a collect run lasting past 30 seconds (it keeps its lease;
no session takes it); a run whose lease is taken mid-run (it writes nothing more for that bot); a collect run with no bots linked (does nothing, costs
nothing).

### Moving second-nature over

1. relay ships inbox v1 (all of the above).
2. DJ adds `@dj_second_nature_memory_bot=second-nature` to `inboxRoutes` and its token to `telegramInboxTokens`, and
   turns second-nature's launchd collector off: one reader per bot.
3. second-nature reads `mail/second-nature.jsonl` and keeps voice to text, preparing and `/unpack`. Its 15 trial items
   stay in its own shares home; nothing is collected again. Its `telegram.py`, the Telegram part of `collect.py` and
   the collect job are removed by the second-nature session.

## Alternatives considered

* **Inside open sessions only** (today's relay plus items): no scheduler, smallest change. Lost on goal 2: messages
  wait until a chat opens and are gone after 24 hours, the very gap second-nature's collector filled.
* **Copy second-nature's Python collector into relay as it is**: fastest, already proven. Lost on goals 2 and 4 and on
  upkeep: Windows does not ship Python, the token would live in a second place (an env file) beside `/config`, and two
  Telegram adapters would drift apart.
* **A small separate program** (Node or a compiled binary) as the collector: starts in well under a second against
  about 8 for `claude -p`, and loads no other plugins. Lost because it needs its own token storage and its own copy of
  the adapter; the 8 seconds every 5 minutes is acceptable. It stays the fallback if a Claude Code release stops
  running local commands without a model.
* **A collector run by the hub for every mod** (the request's open question 1): would serve future mods that collect.
  Lost for v1 because relay is the only one; the job is named `plugboard-relay-collect` so the hub can adopt it later.
* **Each plugin gets a copy of its items** instead of a mailbox of references: simple to read, but a shared item would
  be stored several times and plugins' work would scatter. Lost on goal 3 and on disk use.
* **Sorting by a model** reading each message: understands loose messages, but costs money per message, can be wrong
  quietly, and sends private messages to a model. Lost to the fixed rules plus a tap.

## Cross-cutting concerns

* **Security:** tokens stay in Claude Code's secure storage and are scrubbed from every error (`scrub` in the adapter).
  Messages from anyone but `telegramOwnerId` are dropped unread, as today; with no owner id set, an inbox bot is not
  read at all. A plugin is sorted messages only from bots the owner put in `inboxRoutes`; that is sorting, not access
  control (see "Who may read which bot"). Files from Telegram are saved under names built from the kind and a checked extension, never from the sender's
  file name (The store, "Paths never hold the sender's text"), and never run; plugins must treat item text and files as untrusted input, and the README says so, because
  a forwarded message can carry instructions meant for an agent.
* **Privacy:** everything stays on the owner's computer under `~/.claude/plugboard/relay/`; relay never deletes items.
  No message text goes into logs; the log line names the bot, the kind and the item id. Disk use grows with what the
  owner sends (a guess: a few MB a day for voice notes); `/relay status` shows the store's size.
* **Observability:** `/relay status` adds: each inbox bot, who reads it now (a session or the scheduled run), the last
  collect run and its result, items saved today, unsorted items, asks waiting, and each plugin's mailbox count and how
  many it has marked done. The scheduled run writes one JSON line per run to `log/collect.jsonl` (last 50 kept), as
  second-nature's collector prints today.
* **Money:** none while relay is loaded: collect runs make no model call (checked: `total_cost_usd` 0,
  `num_turns` 0). The scheduled job never relies on that alone. It runs a guard script relay writes in its own folder
  (`plugboard-relay-collect.sh` on macOS and Linux, `plugboard-relay-collect.cmd` on Windows), which first checks with
  `claude plugin list --json` that relay is installed and enabled, and otherwise removes its own job without starting
  `claude -p`; then runs `claude -p` with `--max-budget-usd 0.05`; and if the run shows a model call (`num_turns` or
  `total_cost_usd` above 0), removes its own job. A run that fails without a model call (no JSON, claude could not
  start) is logged and the job stays. So the most a broken setup can spend is one run, capped at 0.05 USD. Telegram's
  Bot API is free.
* **The owner's files:** relay writes only under `~/.claude/plugboard/relay/` (including its guard script) and the OS
  job files `/relay schedule` names: one launchd plist on macOS, a systemd `.service` and `.timer` on Linux, one Task
  Scheduler task on Windows. It never writes in a plugin's `by/<plugin>/` folder, its `asks/` or `done/` file, or
  second-nature's shares home.

## Sources

second-nature's collector is DJ's own plugin, in the private repository github.com/Dhana009/second-nature-dev
(on DJ's computer at `/Users/apple/personal/second-nature`), commit `c1b2ecb`. The design takes these rules from it;
each line below is quoted from that commit.

* Write-once files, `plugin/shares/items.py` lines 30-31 (`write_new`): "The file appears whole or not at all
  (written aside, then linked in); a file already there is never replaced, even by a second run at once."
* Kinds and links, `plugin/shares/collect.py`: `_kind` (line 37) and `_links` (line 49), which reads link entities by
  UTF-16 offsets (line 60: `raw = text.encode('utf-16-le')`).
* The voice note that belongs with a link, `collect.py` `_reason_of` (line 85), with the window from the setting
  `sharesReasonMinutes` in `plugin/.claude-plugin/plugin.json` (line 266, `"default": 10`): "A voice note sent within
  this many minutes after a link is that link's reason."
* The reaction list, `sharesReaction` in the same file (line 253): "Telegram allows bots only its fixed reaction list,
  which has no check mark".
* The 5-minute interval, `plugin/shares/launchd/com.second-nature.shares-collect.plist` lines 17-18: `StartInterval`
  `300`.
* Holding the offset on a failed download, `collect.py` lines 143-144: "Any other error stops the run, so the message
  is read again next time." (This design does not keep that rule: The store, "Files that fail to download never hold
  up later messages".)
* One JSON line per run, `collect.py` line 263: `print(json.dumps(summary, ensure_ascii=False))`.
* Telegram: Bot API documentation, methods `getUpdates`, `getFile`, `setMessageReaction`.
