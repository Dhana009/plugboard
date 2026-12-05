# relay inbox: one guided setup command

Written 2026-12-06 01:26. Status: built on branch relay-inbox, under review; option 1 of the token step chosen by DJ (2026-12-06). Answers [the request](relay-inbox-setup-request.md) from the second-nature coordinator; its later reports on the token screen are in [relay-inbox-token-screen.md](../reports/relay-inbox-token-screen.md).

## Context and scope

**Terms.** *relay* is the plugboard mod in `mods/relay/` that sends Claude Code moments to a phone and, as an *inbox*, collects what the owner sends their Telegram bots. A *plugin* (such as second-nature) asks relay to collect for it by writing `asks/<plugin>.json` (an "ask", `mods/relay/hooks/collector.ts`, `readAsks`). The *engine* is Claude Code's own mod interface (`mods/relay/.claude-plugin/types/claude-code/index.d.ts`). `/config` is its settings menu.

**The problem.** Inbox setup today is 2 fields in /config (`telegramOwnerId`, `inboxRoutes`), the token on another screen (the request, step 4: it is not in /config), then `/relay schedule on`. DJ, quoted in the request: "This is not the right way of configuring things. Nobody will do all these things."

**The ask.** One command, `/relay inbox`, that asks plain questions, does the rest, and ends with `ready: @bot -> plugin`. A plugin's setup then only says "run /relay inbox".

**Assumptions:**
- Assumption: `$.config.set` writes a plugin field where /config does, a sensitive field to secure storage, and the running session does not see it (its own copy of the settings is read once, at start). So the command reads /config again (`$.config.list`) before it merges, and a session already open starts reading the new setup when it restarts; the scheduled job, a new process, reads it at once. Not yet proven in a live session: the tests use the engine's test kit.
- Assumption: bots already in relay's settings need no new token.

## Goals and non-goals

Goals: one command; no field name shown to the person; safe to run again (it resumes); the token never printed or logged.
Non-goals: changing how the inbox collects; apps other than Telegram; choosing the owner id for the person.

## The design

