---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard), Codex (sketches), fresh reviewers scoring each round
informed: character-design-lead (the Claude session that builds onsamepage)
---

# Patch moves as a layered character, animated with Remotion

## Context and Problem Statement

A raw flipbook of eight drawn keyframes ([docs/design/board/patch-motion.html](../design/board/patch-motion.html))
proved the order and timing of his "found it" moment. The motion reviewer: it tests the beats, "not calm or weight",
because frames dissolve instead of moving. DJ, 2026-12-02: "we need a real animation… where the wings have to feel like
real air motion, which we have to build [with] remotion." How is Patch built so he moves for real and still swaps
outfits (decision [0007](0007-patch-wears-a-wardrobe-per-feature.md))?

## Decision Drivers

* Real, smooth motion: a nod, a reach, a cable that settles, wings that move like they push air
* The same parts must carry every outfit
* The look must stay the hand-drawn grandpa that DJ approved

## Considered Options

* Drawn keyframes played as a flipbook
* Video clips generated from the drawings (image-to-video)
* Patch redrawn as separate layered parts with anchors and pivots, animated in Remotion

## Decision Outcome

Chosen option: "layered parts animated in Remotion", because only moving parts give smooth, weighted motion and let
outfits swap on the same body, and DJ named it: "we have to build remotion. Yes, that's a direction."

### Consequences

* Good, because each part (head, arms, wings, tail, cable, each outfit piece) moves and swaps on its own
* Good, because Remotion is code, so the motion is versioned, reviewed and rendered the same every time
* Bad, because the parts must be redrawn and checked against the sketch, or the charm is lost

### Confirmation

The parts sheet (every part separate, with anchor and pivot points and a draw order) is checked side by side
against [assets/patch/grandpa/turnaround.jpg](../../assets/patch/grandpa/turnaround.jpg); the first Remotion clip is
the "found it" moment, compared with the flipbook's timing.

## Pros and Cons of the Options

### Flipbook of keyframes

* Good, because it is quick and tests the beats (about 4.8 s, eight frames)
* Bad, because poses dissolve into each other; no weight, no air under the wings

### Image-to-video clips

* Good, because a clip can look rich straight from one drawing
* Bad, because each clip is a fixed video: outfits cannot swap, and the tool needs a login per use

### Layered parts in Remotion

* Good, because smooth, real motion and outfit swaps on one rig
* Bad, because it is the most work up front: a full parts redraw and a rig

## More Information

The motion stays "calm and weighty" (decision [0006](0006-website-look-daylight-storybook-calm.md)): wings with a slow
downstroke and a soft follow-through, never a buzz.

**Assumptions:**

- Assumption: a pencil-textured drawing can be cut into parts and moved without looking like a paper puppet; the
  first Remotion clip checks this against the flipbook.
- Assumption: the website can play the motion live (Remotion's player in the page), not only as rendered video; if it
  cannot, the board shows short rendered clips per moment.
