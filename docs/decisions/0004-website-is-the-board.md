---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (Claude), an Impeccable design review
informed: character-design-lead
---

# plugboard's website is the board: ask Patch, a cable plugs you into the feature

## Context and Problem Statement

plugboard needs a website people come to, not a sample page. DJ, 2026-12-02: the page is "character-driven", built
around the plugboard itself ("Plugboard itself becomes our theme… the switchboard kind of thing"); people "come and ask
what they want", get recommended what exists or "raise a request and we will build it"; ready-made material they can
"point to Claude or any agent" to understand how a feature is built and used; and "an experience… not just the page".
How should the website work?

## Decision Drivers

* The theme is the plugboard itself: jacks, cables, one lit jack
* Ask and match: a need finds a feature, or becomes a request that grows the system
* Ready for agents: each feature can be handed to an agent to explain
* An experience, not a document; clear and ready to act
* Signal first: a rough version good enough to check the direction, polished later

## Considered Options

* The board: Patch at a console, a typed need, a cable to the matching jack, or to a free jack with a request
* A catalogue page of features with a search box
* A chat page with Patch, no board

## Decision Outcome

Chosen option: "The board", because it is the plugboard metaphor itself and puts all three asks on one screen: the
answer is a lit jack, a free jack is a request, and every answer carries a "read it with your agent" prompt. DJ,
2026-12-02, on the prototype: "I think the design is good… this is a good starting point."

### Consequences

* Good, because adding a feature is one entry in `features.js`
* Good, because requests go to GitHub issues, so no server is needed yet
* Bad, because matching is by words for now; a feature described with other words can be missed (the near-miss
  "closest" answer softens this)

### Confirmation

The prototype `docs/design/board/index.html` matched 6 of 6 sample needs and 2 needs that were not preset, checked in
BrowserOS neo; a fresh review scored it 25/40 with "the direction works", and its five changes were made.

## Pros and Cons of the Options

### The board

* Good, because the metaphor carries the meaning: lit means found, free means ask
* Neutral, because it needs a character that feels alive (not yet: round 1 and 2 were rejected as static icons)

### A catalogue page with search

* Good, because it is familiar
* Bad, because it is a document, not an experience, and has no place for requests

### A chat page with Patch

* Good, because it is conversational
* Bad, because it loses the board, the theme DJ asked for

## More Information

**Assumptions:**

- Patch's character is redrawn to "feel alive" (DJ: "the character is worst… should feel alive"); animation comes later.
- The page is polished and published once the character and the direction hold.
