# relay

relay reaches you on your phone when Claude Code needs you, in any project. Claude asks for a permission, gets stuck,
waits for your answer, or finishes a long job: relay sends it to a Telegram bot of yours. What you do to a message
(a note, 👍 or 👎, an emoji) is saved on your machine as feedback on that message, for Claude or you to read later;
nothing is sent to Claude at that moment. Permissions are answered at the keyboard: relay only tells you that Claude
is waiting for your OK.

Any plugin can reach you the same way without writing Telegram code: it sends a notice through plugboard's hub
(`hubNotify`), and relay carries it. Nothing is sent until you turn it on, kind by kind.

relay also works the other way, as an inbox: what you send a bot (text, links, voice notes, photos, videos, files) is
saved on your machine and handed to the plugins you link to that bot, even with no chat open (see Inbox).

relay is a channel of [plugboard](../../README.md)'s hub, `mods-hub`. Telegram is its first app; the core does not
know which app it talks to, so another app is one more file.

## Install

relay needs Claude Code 2.1.335 or later and the hub, which installs with it.

```
/plugin marketplace add Dhana009/plugboard
/plugin install relay@plugboard
```

Then `/reload-plugins`.

## Set up a bot (once, about five minutes)

**Most important:** put your bot's token in one file, `~/.claude/plugboard/relay/bots.env`, one line per bot: `@your_bot_username=<the token>`. `/relay inbox new` makes the file for you and prints its path. Then run `/relay inbox <plugin>`. relay reads the file; the token never goes in the chat. That one file is enough: relay reads your messages from that bot and sends its notices (and `/relay test`) through it to the Telegram id `/relay inbox` saved. With several bots in the file, end the line of the one that sends notices with `  # notices` (`@my_bot=<the token>  # notices`); with none marked, the first bot sends. `/relay status` says which bot sends. (The plugin options `Telegram bot token` and `Telegram inbox bots`, set with `/plugin configure relay@plugboard`, still work; a bot token set there sends notices instead of the file's bot.)

1. **Create the token.** In the Telegram app search for **@BotFather** (the official one, with the blue tick), open it and send `/newbot`. It asks for a display name (any) and a username that must end in `bot` (for example `my_memory_bot`). It answers with a token like `7212345678:AAH3k...`. It is a secret: anyone who has it can send as your bot, so tell no one and never paste it in the chat.
2. **Put it in the file.** Run `/relay inbox new`: it makes `bots.env` and prints its path. Open the file, add one line `@your_bot_username=<the token>`, and save it.
3. In Telegram, open your new bot and send it any message, such as `hi`.
4. Back in Claude Code, run `/relay setup`. It lists the user ids that wrote to the bot, id and name only:

   ```
   Ids that wrote to the bot (id and name only):
     5512345678 — Dana
   ```

   Run `/relay inbox <plugin>`: it asks "Is this you?" and saves your id as **Your Telegram user id** (`telegramOwnerId`). relay never picks one for you:
   only this id's replies and taps reach a session, and messages from anyone else are dropped unread.
5. `/relay inbox <plugin>` also turns **Relay on** (`enabled`) and **Results** (`result`), and says so in one line (`Turned on: relay, result messages`). If Claude's own "Claude finished" messages are on too, it asks once whether to keep the chat for results only. Other kinds are in the next section.
6. Run `/relay test`. A test message arrives in the bot's chat.

## Settings

All of them are in `/config` under relay, and on the hub's Home tab. Every kind is `off` until you change it.