`/relay inbox [plugin]`, each step skipped when already known:
1. **Which bot?** Bots relay already holds a token for (name from the bot's own getMe), plus "a new bot". Not asked when `/relay inbox <plugin>` names a plugin already routed to exactly one of them: that bot is used.
2. **The token** (new bot only): relay says to type `/plugin configure relay@plugboard`, enter it under "Telegram inbox bots" and Save, then says to run `/relay inbox` again; the next run finds it and carries on. See Alternatives.
3. **Which plugin?** Plugins with an ask and in no route come first; `/relay inbox <plugin>` skips the question.
4. **Your Telegram id:** the same look `/relay setup` makes: one `getUpdates` call with no offset and no wait (`adapter.updates`, `learn` in `register.tsx`), which sees only what Telegram still holds (assumption: about 24 hours; not yet sourced). A writer counts once per id, only in a private chat, the last five kept. One writer: "Is this you: <id>, <name>?" yes or no. None: "Send your bot any message, then run /relay inbox again." Several: pick one. relay never picks for the person. If an owner id is already set, the step is skipped and that id is kept.
5. **Writes:** a bot with no route gets `@bot=plugin`; a bot with routes gets the plugin added to its list (kept once; a `*` default already there stays, and the new plugin is never made the default, so untagged messages keep going where they went); other bots' entries are untouched. Then the schedule is turned on (the code of `/relay schedule on`).
6. **Prints** `ready: @bot -> plugin` only when all of these hold: the token works, the owner id is set, the route is saved, the schedule job is written. Otherwise it prints the one thing still missing, in plain words with no field name.

## Alternatives considered

The token is where the request cannot be met as written (typed once, hidden). The engine has no hidden text input for a mod: `$.ui.ask` (`mods/relay/.claude-plugin/types/claude-code/index.d.ts`, "Asks the user `question` in the engine's own AskUserQuestion dialog") returns what is typed under "Other", and that dialog is a tool call the model sees. Only a `userConfig` field marked `"sensitive": true` (`mods/relay/.claude-plugin/plugin.json`, `telegramToken`) is hidden and kept in secure storage.

The rule against secrets in chat is DJ's, in second-nature's core rules, which load into every session (`python3 ~/personal/second-nature/plugin/memory/door.py core`): "Never ask DJ to paste a secret into chat; when one must be typed, he types it himself" (the quote is from the core text each session loads; its decision is 0032 in ~/personal/second-nature, docs/decisions). In this project the same line is relay's README, Setup step 2: the token goes in the settings box and "is stored in your secure storage, never in a project's files".

- **1 (chosen):** the command points to the /plugin configure screen and carries on when run again. Good: hidden, secure storage, uses what exists. Bad: one extra step, only for a brand-new bot.
- **2, reuse stored tokens only:** Good: the whole setup is one command with no token step; least code. Bad: a person with no bot yet (the usual first-time case) cannot finish, so it fails the request's own example. Lost because it only works after the hard part is done by hand.
- **3, type it in the dialog:** Good: one step. Bad: the token is on screen and in the transcript the model sees. Lost: breaks the rule above.
- **4, a separate terminal prompt:** Good: truly hidden typing. Bad: a session cannot start one, and the person would have to leave Claude Code and run a program by hand. Lost: more steps than option 1.
- **5, a local web page for the token:** Good: a friendly form. Bad: relay would need a local server holding a secret, and a port to protect; far more to build and to attack. Lost: cost and risk out of proportion.
- **6, the command fails until the token is set:** Good: no state to remember. Bad: the same extra step as option 1, but shown as an error. Lost: option 1 does the same with kind words.

## Cross-cutting concerns

- **Where the token is entered:** not in /config (Claude Code hides secret options there) but on the screen `/plugin configure relay@plugboard` ("Configure relay"; fields "Telegram bot token", "Telegram project bots", "Telegram inbox bots", Save), which the person opened on 2026-12-06 (the coordinator's report, saved word for word in [relay-inbox-token-screen.md](../reports/relay-inbox-token-screen.md)). "Telegram inbox bots" is for a bot that only receives; "Telegram bot token" is the bot that sends notices. The box hides what is typed.
- **Privacy:** personal data handled: the owner's Telegram id (saved once as relay's `telegramOwnerId` setting, only after the person says yes); sender ids and display names from one `getUpdates` look (held in memory for the question, cut to 40 characters, and shown only to the person in the dialog; relay's existing poll file already keeps up to five ids and names for `/relay setup`, and this command adds none). Nothing is sent beyond Telegram's API (which the bot already talks to), this machine and the session. The question text reaches the session's model, which is why only the one name and id being confirmed are shown. Nothing is kept longer than before; the saved id stays until the person changes it.

- **Files and settings written:** `inboxRoutes`, `telegramOwnerId`, the hidden token field (through `$.config.set`); the scheduler job files `/relay schedule on` already writes (`jobPaths`). Never touched: the owner's other settings, other bots' routes, the collected items under `~/.claude/plugboard/relay/`, any project file.
- **Untrusted text:** a sender's display name comes from Telegram. It is cut to 40 characters, flattened to one line (`oneLine`), shown only as data inside the `$.ui.ask` question (a tool call the model sees, so the model does see the name, as quoted text), never put anywhere else in what relay sends the model, and never used in a file path.
- **Observability:** each step prints its result; a failure prints what broke and what to do next (a rejected token says so, masked; an unreachable Telegram says so). Failures also go to the debug log, masked with `mask`. `/relay status` shows the finished result as it does today.
- **Cost:** no money is spent: a few Telegram Bot API calls (free); the scheduled job already runs a script that sends no prompt to the model.
- **Secrets:** the token never appears in any printed or logged line (a test).
- **Re-running:** a second run never duplicates or drops a route, and sets no owner id without the person's yes (tests).
- **Platforms:** Windows paths and the scheduler keep working; CI green on Mac, Linux and Windows before done.
