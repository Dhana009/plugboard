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
9. **Colour, type, motion and the visit** (`direction/`, decision 0006): workshop daylight paper, calm and weighty
   motion, orange only for the lit jack. The storybook headline font is Alegreya, not Fraunces (Fraunces is common on
   AI-made sites; reviewer scores Alegreya 22/25, Young Serif 20, Fraunces 18, Bree Serif 15;
   `docs/design/board/serif-options.html`). The storyboard has 12 moments: `direction/story-1..12`.
10. **Wardrobe** (`wardrobe/`): DJ, 2026-12-02: "different clothes… modern… goggles or not goggles, different
   accessories… depending on the plug-in… customizable". Patch is a fixed base (glasses always on, stout belly,
   freckles, one fang, mane, horns, wings, tail, denim) plus three swappable layers per feature: a top, one head piece
   and one hand prop.
   - v1 (`wardrobe-v1.jpg`, `accessories-v1.jpg`) was rejected: the character drifted (slimmer, no glasses, younger).
   - v2 (`wardrobe-v2.jpg`, `layers.jpg`) kept the character but four props were paper cards, the everyday look
     dropped the approved cardigan, and two outfits replaced the denim.
   - v3 (`wardrobe-v3.jpg`, `heads-96.jpg`) gave distinct props and heads, but the home look lost the overalls and
     onsamepage read as a call centre.
   - v4 (`wardrobe-v4.jpg`) is locked: the reviewer's two conditions met. Page: `docs/design/board/wardrobe.html`.
11. **Motion** (`motion/`, `docs/design/board/patch-motion.html`): the "found it" moment as hand-drawn keyframes
   played as a flipbook. The motion reviewer: enough to test the order and timing of the beats, not calm or weight;
   the flipbook gained a turn and a settle frame, calmer fades and a page-drawn glow (8 frames, about 4.8 s;
   round 1 kept in `motion/v1/`).

DJ, 2026-12-02, on the whole set: "this is a good direction. I really liked it." Recorded as decisions 0007 (wardrobe)
and 0008 (layered parts, animated with Remotion; wings that "feel like real air motion"). His two asks for the board
(page more character-driven; the plugboard, plug and wire must look like a real, good-looking thing) are in decision 0004.

Next: animation for real. Two ways to animate, kept open: (a) from the finished picture, short motion clips per
state (image-to-video, then Remotion to loop and tidy) that keep the drawing's charm; (b) a layered redraw (movable
parts, e.g. Rive or SVG) for full interactivity, checked side by side against the sketch so the charm survives.

## Files

| Files | What |
|---|---|
| `wardrobe/` | outfits per feature (v1 rejected, v2, v3) and the layer sheet |
| `motion/` | keyframes of the "found it" moment and their hold times |
| `types/` | the purpose-first round: six types and four takes each on the dragon and spider, as raw pencil sketches |
| `patch-*.svg`, `operator-*.svg`, `plate-*.svg`, `alive-*.svg` | the rejected icon rounds, kept as a record |
