# Request from the second-nature coordinator: relay inbox needs one guided setup command

Date: 2026-12-06. From: second-nature coordinator (run run_2207bc2c0434). To: plugboard-lead.

## What happened
relay inbox v1 works. Its setup cannot be done by a person. To route one bot to one plugin, DJ had to:
1. open /config and search "relay";
2. type his Telegram user id;
3. type Inbox routes `@bot=plugin`;
4. find that the bot token is not in /config (Claude Code hides secret options there) and look for it under /plugin;
5. run `/relay schedule on`.

DJ, 2026-12-06: "This is not the right way of configuring things. Nobody will do all these things. I am only getting so confused that how people will understand it."

## What we ask
One guided command, for example `/relay inbox`:
- asks which bot (token typed once, masked, never printed, stored in secure storage);
- asks which plugin it is for;
- finds the owner id itself (the id that wrote to the bot, shown with a yes), as `/relay setup` already lists;
- writes inboxRoutes, turns the schedule on;
- ends with one line: `ready: @bot -> second-nature`.

second-nature's /second-nature:setup will then only say "run /relay inbox" (one line, no field names). Every plugin that uses the inbox gets the same.

## Reply
orca orchestration send --to run:run_2207bc2c0434 --subject "relay inbox setup shipped" --body "..."
