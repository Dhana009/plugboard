---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard), a fresh reviewer scoring each option
informed: character-design-lead (the Claude session that builds onsamepage)
---

# The website's look: daylight paper, storybook type, calm motion, and orange only for "lit"

## Context and Problem Statement

The website is the board (decision [0004](0004-website-is-the-board.md)) and Patch is the grandpa dragon (decision
[0005](0005-patch-is-the-grandpa-dragon.md)), drawn in a coloured children's-book pencil style. Which colours, fonts
and motion should the page use, so that a visitor feels "someone here gets me and knows exactly where to send me", and
the moment Patch finds the answer stands out?

## Decision Drivers

* The purpose: warm, trustworthy, calm, a little playful; clear and ready to act
* Fit with the pencil-sketch grandpa
* Readability: text and the call to act meet WCAG AA contrast
* The "found it" moment (a lit orange jack) must be the clearest thing on the screen

## Considered Options

* Colour: night switchboard, workshop daylight, vintage telephone exchange
* Type: storybook (Fraunces + Nunito Sans), switchboard labels (IBM Plex Sans + Mono), sketchbook (Caveat + Source Serif 4)
* Motion: calm and weighty, springy and playful, hand-drawn
* Storybook headline font, weighed after DJ agreed on storybook type: Fraunces, Alegreya, Young Serif, Bree Serif

## Decision Outcome

Chosen option: workshop daylight + storybook type (Caveat only in Patch's speech bubbles) + calm and weighty motion,
because each scored best on the purpose (18/20 each, from a reviewer who made none of them) and DJ agreed: "your
recommendation is correct… T1, M1. Okay, cool, agreed" (T1 is the storybook type and M1 the calm and weighty motion,
as labelled on [direction.html](../design/board/direction.html)), with the page on warm paper, "not white".

The reviewer's biggest risk, measured: plugboard's orange on cream is only 2.75:1, so the "found it" moment, orange
buttons and orange links all go soft. Fixed with four rules, shown on
[docs/design/board/jack-fix.html](../design/board/jack-fix.html):

1. Every jack sits in a dark ink ring; only the lit one glows orange (its core against the ink ring 4.75:1), with one
   slow warm pulse when Patch finds the answer.
2. Buttons are ink #2b2622 with cream text (13:1). Orange is never a button.
3. Small orange text is the deeper #a84a1a (5.0:1), only for links and labels about the lit feature.
4. The page is warm cream #f4efe6, not white; body text is ink (13:1).

The storybook headline font is Alegreya, not Fraunces. Fraunces is common on AI-made sites, so three less common
soft serifs were set in its place on [serif-options.html](../design/board/serif-options.html). A second reviewer, who
had made none of them, scored each 1-5 on five criteria (storybook feel, less common, legible at heading and small
sizes, pairs with Nunito Sans and Caveat, fits a kind and wise grandpa guide; per-criterion scores are on that page):
Alegreya 22/25, Young Serif 20, Fraunces 18, Bree Serif 15. Alegreya reads as a wise, kind storyteller, ships full
weights and italics for small labels, and stays clearly apart from Caveat. Body text stays Nunito Sans.

### Consequences

* Good, because orange means one thing, "lit", so the eye goes to the answer
* Good, because every text and button passes AA
* Bad, because Alegreya has a calligraphic edge that is slightly less round than Fraunces, so the page leans "wise"
  more than "cuddly"; Patch's drawing and Caveat bubbles carry the softness

### Confirmation

[docs/design/board/direction.html](../design/board/direction.html) holds the options and scores;
[jack-fix.html](../design/board/jack-fix.html) shows the before and after with each contrast ratio;
[serif-options.html](../design/board/serif-options.html) shows the four headline fonts side by side.

## Pros and Cons of the Options

### Workshop daylight

* Good, because the pencil art belongs on paper; calm and storybook (18/20)
* Bad, because the orange is soft on cream (fixed by the four rules)

### Night switchboard

* Good, because the orange jack glows best on dark (15/20)
* Bad, because the page feels cold

### Vintage telephone exchange

* Good, because the most distinct (14/20)
* Bad, because a terracotta Patch blends into the lit jack, so "plugged in" gets lost

### Storybook type

* Good, because a warm, readable serif matches the picture-book grandpa (18/20)
* Bad, because Fraunces is widely used; replaced by Alegreya (see Decision Outcome)

### Switchboard labels type

* Good, because clear (13/20)
* Bad, because cold and corporate

### Sketchbook type

* Good, because it matches the sketches (15/20)
* Bad, because handwriting is hard to read at length; kept only for Patch's bubbles

### Fraunces headline font

* Good, because it is warm and legible, and pairs well with Nunito Sans (18/25)
* Bad, because it is one of the most common fonts on AI-made sites, so the page looks generic (distinct 2/5)

### Alegreya headline font

* Good, because its calligraphic book face sounds like a wise, kind storyteller, and it has full weights and italics
  for small labels (22/25: legible 5/5, fits the grandpa 5/5)
* Bad, because it is a little less round than Fraunces, so the page leans "wise" more than "cuddly"

### Young Serif headline font

* Good, because it is the warmest and roundest of the four (storybook 5/5, 20/25)
* Bad, because it comes in one heavy weight only, so small sizes and labels suffer (legible 3/5)

### Bree Serif headline font

* Good, because it is a friendly, soft slab that stays legible (legible 4/5)
* Bad, because it tips into a children's-book voice and its round slab blurs into Nunito Sans (fits the grandpa
  2/5, 15/25)

### Calm and weighty motion

* Good, because a slow nod and a settling cable feel like a trusted grandpa (18/20)
* Bad, because it is the least distinct; Patch's own movement carries the personality

### Springy motion

* Good, because energetic (13/20)
* Bad, because hops suit a puppy, not an old dragon

### Hand-drawn motion

* Good, because it matches the pencil best (17/20)
* Bad, because lines that boil forever get tiring

## More Information

**Assumptions:**

- Assumption: visitors read the site on screens where WCAG AA contrast is enough; checked again on the real page.
- Assumption: Patch's outfits change per feature (DJ, 2026-12-02: modern clothes and accessories, "customizable"),
  inside this palette; that wardrobe is its own next signal.
