# relay inbox: one guided setup command

Written 2026-12-06. Status: built (relay 0.4.2). Answers [the request](relay-inbox-setup-request.md) from the second-nature coordinator. The token step follows DJ's design in [the token-file request](relay-token-file-request.md); the coordinator's reports that led there are in [relay-inbox-token-screen.md](../reports/relay-inbox-token-screen.md).

## Context and scope

**Terms.** *plugboard* is this repository: a collection of mods for Claude Code, relay among them. *DJ* is plugboard's owner and the person who decides; his words are quoted as written. *second-nature* is DJ's memory plugin; it asks relay to collect what he sends his Telegram bot. *The coordinator* is the Claude session that works on second-nature; it sends this project its requests and reports. *relay* is the plugboard mod in `mods/relay/` that sends Claude Code moments to a phone and, as an *inbox*, collects what the owner sends their Telegram bots. A *plugin* (such as second-nature) asks relay to collect for it by writing `asks/<plugin>.json` (an "ask", `mods/relay/hooks/collector.ts`, `readAsks`). The *engine* is Claude Code's own mod interface (`mods/relay/.claude-plugin/types/claude-code/index.d.ts`). `/config` is its settings menu.

**The problem.** Inbox setup was 2 fields in /config (`telegramOwnerId`, `inboxRoutes`), the token on another screen (the request, step 4: it is not in /config), then `/relay schedule on`. DJ, quoted in the request: "This is not the right way of configuring things. Nobody will do all these things." Finding where the token goes cost him about 20 minutes (the coordinator's report) and about an hour in all (the token-file request).

**The ask.** One command, `/relay inbox`, that asks plain questions, does the rest, and ends with `ready: @bot -> plugin`. A plugin's setup then only says "run /relay inbox". The token is the one thing a person must supply, so DJ's rule for it is: put the token in one file, and relay reads it.

**Assumptions:**
- Assumption: `$.config.set` writes a plugin field where /config does; the running session does not see the new value (its own copy of the settings is read once, at start). So the command reads /config again (`$.config.list`) before it merges, and a session already open reads the new setup at its next start; the scheduled job, a new process, reads it at once. Not yet proven in a live session: the tests use the engine's test kit.
- Assumption: Telegram holds an update for about 24 hours (not yet sourced), so the id question only sees recent messages.

## Goals and non-goals

Goals: one command; no settings field named to the person; safe to run again (it resumes); the token never printed or logged and never typed in the chat.
Non-goals: changing how the inbox collects; apps other than Telegram; choosing the owner id for the person.

## The design

`/relay inbox [plugin]`, each step skipped when already known:
1. **Which bot?** The bots relay holds a working token for (name from the bot's own getMe), plus "a new bot". Not asked when `/relay inbox <plugin>` names a plugin already routed to exactly one of them: that bot is used.
2. **The token.** The rule: the person puts the token in `bots.env`, nothing else. relay reads tokens from two places and joins them (de-duplicated): the file, and the plugin option `telegramInboxTokens` (kept as a fallback, so earlier setups keep working); no source wins, a bot is used if either holds its token. With no working token (a new bot), `/relay inbox` makes `bots.env` if missing and prints five short lines: the file's path, the one line to add (`@your_bot_username=<the token>`), a pointer to @BotFather for a token, any bad line found in the file, and a note for Claude not to ask for the token in chat. `/relay inbox new` prints the same on request. The file is re-read on every run, so a token added later is found at once.
3. **Which plugin?** Plugins with an ask and in no route for this bot; `/relay inbox <plugin>` skips the question.
4. **Your Telegram id:** the same look `/relay setup` makes: one `getUpdates` call with no offset and no wait (`adapter.updates`, `learn` in `register.tsx`). A writer counts once per id, only in a private chat, the last five kept. One writer: "Is this you: <name> (<id>)?" yes or no. None: "send your bot any message, then run /relay inbox again." Several: pick one. relay never picks for the person. If an owner id is already set, the step is skipped and that id is kept.
5. **Writes:** a bot with no route gets `@bot=plugin`; a bot with routes gets the plugin added to its list (kept once; a `*` default already there stays, and the new plugin is never made the default); other bots' entries are untouched. Then the schedule is turned on (the code of `/relay schedule on`).
6. **Prints** `ready: @bot -> plugin` only when all of these hold: the token works, the owner id is set, the route is saved, the schedule job is written. Otherwise it prints the one thing still missing, in plain words with no field name.

**The file.** `~/.claude/plugboard/relay/bots.env` (relay's own folder). One line per bot, `@bot_name=token`; lines starting with # are ignored; a bare token line is accepted; the label is for the person (the bot's real name comes from Telegram). `/relay inbox new` makes it when missing: one comment line, no token, chmod 600 on Mac and Linux; on Windows it sits in the user's own folder. A bad line is named by its number and never quoted.

## Alternatives considered

The token cannot be typed in a command: the engine has no hidden text input for a mod. `$.ui.ask` (`index.d.ts`: "Asks the user `question` in the engine's own AskUserQuestion dialog") returns what is typed under "Other", and that dialog is a tool call the model sees. The rule against secrets in chat is DJ's standing instruction to his agents (a rule of his, recorded outside this repository, so no file here holds it): "Never ask DJ to paste a secret into chat; when one must be typed, he types it himself." The in-project line that carries it is relay's README, Setup, "Most important": the token "never goes in the chat".

- **A file the person edits (chosen, DJ's design, 2026-12-06).** Good: one place, one line, no menu to find; works the same on every system; easy to explain to Claude and to a new person. Bad: the file is plain text, protected only by the user's own permissions (see Cross-cutting concerns, Secrets).
- **The /plugin configure relay@plugboard screen (first built, now only the fallback).** Good: hidden box, Claude Code's secure storage. Bad: secret options are not in /config and the screen was hard for a new person to find; DJ spent the time quoted above on it.
- **Reuse stored tokens only, no new-bot step.** Good: least code. Bad: a person with no bot yet (the first-time case) cannot finish.
- **Type it in the dialog.** Good: one step. Bad: the token is on screen and in the transcript the model sees. Lost: breaks the rule above.
- **A separate terminal prompt, or a local web page.** Good: hidden typing or a friendly form. Bad: a session cannot start a prompt, and a page needs a local server holding a secret and a port to protect. Lost: more steps or more to attack than a file.
- **The command fails until the token is set.** Good: no state. Bad: the same extra step, shown as an error; the file approach does it with instructions.

## Cross-cutting concerns

- **Files written:** `bots.env` (made by `/relay inbox new` or by `/relay inbox` with no token; chmod 600; never overwritten once it exists); the settings `telegramOwnerId` and `inboxRoutes` through `$.config.set`; the scheduler job files `/relay schedule on` already writes (`jobPaths`). relay does not write a token anywhere: it only reads it. Never touched: the owner's other settings, other bots' routes, the collected items under `~/.claude/plugboard/relay/`, any project file, the contents of `bots.env` once the person has edited it.
- **Secrets:** tokens are read from a plain-text file. Trade-off, named: anyone who can read the user's files can read the token, where the plugin options sit in Claude Code's secure storage. Mitigations: chmod 600; the file is in relay's folder, never in a project; relay's mask list holds every token, so none appears in a message, log or file relay writes (a test); a bad line is named by number, never quoted; the owner-id check still limits who relay listens to. The person can revoke a token with @BotFather at any time.
- **Privacy:** personal data handled: the owner's Telegram id (saved once as `telegramOwnerId`, only after the person says yes); sender ids and display names from one `getUpdates` look (held in memory for the question, cut to 40 characters, shown only in the dialog; relay's poll file already keeps up to five ids and names for `/relay setup`, and this command adds none). Nothing is sent beyond Telegram's API (which the bot already talks to), this machine and the session. The question text reaches the session's model, so only the one name and id being confirmed are shown. Nothing is kept longer than before.
- **Untrusted text:** a sender's display name comes from Telegram. It is cut to 40 characters, flattened to one line (`oneLine`), shown only as quoted data inside the question (the model does see it), never put anywhere else in what relay sends the model, and never used in a file path.
- **Observability:** each step prints its result; a failure says what broke and what to do next (a rejected token says so, masked; an unreachable Telegram says so; a bad line in the file is named by number). Failures also go to the debug log, masked with `mask`. `/relay status` shows the finished result as before.
- **Cost:** no money is spent: a few Telegram Bot API calls (free); the scheduled job runs a small script that never lets its text reach the model as a prompt and caps a run at 0.05 USD (`mods/relay/README.md`, the paragraph "The job never lets its text reach the model as a prompt"; `mods/relay/hooks/schedule.ts`, `COMMAND_ARGS` with `--max-budget-usd`).
- **Re-running:** a second run never duplicates or drops a route, never asks what is already known, and sets no owner id without the person's yes (tests in `mods/relay/tests/setup.test.ts`).
- **Platforms:** Windows paths and the scheduler keep working; CI green on Mac, Linux and Windows before done.
