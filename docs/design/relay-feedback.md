# relay: save feedback on a message

Who reads this: DJ, before relay is changed. Last checked: 2026-12-04 02:08 IST. Status: draft for DJ's approval.

## The need (DJ's words, 2026-12-04)

> "it doesn't have to receive anything; we just give some feedback. The feedback has to be saved. That's all."
> "Later we will review it, and later when we are doing we just review it."

Example: research sends 5 messages; DJ likes one, writes a note on another, dislikes a third. Each mark must stay
tied to its message, saved on the Mac, and be read later when the work is reviewed. Nobody is told at the moment.

## What relay does (the whole feature)

1. For every message relay sends, it keeps what DJ does to that message on Telegram:
   - **a note**: a Telegram Reply to that message, its text;
   - **a tap**: a button under the message, its label;
   - **a reaction**: an emoji put on the message (only if Telegram delivers it in a one-to-one chat: see Open 2).
2. Each one is saved as one line in a file on the Mac, with the message it belongs to.
3. Nothing is sent anywhere, no session is woken, no prompt is made from it.

## The contract (what a plugin can use)

- **Send with buttons (optional):** a plugin sending a notice through the hub may name up to 4 button labels
  (for example `👍`, `👎`). Without labels the message has no buttons; a note or reaction still works.
- **A tag (optional):** a plugin may give its message a tag (for example `research-2026-12-04`), so it can find
  that message's feedback later.
- **Read the file:** `feedback.jsonl` in relay's folder. One line per mark:
  `{ at, tag, source, project, session, messageId, message (first 200 chars), kind: note|tap|reaction, value }`.
  Anyone (DJ, an agent, a plugin) reads it when reviewing. relay never deletes it.

## Settings (one place, relay's /config)

| Setting | What | Default |
|---|---|---|
| `feedback` | Save notes, taps and reactions on relay's messages | on |

## Not in it

No feedback screens, no summaries, no sending feedback on, no pins (Telegram does not tell a bot about pins),
no Allow/Deny (removed: answered at the keyboard).

## Checks (each one testable)

1. A reply to a relay message adds one `note` line with that message's id, tag and the reply text.
2. A tap on a button adds one `tap` line with the label; the button stays, so DJ can change his mind (a later
   tap adds a new line; the newest line counts).
3. A message from anyone but the owner adds nothing.
4. Saving a mark sends nothing to any session and makes no prompt.
5. Tokens and secrets are masked in the saved message text, as in every relay file.

## Open (for DJ)

1. **Settled (DJ, 2026-12-04): save only.** A reply is never sent to Claude at once; Claude reads it later.
   "it doesn't have to be instant." His example: a review agent sends 10 articles a day; he likes 2 or 3, dislikes
   some, writes "this is not good" on others, all from Telegram, no computer. Configurable: used only by whoever
   needs it.
2. **Settled by a live test (2026-12-04, 02:13 to 02:14): reactions do arrive in a one-to-one chat** when
   `message_reaction` is in `allowed_updates` (DJ put ❤ on an article; the bot received it, with the message id).
   Also seen: 👍 and 👎 taps, and two notes written through a "📝 Note" button that opens the text box already tied to
   the article (Telegram's `force_reply`). Each arrived and was saved. Test script: a throwaway in the session's
   scratchpad, not relay code.

## Sources

- Telegram Bot API, `message_reaction` updates and `allowed_updates`: https://core.telegram.org/bots/api
- relay today: mods/relay/README.md ("Replies and permissions").