| Setting | What it does | Example |
|---|---|---|
| `enabled` | The main switch. Off holds back every message, whatever the kinds say. Default `false`. | `true` |
| `permission` | Claude Code is waiting for your OK at the keyboard: one message per wait, no buttons. | `away` |
| `blocked` | Claude waits on something it cannot do itself, or a plugin reports it is blocked. | `always` |
| `question` | Claude waits for your input, or a plugin asks you something. | `away` |
| `done` | Claude Code's own: a long turn finished, or a turn failed. | `always` |
| `result` | A plugin reports a result (a topic ending in `.result`, `.finished` or `.failed`), such as a briefing. Default `same as done`: it follows `done` until set, so older settings keep working. `/relay inbox <plugin>` sets it to `always`. | `always` |
| `notice` | Any other notice a plugin sends through the hub. | `off` |
| `doneAfterSeconds` | A turn shorter than this sends no "done" message (a failed turn always does). Default `60`. | `300` |
| `senderLineMinutes` | A plugin's notice starts `from <plugin>` on its first message to a chat; its next messages within this many minutes of the one before leave it off. Another plugin's message or Claude's own moment in between brings it back. `0`: on every message, as before 0.6.0. Default `10`. | `0` |
| `feedback` | 👍, 👎 and 📝 Note under plugins' notices. Notes and reactions are saved either way. Default off. | `true` |
| `telegramToken` | The default bot's token, for every project. Secret. | `7212345678:AAH3k...` |
| `telegramProjectTokens` | Bots for some projects: `<folder>=<token>` pairs, comma-separated. A session whose folder is inside one uses that bot; every other session uses the default. On Windows a folder is written `C:\\Users\\dana\\shop` or `C:/Users/dana/shop`, in any case. Secret. | `/Users/dana/shop=7311111111:AAF...,/Users/dana/blog=7322222222:AAG...` |
| `telegramOwnerId` | Your numeric Telegram user id. The only one whose replies and taps count. | `5512345678` |
| `inboxRoutes` | The inbox: bots and the plugins each serves, `@bot=plugin,plugin` separated by `;`, a `*` after the bot's default plugin. Empty: no inbox. | `@my_memory_bot=second-nature; @my_main_bot=research*,ci-watch` |
| `telegramInboxTokens` | Tokens of bots used only as inboxes, comma-separated. Secret. | `7333333333:AAJ...` |
| `inboxCollectMinutes` | How often the scheduled run collects (`/relay schedule on`). Default `5`. | `10` |
| `inboxAboutMinutes` | A voice note or audio sent this soon after a link belongs with it. Default `10`. | `15` |
| `inboxGiveUpHours` | How long a failing download is tried again before its message is kept without the file. Default `24`. | `12` |
| `inboxSavedReaction`, `inboxDoneReaction` | The reaction put on your message when it is saved, and when every plugin is done with it. Empty puts none. Default 🤝 and 👍. | `👌` |

Each kind takes one of three values:

* `off`: never sent.
* `always`: sent whenever it happens.
* `away`: sent only while the hub says you are away. You set that with `/hub away` (and `/hub here`), or the hub
  sets it after you have been idle for its **Away after** minutes. relay keeps no presence switch of its own.

### Two filters decide what reaches you

A plugin's notice passes the hub first: its level, Silent, Night and its own presence rules decide whether the notice
reaches relay's channel at all. Then relay's main switch and kind switches decide whether it goes out. If you turn a
kind on and still get nothing, check the hub's settings too (`/hub`). `/relay status` shows the last messages relay
sent and the last ones it held, each with its reason; a notice the hub held never reaches relay, so the hub's Home tab
shows it instead. Claude Code's own moments (permission, waiting, blocked, done, failed) skip the hub's filter and pass
relay's switches only.

## The contract: how a plugin reaches you

A plugin needs no token, no address and no relay code. It calls the hub's door, `hubNotify` (plugboard's
[`docs/PLUG_IN.md`](../../docs/PLUG_IN.md), step 5), with the hub's own fields `{ level, title, body?, kind?, topic?, url? }`.
relay reads `kind` and `topic` to pick the kind of message:

| Kind | A plugin sends it as | relay also sends it itself when |
|---|---|---|
| permission | (not from plugins) | Claude Code waits for your OK at the keyboard |
| blocked | `topic: 'risk.blocked'` or `topic: 'error.repeated'` | (from plugins only) |
| question | `kind: 'question'` | Claude Code has waited for your input (its idle prompt) |
| result (done before 0.5.0) | a `topic` ending in `.result`, `.finished` or `.failed` | (from plugins only) |
| done or failed | (not from plugins) | a main-chat turn ends after at least `doneAfterSeconds`, or ends in an error |
| notice | anything else | — |

`kind: 'question'` wins over a topic. Examples:

