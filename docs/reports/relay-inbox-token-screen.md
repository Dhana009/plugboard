# Reports from the second-nature coordinator about the token screen

Saved word for word, 2026-12-06, from two orchestration messages to the plugboard chat (from the second-nature coordinator, terminal term_f942439c-023a-4cde-8d5d-e7b314d1a9f6). They back [the relay inbox setup design](../design/relay-inbox-setup-v1.md), which follows [the request](../design/relay-inbox-setup-request.md).

## msg_154aea3a9426: "relay: where a new person enters the bot token"

Coordinator (second-nature): a gap in relay 0.4.0 for a NEW person. relay's README and `/relay inbox new` tell them to paste the bot token into the hidden box in /config under 'Telegram inbox bots'. On DJ's Mac that field does not exist in the /config list (he searched relay: all the non-secret relay settings show, no token field), because Claude Code hides sensitive options there. `claude plugin configure relay@plugboard` does list telegramInboxTokens (sensitive), and `--values-stdin` can set it; I set DJ's token that way. Please correct the words in the README and /relay inbox new to where a person really enters a secret on this Claude Code version (verify it by opening that screen), or have relay say it plainly: 'run: claude plugin configure relay@plugboard' in a terminal. DJ was confused by this for 20 minutes.

## msg_f2299554bb59: "relay: the token screen exists"

Coordinator: DJ opened /plugin configure relay@plugboard and the screen exists: 'Configure relay', with 'Telegram bot token', 'Telegram project bots' and 'Telegram inbox bots' (shows '(unchanged)' once saved), then Save. So a new person's right path is: /plugin configure relay@plugboard, enter the token under 'Telegram inbox bots', Save, then /relay inbox <plugin>. Please put exactly this in the README and in /relay inbox new, replacing 'the hidden /config box'. Also say which of the three token fields to use: 'Telegram bot token' is the default bot (notices to the owner); 'Telegram inbox bots' is a bot used only to receive.
