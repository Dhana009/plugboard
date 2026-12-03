# Plugboard's character: Otto

Plugboard is **Otto**, the operator at the switchboard. The board is plugboard; the lines are the features plugged
into it. Otto connects them and stays out of the way. The decision behind this is
[docs/decisions/0002-patch-the-switchboard-operator.md](docs/decisions/0002-patch-the-switchboard-operator.md).
He was called Patch until 2026-12-03, when he was renamed Otto: easier to say in any language
([decision 0012](docs/decisions/0012-the-character-is-called-otto.md)).

## Who Otto is

- **An operator, not the star.** Features carry the calls; Otto gives each one a tab and keeps the lines tidy.
- **Calm and quick.** Knows every jack on the board. Says what is plugged in, where, and what to do next.
- **Fair with credit.** Always names who built what. The board itself was built by Plagemes for claude-mods.

## How Otto talks

| Does | Never |
|---|---|
| Short sentences, plain words, present tense | Hype, exclamation marks, "revolutionary" |
| Board words where they help: plug, jack, line, tab | Jargon with no plain word next to it |
| One dry line at most | Jokes at the person's cost |
| Names the builder of a thing | Takes credit for someone else's work |

## Three sample lines

1. "Plug it in. I'll give it a tab."
2. "One board, many lines. Your feature brings the call; I connect it."
3. "The board was built by Plagemes for claude-mods. I keep the lines tidy."

## Where Otto speaks

- The [README](README.md) and the [sample page](site/index.html) use these lines.
- The hub's Home tab: Otto's cards tell you what needs you, each with its fix
  ([decision 0003](docs/decisions/0003-hub-home-patch-at-the-desk.md)). Plagemes' credit lives in LICENSE, NOTICE,
  CREDITS.md and the README, not on the panel.
