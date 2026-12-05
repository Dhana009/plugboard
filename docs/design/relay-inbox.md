# relay: an inbox for every plugin's bot

Who reads this: plugboard's owner, before relay is changed. Written 2026-12-05 by the second-nature session, at DJ's
request. Status: request; DJ agreed the list (2026-12-05: "yes, write it up for the plugboard owner"). The design and
the build are plugboard's.

## The need (DJ's words, 2026-12-05)

> "if people build their own bots, right, they will be talking to them, sharing them some feedback, or this will be a
> day-to-day exercise… where they're reacting… what should be the common functionality of the plugboard so that we get
> the same function so that if today second nature built it, tomorrow, someone has to build it. I don't want all these
> things"

> "it should be a common functionality to the adapter itself so that by default, everybody can use it"

In short: receiving what a person sends to a bot, and reacting back, is relay's job. No plugin writes Telegram code.

## Why now

second-nature built its own receiving because relay cannot receive files (`second-nature/plugin/shares/`:
`telegram.py` 86 lines, `collect.py` 268 lines, a Mac-only launchd timer). Its plan said "Built on the Telegram Bridge
(plugboard's relay mod) once it is ready", but the gap was never raised to DJ; the stopgap became the build. The next
plugin with a bot would do the same.

There is also a hard reason for one owner per bot: Telegram gives a bot's updates to one `getUpdates` reader only; a
second reader gets `409 Conflict` (Bot API, getUpdates). So relay and a plugin can never both read the same bot.

## What relay has today (kept as is)

| Part | What it does | Where |
|---|---|---|
| Setup | token in secure storage, `/relay setup` lists ids, `/relay test`, one bot per project (`telegramProjectTokens`) | README "Set up a bot" |
| Sending | a plugin's `hubNotify` goes out as permission, blocked, question, done or notice; buttons; `away` | README "The contract" |
| Feedback on its own messages | a reply, a 👍/👎 tap, an emoji or a 📝 note on a relay message, saved to `feedback/<bot>.jsonl` | README "Feedback" |

What it does not do: `parseUpdates` keeps only `text` or `caption`, so a voice note, photo, video or file is
dropped; a message that replies to nothing is not kept ("the bot asks you to reply to one of its messages"); relay
never puts a reaction on a message; it polls only inside a Claude Code session that holds the lease.

## What is new (the request)

1. **Receive everything** sent to a bot by its owner: text, link, voice note, audio, photo, video, video note, file.
   Each becomes one item, its file downloaded beside it. Nothing is deleted or overwritten.
2. **An inbox per bot.** A bot can be marked as an inbox (a setting per bot); its messages that reply to nothing are
   then kept as items instead of answered with "reply to one of my messages". The plugin that owns the bot reads them.
3. **React back.** A plugin may put one emoji on an item's message (`setMessageReaction`); a per-bot default (for
   example ✓ on every saved item) is a setting, off by default.
4. **Keep things together.** An item that replies to an earlier item, or a voice note within N minutes of a link, names
   that item (`about`). N is a setting.
5. **Collect with no chat open**, on Mac, Linux and Windows (plugboard's rule: no dependency on one system), at a set
   interval. Inside a session the lease poll goes on as today; outside one, a small job does the same reading, with
   the same lease so the two never read at once.
6. **Nothing lost while the computer is off (optional).** Telegram keeps a bot's waiting updates for at most 24 hours
   (Bot API, getUpdates). An optional cloud helper takes the updates by webhook and holds them until relay collects.
   Off by default; on means the person sets up their own helper.
7. **Files too big for Telegram's download** (getFile refuses files over 20 MB) are kept as an item without the file,
   with the reason. A short outage never loses a file: a failed download is retried until a give-up time.

Not in it: what a plugin does with an item (second-nature turns voice into text and talks it over in `/unpack`);
voice-to-text itself (may be proposed as common later, separately).

## The contract: inbox v1 (what a plugin can rely on)

A plugin names a bot it owns; relay gives it three things. Fields may be added later; none is removed or changed.

- **`notify`**: `hubNotify`, as today.
- **`inbox`**: the items of its bot, oldest first, after a mark the plugin keeps. On disk, one folder per item,
  `~/.claude/plugboard/relay/inbox/<bot>/<yyyy-mm-dd>/<item id>/`, with `item.json` written once:

  ```json
  {"v": 1, "id": "u:812345", "date": "2026-12-05T18:02:11+05:30", "kind": "voice",
   "text": "", "links": [], "file": "voice.oga", "file_error": null,
   "about": "u:812344", "reply_to": "1234",
   "telegram": {"message_id": "1235", "chat_id": "5512345678", "from_id": "5512345678"}}
  ```

  `kind` is one of `text`, `link`, `voice`, `audio`, `photo`, `video`, `document`, `other`.
  A plugin adds its own files in the item's folder (second-nature writes `said.txt`, `prep.md`); relay never touches
  them.
- **`react`**: one emoji on one item's message.

Tested like the sending contract: a contract test file, row by row, that a later relay runs unchanged.

## How second-nature moves over

1. relay ships inbox v1 (items 1 to 5 at least).
2. DJ's second-nature bot (`@dj_second_nature_memory_bot`) is marked an inbox in relay; second-nature's collector stops
   reading Telegram (one reader per bot).
3. second-nature reads relay's inbox and keeps its own jobs (voice to text, preparing shares, `/unpack`). Its
   `telegram.py`, the Telegram part of `collect.py` and its launchd timer are deleted. Its 15 trial items and later
   ones stay where they are; nothing is re-collected.

## Open, for plugboard's owner

1. Where the background collector lives (a hub job, or relay's own), and how it shares the lease.
2. Whether an inbox bot can also receive relay's notices, or inbox bots and notice bots stay apart.
3. The default reaction emoji, and whether it is per bot or per plugin.

## Sources

- relay today: `mods/relay/hooks/adapters/telegram.ts` (`ALLOWED_UPDATES`, `parseUpdates`), `mods/relay/README.md`.
- second-nature's version: `plugin/shares/collect.py` (`save_message`, `_reason_of`, `_react`), `plugin/shares/items.py`.
- Telegram Bot API: getUpdates (one reader, 24-hour hold), getFile (20 MB), setMessageReaction.