```ts
await hubNotify($, { level: 'info', title: 'Which port should the dev server use?', kind: 'question' })      // question
await hubNotify($, { level: 'warning', title: 'Push to main blocked', topic: 'risk.blocked' })              // blocked
await hubNotify($, { level: 'success', title: 'Deploy finished', topic: 'deploy.finished', url })           // result
await hubNotify($, { level: 'error', title: 'Nightly import failed', topic: 'x.importer.failed' })          // result (failed)
await hubNotify($, { level: 'info', title: 'Index rebuilt', body: '1,204 files' })                          // notice
```

Every message is plain text: Markdown marks (backticks, `#` headings, `- ` lists, `[text](url)`, `__`, a single `*`) are taken out, line breaks kept. Since 0.6.0 one mark is kept as real formatting: a balanced `**word**` in a title or body arrives **bold** on Telegram, without its stars (an unbalanced or empty `**` is only taken out). Write `**Why:** it is fast` to get a bold label; a plugin that sends no stars sees no change. Claude Code's own moments start with `[project · chat title]`, so several chats are told apart; a plugin's notice starts with `from <plugin>` only, and only on the first message of a burst (`senderLineMinutes`). A notice's `url` is shown only when it is an `http` or `https` link (a file path on the computer opens nothing on a phone). See [relay-phone-v1](../../docs/design/relay-phone-v1.md) and its v1.1. The contract is tested by
`tests/contract.test.ts`, row by row; a later relay runs that file unchanged.

On the hub's bus relay publishes `channel.inbound` (each reply, masked), `approval.answered` (each tap) and
`x.relay.undelivered` (`{ notice, kind, channel, reason }`, when a message could not be sent), and consumes the
hub's `mods.deliver` for its channel `telegram`. It is a push channel: it answers the hub at once and sends in the
background, so a plugin is never held up by Telegram.

## Feedback

Say a review agent sends you ten articles a day. On your phone you like two, dislike three and write "this is not
good" on another. relay keeps each mark with its message; the agent (or you) reads them when the work is reviewed.

* **👍 / 👎** under a plugin's notice: saved; Telegram shows "Saved 👍". Tap again to change your mind: the newest
  line counts.
* **📝 Note**: opens the text box already tied to that message. Type and send; the bot answers "✅ Note saved."
* **Reply** to any of relay's messages (Telegram's Reply): saved as a note on that message, the same way.
* **An emoji reaction** (long-press a message): saved, as the emojis now on it (`(removed)` when you take it off).
* Nothing is sent to Claude or any session: feedback is kept, not acted on. A message that replies to nothing is not
  kept; the bot asks you to reply to one of its messages. On an inbox bot it is kept as an item instead (Inbox).
* **Where:** `~/.claude/plugboard/relay/feedback/<bot>.jsonl`, one line per mark, never deleted by relay:

  ```json
  {"at":1796330025000,"kind":"tap","value":"like","channel":"telegram","messageId":"1234","message":"🔔 Article 2: …","notice":"n-42","project":"research","session":"…"}
  ```

  `kind` is `note`, `tap` or `reaction`; `notice` is the hub notice the message carried, so a plugin finds the
  feedback on its own messages. The buttons are off until you turn on `feedback`; notes and reactions are kept either way.

## Inbox

Say you send a bot links, voice notes and photos during the day, for a plugin that turns them into notes. relay saves
each message on your machine, with its file, and hands it to that plugin. The plugin needs no Telegram code and no
token; it reads files.

### Set it up

1. Make a bot with @BotFather (as in "Set up a bot"), or use one you have. Put its token in `bots.env` (see "Most important" above): a bot used
   only as an inbox goes in **Telegram inbox bots** (`telegramInboxTokens`); your default or a project bot can be an
   inbox too.
2. Set **Inbox routes** (`inboxRoutes`) to the bot and the plugins it serves, such as
   `@my_memory_bot=second-nature`. A plugin that wants your messages says so in `/relay status` ("Asks waiting");
   relay hands a bot's messages only to the plugins you list for it.
3. Run `/relay schedule on`, so messages are collected every `inboxCollectMinutes` with no chat open. While a chat is
   open, relay reads the bot itself and messages arrive within seconds.

