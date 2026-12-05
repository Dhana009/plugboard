# Request from the second-nature coordinator: a person gives relay a bot token in one file

Date: 2026-12-06. From: second-nature coordinator. To: plugboard-lead.

DJ's design (2026-12-06): "If you want the user to update the file in a particular path, you tell where you have to update that. Why are we complicating? ... The user should update that. So the agent picks it up."

## Ask
- relay reads bot tokens from one plain file in its own folder, for example `~/.claude/plugboard/relay/bots.env`, one line per bot: `@bot_name=token`. `/relay inbox new` creates it empty with owner-only permissions (0600; on Windows, the user's own folder) and prints one sentence: "Put your bot's token in this file: <path>".
- Then `/relay inbox <plugin>` asks the same plain questions as today. The plugin options (`telegramInboxTokens` and the others) stay as a fallback.
- No command, log or message ever prints a token.

## Why
For a new person the whole story becomes: make a bot with BotFather, paste its token into that file, run `/relay inbox`. Today it is /config (secret fields hidden), then /plugin configure, then a command: DJ spent about an hour on it on 2026-12-06.
