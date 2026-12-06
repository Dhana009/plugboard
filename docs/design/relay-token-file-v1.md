# relay token file: bots.env

Written 2026-12-06. Status: v1 built (relay 0.4.2); v1.1 built (relay 0.4.3). The contract for relay's bot-token file; the code that reads it is `mods/relay/hooks/tokenFile.ts`, and the setup steps that make and use it are in [relay-inbox-setup-v1.md](relay-inbox-setup-v1.md). This contract is only ever added to: each version keeps every promise the one before made.

## Context and scope

**Terms.** *plugboard* is this repository, a collection of mods for Claude Code. *relay* is its mod in `mods/relay/` that sends Claude Code moments to the owner's phone (*notices*) and collects what the owner sends their Telegram bots (the *inbox*). *DJ* is plugboard's owner and the person who decides; his words are quoted as written. *The plugin options* are relay's settings saved with `/plugin configure relay@plugboard` or `/config`: `telegramToken` (the default bot), `telegramProjectTokens` (a bot per project folder), `telegramInboxTokens` (bots used only as inboxes) and `telegramOwnerId` (the owner's Telegram id).

**The problem (v1).** A bot token had to be saved in a hidden plugin-options screen that a new person could not find. DJ's design ([the request](relay-token-file-request.md)): "If you want the user to update the file in a particular path, you tell where you have to update that. Why are we complicating? ... The user should update that. So the agent picks it up."

**The problem (v1.1).** DJ, 2026-12-06: "The user brings a token for setting up. They upload the file, they upload it in ENV. That's all, right? They have given you the token, and you configure everything, right? Unnecessarily irritating setup. Let's simplify everything." What happened: with a new bot in `bots.env`, `/relay inbox search-once` said ready, but `/relay test` said "No token is set: run /relay setup", because notices read only `telegramToken` and `telegramProjectTokens`. The person had to put the same token in a second place.

**Assumptions:**
- Assumption: a person who puts exactly one bot in the file wants notices from it too; a person with several bots can mark one, and the first one is a fair default until they do.
- Assumption: no v1 file has a comment after a token on the same line, since v1 named such a line as bad and skipped it; so a trailing marker changes no existing file's meaning.

## Goals and non-goals

Goals: `bots.env` is the one place a person puts a bot token, for receiving and for sending; `/relay test` works right after `/relay inbox` with no other step; one owner id for both; no token ever printed.
Non-goals: removing the plugin options (they stay and still win); apps other than Telegram; changing how the inbox collects.

## The design

### v1 (relay 0.4.2): the file relay reads

1. **Where.** `~/.claude/plugboard/relay/bots.env` (relay's own folder; on Windows under `USERPROFILE` when `HOME` is not set).
2. **Lines.** One line per bot, `@bot_name=token`. A line starting with `#` is ignored; a bare token on its own line is accepted; the label before `=` is for the person (the bot's real name comes from Telegram). A line that is not a token is named by its number and never quoted, and the good lines still work.
3. **Made, never overwritten.** `/relay inbox new` (and `/relay inbox` with no working token) makes the file when it is missing: comments only, no token, chmod 600 on Mac and Linux. Once it exists relay never writes to it.
4. **Read every time.** The file is read at session start and again by `/relay inbox`, so a token added later is found at once.
5. **Joined with the options.** Its tokens are joined with `telegramInboxTokens` (de-duplicated): a bot is an inbox candidate if either holds its token.
6. **Never printed.** A bot is named by its @username. No command, log, message or file relay writes holds a token (relay's mask list holds every token in the file).

### v1.1 (relay 0.4.3): notices go out through the file too

Every v1 promise stands. Added:

7. **The file is enough to send.** When no `telegramToken` or `telegramProjectTokens` option applies to a session, its notices (every kind, Claude Code's own moments, `/relay test`, and the bot's answers in the chat) go out through a bot from `bots.env`. Options that apply still win: nothing that worked before changes.
8. **Which bot sends.** One bot in the file: that one. Several: the line marked with a trailing `# notices` comment, for example `@my_bot=123456:ABC...  # notices` (a space, then `#`, then the word `notices`). Several and none marked: the first bot in the file. Several marked: the first marked counts, and `/relay status` names the extra marks by line number.
9. **Said where the person looks.** `/relay status` has a line `sends notices: @bot (bots.env)` (or `(telegramToken)`, or the project folder). `/relay inbox` and `/relay setup` end with which bot receives and which bot sends.
10. **One owner id.** Notices go to `telegramOwnerId`, the id `/relay inbox` saves. In the session where it was saved, the new id is used at once, so `/relay test` works right after `/relay inbox` with no restart.
11. **Read by each command.** `/relay setup`, `/relay status`, `/relay test` and `/relay inbox` read the file again (v1 promise 4, widened), so a bot added or a marker moved is used without a restart.
12. **The same refusals.** With no bot in the file and no option set, `/relay test` answers as before: "No token is set: run /relay setup."
13. **Collect runs send nothing.** The scheduled `/relay collect` run still sends no notice; it only reads inbox bots, as in v1.

## Alternatives considered

- **The file sends, options win (chosen).** Good: one place for a token; every setup that worked keeps working. Bad: two places can hold tokens, so `/relay status` must say which bot sends; it does.
- **Copy the file's token into `telegramToken` during `/relay inbox`.** Good: no new reading path. Bad: relay would write a token into settings, breaking v1's promise that relay only reads tokens; and a session already open would not see it until restart.
- **Ask which bot sends during `/relay inbox`.** Good: explicit. Bad: one more question for the common case of one bot, and the answer lives outside the file the person edits. The marker keeps the choice in the same file, beside the token.
- **Use the first bot always, no marker.** Good: least to learn. Bad: reordering lines is the only way to pick, which a person will not guess. The marker is one word and optional.

## Cross-cutting concerns

- **Secrets:** no new place holds a token; the file's tokens were already on relay's mask list. The marker is a comment and is never quoted either.
- **Files written:** none new. relay still never writes to `bots.env` once it exists.
- **Privacy:** notices go only to `telegramOwnerId`, as before; with no owner id nothing is sent.
- **Observability:** `/relay status`, `/relay setup` and `/relay inbox` name the sending bot by its @username and where its token comes from.
- **Testing** (`mods/relay/tests/setup.test.ts`), one test per harm: an outgoing notice with only bots.env set goes out on that bot; options still win; two bots, the notices bot marked; no bots and no options, the same clear refusal as today; `/relay inbox` then `/relay test` in one session reaches the saved owner id.
- **Platforms:** no new path, process or file; CI green on Mac, Linux and Windows before done.
