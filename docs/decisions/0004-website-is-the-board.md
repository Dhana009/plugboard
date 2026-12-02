---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard), a fresh reviewer using the Impeccable design checklist
informed: character-design-lead (the Claude session that builds onsamepage)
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

* The board: Patch (plugboard's operator character, [CHARACTER.md](../../CHARACTER.md), decision
  [0002](0002-patch-the-switchboard-operator.md)) at a console, a typed need, a cable to the matching jack, or to a
  free jack with a request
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
* Bad, because a board with cables, a character and animation costs more to build and keep than a list. Accepted,
  because "an experience, not just the page" is one of DJ's three asks, and kept small: one page of plain HTML, CSS
  and JavaScript with no build step and no server, features as data in `features.js`, and the character's parts named
  so animation is added to the same drawing instead of redrawn

### Confirmation

The prototype `docs/design/board/index.html` matched 6 of 6 sample needs and 2 needs that were not preset ("Claude
forgets our decisions after a long chat" and "my context gets wiped and I repeat myself" both reached say-it-once),
checked by clicking and typing in BrowserOS neo, the browser the owner keeps for agents. A fresh reviewer, using the
Impeccable design-review checklist (Nielsen's ten heuristics, 0-4 each), scored it 25/40 with "the direction works"
and asked for five changes, all made in commit 6733eb2:

1. jacks lead with the need ("Stops forgetting"), the feature's name small under it;
2. Patch's first line says what this is: features for Claude Code;
3. the answer card numbers its steps (1 install, 2 ask your agent), scrolls into view, offers no copy for a private
   repository;
4. Patch holds the cable, which ends in a plug; free jacks are pressable;
5. a near miss shows the closest feature beside the request.

## Pros and Cons of the Options

### The board

* Good, because the metaphor carries the meaning: lit means found, free means ask
* Neutral, because it needs a character that feels alive: the first two rounds of Patch drawings (listed in
  [assets/patch/README.md](../../assets/patch/README.md)) were rejected as static icons
* Bad, because matching by words misses a need said in other words, and a miss files a request for something that
  already exists
* Bad, because a board with cables, a character and animation costs more to build and keep than a list

### A catalogue page with search

* Good, because it is familiar
* Bad, because it is a document, not an experience, and has no place for requests

### A chat page with Patch

* Good, because it is conversational
* Bad, because it loses the board, the theme DJ asked for

## More Information

**Assumptions:**

- Assumption: the board holds few enough features (under about 30) that word matching with a "closest" fallback finds
  the right one; past that, matching needs something better than words.
- Assumption: people who want to request a feature have a GitHub account, since a request is a GitHub issue.
- Assumption: each feature's repository is public, or its card says it is not, so the "read it with your agent"
  prompt and the install lines work.

Not part of this decision: Patch's final look and its animation (DJ: the character "should feel alive"; rounds are in
[assets/patch/README.md](../../assets/patch/README.md)); they get their own decisions:
[0005](0005-patch-is-the-grandpa-dragon.md), [0007](0007-patch-wears-a-wardrobe-per-feature.md) and
[0008](0008-patch-moves-as-layered-parts-in-remotion.md).

DJ added two requirements for the board on 2026-12-02, after seeing the character signals: the page "should be more
character-driven", with Patch leading rather than the page; and the plugboard itself, the plug and the wire "has to look
good", a real thing rather than a diagram of one.
