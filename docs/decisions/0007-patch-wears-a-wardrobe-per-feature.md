---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard), Codex (sketches), fresh reviewers scoring each round
informed: character-design-lead (the Claude session that builds onsamepage)
---

# Patch keeps one body and wears a different outfit for each feature

## Context and Problem Statement

Patch is the grandpa dragon (decision [0005](0005-patch-is-the-grandpa-dragon.md)). DJ, 2026-12-02: "make sure he has
different clothes… modern, not the same clothes every time… goggles or not goggles, different accessories… depending
on the plug-in… he is customizable." How do his clothes change per feature without him turning into a different
character?

## Decision Drivers

* He must stay recognisably the same dragon (glasses, stout belly, freckles, fang, mane, horns, wings, tail)
* Each feature's outfit must read at a glance, also at 96 px
* Clothes modern, not costume
* Orange is reserved for the lit jack (decision [0006](0006-website-look-daylight-storybook-calm.md))
* Outfits must be swappable later in animation

## Considered Options

* One fixed outfit (the approved cardigan and overalls) everywhere
* A fixed base plus three swappable layers per feature: a top, one head piece, one hand prop
* A whole new costume per feature

## Decision Outcome

Chosen option: "a fixed base plus three swappable layers", because it is the only option that keeps him the same
dragon and still says which feature he is helping with. It took four rounds, each scored by a reviewer who drew none
of them; round 4 met the reviewer's two conditions for "yes, lock it". DJ, 2026-12-02: "this is a good direction. I
really liked it."

| Feature | Head piece | Hand prop |
|---|---|---|
| everyday (home) | pencil behind the horn, with the approved cardigan and overalls | coiled patch cable |
| say-it-once | navy beanie | red string bow on a raised finger |
| onsamepage | over-ear headset with mic | one page with two matching speech bubbles |
| unfold | denim cap | card-file box of index cards |
| truescribe | bucket hat, pen in the band | fountain pen held like a baton |
| builder (not built yet) | safety goggles up, above his glasses | tape measure |

### Consequences

* Good, because a new feature only needs three new pieces, not a new character
* Good, because the head piece alone tells the features apart at 96 px
* Bad, because each piece must be drawn to fit the same body anchors, so the parts redraw (decision
  [0008](0008-patch-moves-as-layered-parts-in-remotion.md)) has to come first

### Confirmation

[docs/design/board/wardrobe.html](../design/board/wardrobe.html) shows the locked set and why rounds 1-3 failed; the
art is in [assets/patch/wardrobe/](../../assets/patch/wardrobe/).

## Pros and Cons of the Options

### One fixed outfit

* Good, because it is the simplest to draw and animate
* Bad, because it ignores DJ's ask: "not the same clothes every time"

### Fixed base plus three layers

* Good, because he stays the same dragon and each feature still reads
* Bad, because four of six props were paper cards in round 2; the rule "no two props of the same kind" was needed

### A whole new costume per feature

* Good, because each feature can look very different
* Bad, because round 1 showed the drift: the character came out slimmer, younger and without his glasses

## More Information

Assumption: the outfits read the same in motion as in a still; to be checked once the parts redraw moves.
