---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard), Codex (types and sketches), fresh reviewers scoring sketches
informed: character-design-lead (the Claude session that builds onsamepage)
---

# Patch, plugboard's character, is the grandpa dragon

## Context and Problem Statement

The website is the board (decision [0004](0004-website-is-the-board.md)), with Patch, plugboard's operator
([CHARACTER.md](../../CHARACTER.md)), helping each visitor. Three rounds of icon-like drawings were rejected (DJ: "the
character is worst… should feel alive"). What does Patch look like, so that a visitor feels "someone here gets me and
knows exactly where to send me", and so that he can be animated?

## Decision Drivers

* The purpose: a friendly, trustworthy, calm helper who listens and plugs you into the right feature
* Seven signals, each scored 1-5 by a reviewer who did not draw the sketch: S1 helper at a glance, S2 plugboard fit,
  S3 can show feeling, S4 warm and trustworthy, S5 works at 96px, S6 distinct, S7 ready to animate
* DJ's taste: cute, alive, out of the box but not random parts stuck on objects
* Animation matters: he must move (blink, nod, smile, "hmm")

## Considered Options

* Grandpa dragon (a retired dragon foreman in a cardigan and reading glasses)
* Jumping spider operator, peeking over the counter
* Cartoon switchboard operator (a person)
* Alien interpreter
* Capybara repair technician
* Neighbourhood librarian

## Decision Outcome

Chosen option: "Grandpa dragon", because it is the only take strong on every signal (28/30 on six signals; version 1,
designed for animation, 31/35 on seven) and DJ chose it: "it is cute. That cuteness is there… This is actually good."
The design is version 1 (round, leaning in to listen), with its turnaround and four expressions.

### Consequences

* Good, because the character has a turnaround (front, three-quarter, side, back) and the four faces the board needs
  (listening, found it, hmm, hello), so colour and animation start from a fixed design
* Bad, because the sketches are flat pictures: moving him needs either motion clips made from the finished picture
  (image-to-video, then Remotion) or a layered redraw; the second can lose the charm, so it is checked side by side
  against the sketch before any animation work, and clips come first
* Bad, because a dragon has claws and teeth; the design keeps them soft (round shapes, a soft fang)

### Confirmation

[docs/design/board/patch-types.html](../design/board/patch-types.html) shows every round, sketch and score;
[assets/patch/README.md](../../assets/patch/README.md) records each step; the chosen design is
`assets/patch/grandpa/grandpa-1.jpg`, `turnaround.jpg` and `expressions.jpg`.

## Pros and Cons of the Options

### Grandpa dragon

* Good, because warm, cute and trustworthy; looks straight at the visitor
* Good, because his face reads at 96px and can show feeling
* Neutral, because a dragon is a familiar fantasy type; the cardigan, glasses and pencil make him distinct

### Jumping spider operator

* Good, because the most at home on the board (perched on it, legs guiding cables), and the take peeking over the
  counter hid the legs: the reviewer wrote "the creepiness is gone" (26/30)
* Bad, because DJ found the first spider sketch "a little disturbing", and some visitors fear any spider; the
  over-the-counter take's own weakness is that it "may read as a generic fuzzball"

### Cartoon switchboard operator

* Good, because "operator" reads at once
* Bad, because the sly side-glance read as scheming; less distinct

### Alien interpreter

* Good, because it has the widest range of feeling and turns the board toward the visitor (23/30)
* Bad, because it reads as a Muppet look-alike (S6 distinct 2)

### Capybara repair technician

* Good, because it is calm and reads well at 96px (S5 5)
* Bad, because it faces the bench, not the visitor, and capybaras are an overused internet trend (22/30)

### Neighbourhood librarian

* Good, because she is warm and approachable (S4 4)
* Bad, because the board is only background and she is lost at 96px (17/30)

## More Information

**Assumptions:**

- Assumption: the sketches were made with Codex's image tool from plugboard-lead's briefs; the final art and its
  colour will be made the same way, so the look stays consistent with the turnaround.
- Assumption: motion clips made from the finished picture keep the charm well enough for the website; checked when
  the first clip exists.