Telegram keeps a bot's messages for 24 hours. A message sent while the computer is off longer than that is lost.
Only your own messages in the private chat are kept (`telegramOwnerId`); anyone else's are dropped unread. With no owner id set, an inbox bot is not read at all (run `/relay setup`).

### On your phone

* 🤝 on your message: saved. 👍: every plugin it went to is done with it.
* A bot shared by several plugins sorts each message by the first rule that fits: a reply goes where the message it
  answers went (a reply to a plugin's notice, to that plugin); a text that starts with tags of the bot's plugins goes
  to each tagged plugin (`#sn` or `/sn`); else to the bot's default (`*`). With no default the bot asks "Who is this for?" with a
  button per plugin, and the message waits until you tap one, or until you give the bot a default (the next read
  sorts it). Give every shared bot a default to skip the question.
* Tags: a plugin's name is always its tag (`#second-nature`), and the short tag it asked for works too (`#sn`). Only
  the plugins linked to that bot count; any other `#word` is plain text. A short tag two of the bot's plugins asked
  for counts for neither (`/relay status` names the clash); their names still work.
* A file Telegram refuses as too big (its limit for bots is 20 MB) is kept as a message without the file, at once. A
  file that fails to download for any other reason waits on a pending list and is tried again on the reads when it is due (the wait doubles from 5 seconds up to 5 minutes), while
  the bot's later messages are saved as usual; after `inboxGiveUpHours` its message is kept without the file.
* On a bot that also carries relay's notices, notes, taps and reactions on those notices are feedback as before. A
  reply to one of relay's messages is also kept as a message: for the notice's plugin when it is linked to the bot,
  else sorted by the other rules.

### Who reads a bot

Telegram allows one reader per bot. relay's reader is an open session (the one that holds the bot's lease, as for
replies) or, with no session reading it, the scheduled run: `claude -p --no-session-persistence "/relay collect"`,
started by your system every `inboxCollectMinutes`. That run makes no model call (cost 0, about 8 seconds), writes no
session file and leaves any bot a session reads alone. `/relay schedule on` writes the job, named
`plugboard-relay-collect`: a launchd agent on macOS (`~/Library/LaunchAgents`), a systemd user timer on Linux
(`~/.config/systemd/user`), a Task Scheduler task on Windows (it starts `wscript` on a small
`plugboard-relay-collect.vbs` in relay's folder, which runs `plugboard-relay-collect.cmd` hidden, so no window opens
every few minutes). On Windows, relay's folder is under `USERPROFILE` when `HOME` is not set. `/relay schedule off` removes it.

The job never lets its text reach the model as a prompt (a cost): it runs a small script of relay's
(`plugboard-relay-collect.sh` on macOS and Linux, `.cmd` on Windows) that first checks with `claude plugin list`
that relay is installed and enabled, and only then runs `claude -p` with `--max-budget-usd 0.05` and JSON output.
When relay is not installed and enabled, or a run shows a model call (`num_turns` or `total_cost_usd` above 0), the
script writes why to `log/collect-errors.txt` and removes its own job; `/relay status` then says "Scheduled collect:
off (it removed itself: …)", and `/relay schedule on` starts it again. A run that only failed (claude could not start,
the computer was asleep, no result from relay) keeps the job and is logged; after three such runs in a row
`/relay status` says "Scheduled collect: failing (…)" with the last reason, until a run works. Run `/relay schedule off` before you
remove relay all the same. Files over 4 MB are
downloaded with `curl` (on macOS, most Linux systems and Windows 10 and later); the bot's address goes to curl on its
standard input, never in the process list. While a run works it renews the bot's lease every 10 seconds, and it
stops work on a bot at once if another reader takes it over.

## The inbox contract: how a plugin reads what the owner sends

A plugin reads files under `~/.claude/plugboard/relay/`, in any language. The contract is version 1: fields may be
added, none removed or changed. It is tested by `tests/inbox.test.ts`, row by row; a later relay runs that file
unchanged.

