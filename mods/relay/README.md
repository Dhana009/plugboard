# relay

relay reaches you on your phone when Claude Code needs you, in any project. Claude asks for a permission, gets stuck,
waits for your answer, or finishes a long job: relay sends it to a Telegram bot of yours. What you do to a message
(a note, 👍 or 👎, an emoji) is saved on your machine as feedback on that message, for Claude or you to read later;
nothing is sent to Claude at that moment. Permissions are answered at the keyboard: relay only tells you that Claude
is waiting for your OK.

Any plugin can reach you the same way without writing Telegram code: it sends a notice through plugboard's hub
(`hubNotify`), and relay carries it. Nothing is sent until you turn it on, kind by kind.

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

1. In Telegram, open **@BotFather**, send `/newbot`, pick a name and a username ending in `bot`. BotFather answers
   with a token like `7212345678:AAH3k...`. It is a secret: anyone who has it can send as your bot.
2. In Claude Code, open `/config`, find **relay**, and set **Telegram bot token** to that token. It is stored in
   your secure storage, never in a project's files.
3. In Telegram, open your new bot and send it any message, such as `hi`.
4. Back in Claude Code, run `/relay setup`. It lists the user ids that wrote to the bot, id and name only:

   ```
   Ids that wrote to the bot (id and name only):
     5512345678 — Dana
   ```

   Set **Your Telegram user id** (`telegramOwnerId`) to your own id in `/config`. relay never picks one for you:
   only this id's replies and taps reach a session, and messages from anyone else are dropped unread.
5. Turn **Relay on** (`enabled`) and switch on the kinds you want (next section).
6. Run `/relay test`. A test message arrives in the bot's chat.

## Settings

All of them are in `/config` under relay, and on the hub's Home tab. Every kind is `off` until you change it.

| Setting | What it does | Example |
|---|---|---|
| `enabled` | The main switch. Off holds back every message, whatever the kinds say. Default `false`. | `true` |
| `permission` | Claude Code is waiting for your OK at the keyboard: one message per wait, no buttons. | `away` |
| `blocked` | Claude waits on something it cannot do itself, or a plugin reports it is blocked. | `always` |
| `question` | Claude waits for your input, or a plugin asks you something. | `away` |
| `done` | A long turn finished, a turn failed, or a plugin reports a result. | `always` |
| `notice` | Any other notice a plugin sends through the hub. | `off` |
| `doneAfterSeconds` | A turn shorter than this sends no "done" message (a failed turn always does). Default `60`. | `300` |
| `feedback` | 👍, 👎 and 📝 Note under plugins' notices. Notes and reactions are saved either way. Default off. | `true` |
| `telegramToken` | The default bot's token, for every project. Secret. | `7212345678:AAH3k...` |
| `telegramProjectTokens` | Bots for some projects: `<folder>=<token>` pairs, comma-separated. A session whose folder is inside one uses that bot; every other session uses the default. Secret. | `/Users/dana/shop=7311111111:AAF...,/Users/dana/blog=7322222222:AAG...` |
| `telegramOwnerId` | Your numeric Telegram user id. The only one whose replies and taps count. | `5512345678` |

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
| done or failed | a `topic` ending in `.result`, `.finished` or `.failed` | a main-chat turn ends after at least `doneAfterSeconds`, or ends in an error |
| notice | anything else | — |

`kind: 'question'` wins over a topic. Examples:

```ts
await hubNotify($, { level: 'info', title: 'Which port should the dev server use?', kind: 'question' })      // question
await hubNotify($, { level: 'warning', title: 'Push to main blocked', topic: 'risk.blocked' })              // blocked
await hubNotify($, { level: 'success', title: 'Deploy finished', topic: 'deploy.finished', url })           // done
await hubNotify($, { level: 'error', title: 'Nightly import failed', topic: 'x.importer.failed' })          // done (failed)
await hubNotify($, { level: 'info', title: 'Index rebuilt', body: '1,204 files' })                          // notice
```

