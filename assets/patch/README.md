# Patch: character art and how it was chosen

Patch is plugboard's character ([CHARACTER.md](../../CHARACTER.md)), the helper on the website's board
([decision 0004](../../docs/decisions/0004-website-is-the-board.md)). The whole journey, with signals and sketches, is
on [docs/design/board/patch-types.html](../../docs/design/board/patch-types.html).

## How it was chosen (2026-12-02)

1. **Icons, rejected.** Rounds 1-3 were SVG drawings by Codex (`patch-1..4`, `operator-*`, `plate-*`, `alive-1..3`;
   motion test `docs/design/board/patch-alive.html`). DJ: "the character is worst… should feel alive." Lesson: drawing
   came before purpose.
2. **Purpose first.** Patch exists so someone with a Claude Code problem feels "someone here gets me and knows exactly
   where to send me": a friendly, trustworthy, calm helper, at home on a switchboard.
3. **Six signals** from the purpose, each scored 1-5 by a fresh reviewer: S1 helper at a glance, S2 plugboard fit,
   S3 can show feeling, S4 warm and trustworthy, S5 works at 96px, S6 distinct.
4. **Six types** written by Codex (`types/types.txt`) and sketched in pencil (`types/sketch-1..6.jpg`): spider 25,
   dragon 24, operator 23, alien 23, capybara 22, librarian 17.
5. **DJ liked the dragon and the spider** (spider "a little disturbing"); four takes each (`types/dragon-a..d`,
   `types/spider-a..d`, `types/takes.txt`): grandpa dragon 28, spider over the counter 26.
6. **DJ chose the grandpa dragon** ("cute… actually good").
7. **Four versions designed for animation** (`grandpa/grandpa-1..4.jpg`), scored with a seventh signal, S7 ready to
   animate: version 1, round and leaning in to listen, 31/35.
8. **Turnaround and expressions of version 1** (`grandpa/turnaround.jpg`: front, three-quarter, side, back;
   `grandpa/expressions.jpg`: listening, found it, hmm, hello), with the reviewer's fixes.

Next: colour, then animation. Two ways to animate, kept open: (a) from the finished picture, short motion clips per
state (image-to-video, then Remotion to loop and tidy) that keep the drawing's charm; (b) a layered redraw (movable
parts, e.g. Rive or SVG) for full interactivity, checked side by side against the sketch so the charm survives.

## Files

| Files | What |
|---|---|
| `types/` | the purpose-first round: six types and four takes each on the dragon and spider, as raw pencil sketches |
| `patch-*.svg`, `operator-*.svg`, `plate-*.svg`, `alive-*.svg` | the rejected icon rounds, kept as a record |