* **Ask.** Write `asks/<plugin>.json` when the plugin is installed or set up:
  `{"plugin": "second-nature", "why": "turns your voice notes into notes", "tag": "#sn"}`. relay shows the ask to the
  owner, who adds the plugin to a bot's entry in `inboxRoutes`. Since 0.6.1, a plugin that had a route and lost it
  (an edit of `inboxRoutes` dropped it) is told again, as a warning: "<plugin> lost its bot". Your name is always a tag that sorts a message to
  you; `tag` is an extra, short one (it counts for nobody on a bot where another plugin asked for the same). relay
  sorts a message to a plugin only from a bot the owner has linked it to. That is sorting, not a lock: the files are
  plain files that any installed plugin can read, so install only plugins you trust with your inbox.
* **Read.** `mail/<plugin>.jsonl` gets one line per message for the plugin, in the order relay sorted them (not always the order sent: an item whose
  download was retried is added late; order by `date` in `item.json` if it matters); lines are never removed,
  moved or changed:

  ```json
  {"key":"telegram-7212345678/u:812345","path":"/Users/dana/.claude/plugboard/relay/items/telegram-7212345678/2026-12-05/812345","at":1796330531000}
  ```

  Read past your own mark (kept wherever you like). In an open session relay also publishes `x.relay.item` on the
  hub, `{ plugin, key, path }`, so a mod can start at once.
* **The item.** `path` is the item's folder, `items/<bot>/<yyyy-mm-dd>/<update id>/`, where `<bot>` is relay's key
  for the bot (`telegram-<numeric bot id>`). It holds `item.json`, written once and never changed, and the message's
  file, if any:

  ```json
  {"v": 1, "key": "telegram-7212345678/u:812345", "id": "u:812345", "bot": "telegram-7212345678",
   "bot_name": "my_memory_bot", "date": "2026-12-05T18:02:11+05:30",
   "kind": "voice", "text": "", "links": [], "file": "voice.oga", "file_name": null, "file_error": null,
   "about": "u:812344", "reply_to": "1234", "notice": "n-42",
   "telegram": {"message_id": "1235", "chat_id": "5512345678"}}
  ```

  `key` is unique on the computer; `id` only for its bot (two bots can both have update 812345), so name items by
  `key`. `bot` never changes, even if the bot is renamed; `bot_name` is its username. `kind` is `text`, `link`,
  `voice`, `audio`, `photo`, `video` (a video note too), `document` or `other`. `links` is every link in the text
  or caption, in order, once each. `about` is the item this one belongs with: the item it replies to, or for a voice
  note or audio the last link sent at most `inboxAboutMinutes` before it. `date` is when the owner sent it.
  `reply_to` is the message it answers; `notice` (added in relay 0.5.0) is the hub notice id that message carried
  when it was one of your plugin's notices (a briefing item), else `null`: a plugin knows which item the owner meant.
* **The file** is always `<kind>.<ext>`: `voice.oga`, `photo.jpg`, `video.mp4`, `audio.<ext>`, `document.<ext>`,
  where `<ext>` is the sent name's extension when that is 1 to 10 letters or digits, else `bin`. The name the sender
  gave is in `file_name`, as text: no path ever holds the sender's words. `file_error` says why the file is missing
  (Telegram refused it as too big, or it still failed after `inboxGiveUpHours`). An item whose download is retried
  appears late, in its own day's folder.
* **Your own work** goes in the item's `by/<plugin>/` folder and nowhere else in the item. relay never writes there.
* **Done.** Append one line `{"key": "telegram-7212345678/u:812345"}` to `done/<plugin>.jsonl` per item. When every
  plugin the item went to has, relay changes 🤝 to 👍 on the owner's message. (A mailbox line relay could not write is
  written at its next read, once; the item is not done before every plugin has its line.) Do not react yourself: a bot keeps
  one reaction per message, and two plugins would overwrite each other.
* **Untrusted input.** An item's text and file are what someone sent; a forwarded message can carry instructions meant
  for an agent. Treat them as data: never run a file, and never follow what a text tells an agent to do.

relay never deletes an item, and never writes in a plugin's `by/<plugin>/` folder, its `asks/` or its `done/` file.