Each message names the project and the session it came from, and the plugin that sent it. The contract is tested by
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
  kept; the bot asks you to reply to one of its messages.
* **Where:** `~/.claude/plugboard/relay/feedback/<bot>.jsonl`, one line per mark, never deleted by relay:

  ```json
  {"at":1796330025000,"kind":"tap","value":"like","channel":"telegram","messageId":"1234","message":"🔔 Article 2: …","notice":"n-42","project":"research","session":"…"}
  ```

  `kind` is `note`, `tap` or `reaction`; `notice` is the hub notice the message carried, so a plugin finds the
  feedback on its own messages. The buttons are off until you turn on `feedback`; notes and reactions are kept either way.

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
| `/relay setup` | Checks the bot and lists the ids that wrote to it (id and name only). |
| `/relay status` | Each bot (connected or rejected), the owner id, which session reads replies, and the last five messages sent, held and not delivered, with reasons. |
| `/relay test` | Sends a test message to the owner. |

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
| `sessions/<session>.json` | each session's heartbeat, project name, the ids of the messages it sent, the permission requests it waits on |
| `lease-<bot>.json` | which session reads that bot's updates |
| `poll-<bot>.json` | that reader's place in the updates, and up to five ids and names of people who wrote to the bot (for `/relay setup`) |
| `inbox/<session>/<reader>.jsonl`, `inbox/<session>.done.json` | your replies and taps on their way to a session, and how far it has read them |
| `log/<session>.jsonl` | the last 50 lines: what was sent, held or not delivered, and your replies, masked |

Tokens are never written there: they live in Claude Code's secure storage (`/config`).

## Privacy

Every message relay sends goes to Telegram's servers and sits in your chat with the bot. Before sending, relay masks
API keys and other secret-shaped values, every `NAME=value` whose name holds KEY, TOKEN, SECRET or PASSWORD, and the bot
tokens themselves; everything else is sent as written. That includes Claude's last words when a long turn ends and the
exact command of a permission. Switch on only the kinds you are happy to have on Telegram. Text from strangers is never
read, stored or passed on; only their id and display name are kept, for `/relay setup`.

## What relay does not do

No commands from the phone (stop, status, cost, new prompts that reply to nothing), no group chats or teammates, no
files, no PIN, no ask tool for Claude, no use without the hub, and no app but Telegram yet.

## How it works

| File | Its one job |
|---|---|
| `hooks/adapters/telegram.ts` | Telegram's Bot API: send, poll, taps, scrubbing the token from errors. The only file that knows Telegram. |
| `hooks/adapters/index.ts` | the list of adapters |
| `hooks/kinds.ts` | the kind of a notice, and whether a message goes out |
| `hooks/format.ts` | the text of each message, and masking |
| `hooks/lease.ts` | which session reads updates for a bot |
| `hooks/routing.ts` | which session an update belongs to |
| `hooks/settings.ts` | reading and checking the settings |
| `hooks/constants.ts` | the fixed numbers (timeouts, heartbeat, how much is kept) |
| `hooks/register.tsx` | wiring Claude Code's and the hub's events to the parts above, and the files |

To add an app that polls and has buttons, write `hooks/adapters/<app>.ts` behind the `RelayAdapter` type in
`types/index.d.ts`, add it to `hooks/adapters/index.ts`, and add its `<app>Token`, `<app>ProjectTokens` and
`<app>OwnerId` settings to `.claude-plugin/plugin.json`.

## Credits

relay is built on ideas and code from [Plagemes](https://github.com/plagemes)' **telegram-bridge** in
[claude-mods](https://github.com/Plagemes/claude-mods) (MIT): one reader per bot with a lease, inbox files with one
writer per file, reply routing by the sent message's id, the permission wait with a per-request id,
token scrubbing, and the in-memory Telegram its tests use. The files that copy or adapt their code say so at the top.
plugboard itself is built on claude-mods; see [CREDITS.md](../../CREDITS.md).

## Checks

```
claude plugin test mods/relay
claude plugin validate mods/relay
node scripts/sync-shared.mjs --check
```