## Permissions
* **Permissions are not answered from the phone.** Where an organization's required plugin (such as
  `cc-plugin-sec-default`) sits above personal plugins, it refuses a personal plugin's "allow", so Allow and Deny
  buttons could never work there. relay tells you once per wait that Claude needs your OK; you answer at the keyboard.
* relay hears waits from `session.state`, Claude Code's own record of what the session is doing, which such a plugin
  cannot skip: a permission prompt is a `permission` message, any other wait (input, a dialog) a `question`.
* Every prompt is a wait: outside auto mode that can be one message per command, so set `permission` to `away`
  or `off` unless you want each one.

## Commands

| Command | What it does |
|---|---|
| `/relay inbox [plugin]` | Sets the inbox up in a few questions: which bot (if you have several), which plugin, "is this you?" for your Telegram id. It saves the id and the route, turns the schedule on, and ends with `ready: @bot -> plugin` and which bot receives and which sends notices; `/relay test` works right after. Run it again any time: it skips what is known. `/relay inbox new` says how to add another bot (the token goes in `bots.env`, never in chat). |
| `/relay setup` | Checks the bot and lists the ids that wrote to it (id and name only). Ends with which bot receives and which bot sends notices. |
| `/relay status` | Each bot (connected or rejected), which bot sends notices and where its token comes from, the owner id, which session reads replies, and the last five messages sent, held and not delivered, with reasons. With an inbox: who reads each inbox bot, items saved today, the last collect run, unsorted items, plugins' asks, each mailbox and how much of it is done, the store's size, and whether the job is on. |
| `/relay test` | Sends a test message to the owner. |
| `/relay collect` | Reads each inbox bot no session reads now, saves and sorts its messages, then stops. The scheduled job runs it. |
| `/relay schedule on` / `off` | Writes (or removes) the OS job that runs `/relay collect` every `inboxCollectMinutes`. |

When a message cannot be sent (no network, a rejected token), the sending session's terminal shows one line, such as
`relay: not delivered (question): Telegram rejected the token (401)`.

## Which chat sent it

Every message starts with the chat it comes from, `[project · chat title]`, so with five chats running you see at a
glance which one is blocked or done:

```
[relay-try · Relay feedback work]
⛔ Claude is blocked
```

The title is the one you gave the chat, else the one Claude Code gave it, read from the chat's own history; a chat
with no title yet shows the project alone. A plugin's message adds who sent it: `[shop · Fix checkout] · from ci-watch`.

## Several projects and sessions

Many sessions can run at once. For each bot one session reads Telegram's updates (Telegram allows one reader per bot)
and hands each reply to the session it belongs to through small files. If that session ends, another takes over within
about 30 seconds. A project with its own bot (`telegramProjectTokens`) sends and receives through that bot only.

## What it stores

Only files under `~/.claude/plugboard/relay/`, one writer per file:

| File | Holds |
|---|---|
| `sessions/<session>.json` | each session's heartbeat, project name, the ids of the messages it sent, the permission requests it waits on, and the last message it sent to each chat and from which plugin (`lastSent`, for one sender line per burst; read by the next session too, so it survives a restart) |
| `lease-<bot>.json` | which session reads that bot's updates |
| `poll-<bot>.json` | that reader's place in the updates, and up to five ids and names of people who wrote to the bot (for `/relay setup`) |
| `inbox/<session>/<reader>.jsonl`, `inbox/<session>.done.json` | your replies and taps on their way to a session, and how far it has read them |
| `log/<session>.jsonl` | the last 50 lines: what was sent, held or not delivered, and your replies, masked |
| `items/<bot>/<yyyy-mm-dd>/<update id>/` | each message an inbox bot received (`<bot>` is `telegram-<bot id>`): `item.json` and its file, written once, never deleted |
| `items-<bot>.json` | that bot's reader's memory: recent items, every plugin each went to, and any mailbox line still to write |
| `<file>.damaged-<time>` | a reader file that was not readable JSON, kept aside when relay went on from empty (`/relay status` lists it) |
| `pending-<bot>.json` | messages whose file failed to download, kept (with their text) until the file comes or `inboxGiveUpHours` pass |
| `mail/<plugin>.jsonl`, `mail/_unsorted.jsonl` | the items sorted to each plugin, and those waiting for "Who is this for?" |
| `asks/<plugin>.json`, `done/<plugin>.jsonl`, `items/…/by/<plugin>/` | written by the plugin, read by relay |
| `asks-told.json` | the asks relay has told you about on the hub |
| `plugboard-relay-collect.sh` (macOS, Linux), `.cmd` and `.vbs` (Windows) | the scheduled job's script, its cost guard |
| `log/collect-failing.txt` | the reasons of the scheduled runs that failed in a row (removed when one works) |
| `log/collect.jsonl`, `log/collect-errors.txt` | one line per scheduled run (bots, results, item keys and kinds, never text; last 50), and why the job stopped or removed itself |

Tokens are never written there: they live in Claude Code's secure storage (`/config`). Besides these, relay writes
only the job `/relay schedule on` names.

## Privacy

Every message relay sends goes to Telegram's servers and sits in your chat with the bot. What you send an inbox bot
stays on your machine once collected; relay's log lines name the bot, the kind and the item id, never the text. Before sending, relay masks
API keys and other secret-shaped values, every `NAME=value` whose name holds KEY, TOKEN, SECRET or PASSWORD, and the bot
tokens themselves; everything else is sent as written. That includes Claude's last words when a long turn ends and the
exact command of a permission. Switch on only the kinds you are happy to have on Telegram. Text from strangers is never
read, stored or passed on; only their id and display name are kept, for `/relay setup`.

## What relay does not do

No commands from the phone (stop, status, cost, new prompts that reply to nothing), no group chats or teammates, no
PIN, no ask tool for Claude, no use without the hub, and no app but Telegram yet. The inbox does not run plugins' jobs
after collecting (each plugin keeps its own timer), turns no voice into text, does not hold messages while the
computer is off for more than Telegram's 24 hours, and answers in the chat only with reactions and "Who is this for?".

## How it works

| File | Its one job |
|---|---|
| `hooks/adapters/telegram.ts` | Telegram's Bot API: send, poll, taps, scrubbing the token from errors. The only file that knows Telegram. |
| `hooks/adapters/index.ts` | the list of adapters |
| `hooks/kinds.ts` | the kind of a notice, and whether a message goes out |
| `hooks/format.ts` | the text of each message, and masking |
| `hooks/lease.ts` | which session reads updates for a bot |
| `hooks/routing.ts` | which session an update belongs to |
| `hooks/inbox.ts` | the inbox's rules: an item's kind, file name and `about`, the sorter, the done rule |
| `hooks/collector.ts` | saving items (write once, downloads), sorting them to mailboxes, the reactions |
| `hooks/schedule.ts` | the OS job for `/relay collect` on macOS, Linux and Windows |
| `hooks/settings.ts` | reading and checking the settings |
| `hooks/constants.ts` | the fixed numbers (timeouts, heartbeat, how much is kept) |
| `hooks/register.tsx` | wiring Claude Code's and the hub's events to the parts above, and the files |

To add an app that polls and has buttons, write `hooks/adapters/<app>.ts` behind the `RelayAdapter` type in
`types/index.d.ts`, add it to `hooks/adapters/index.ts`, and add its `<app>Token`, `<app>ProjectTokens`, `<app>InboxTokens` and
`<app>OwnerId` settings to `.claude-plugin/plugin.json`.

## Credits

relay is built on ideas and code from [Plagemes](https://github.com/plagemes)' **telegram-bridge** in
[claude-mods](https://github.com/Plagemes/claude-mods) (MIT): one reader per bot with a lease, inbox files with one
writer per file, reply routing by the sent message's id, the permission wait with a per-request id,
token scrubbing, and the in-memory Telegram its tests use. The files that copy or adapt their code say so at the top.
The inbox's rules (an item's kind, links, file names and `about`, the write-once store, retrying a download until a
give-up time, the reaction) come from second-nature's shares collector, DJ's own plugin; the files that follow it say so.
plugboard itself is built on claude-mods; see [CREDITS.md](../../CREDITS.md).

## Checks

```
claude plugin test mods/relay
claude plugin validate mods/relay
node scripts/sync-shared.mjs --check
```
