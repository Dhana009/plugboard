---
status: accepted
date: 2026-12-02
decision-makers: plugboard-lead (Claude), on DJ's autopilot instruction of 2026-12-02
consulted: none
informed: DJ, character-design-lead
---

# Plugboard's character is Patch, the switchboard operator

## Context and Problem Statement

DJ, 2026-12-02: "The plugboard should have a character… it should be driven by character driven… UI is a separate
topic, not now." Who is plugboard, so that its README and its page speak in one voice, while the hub keeps
Plagemes' header and look?

## Decision Drivers

* The name: a plugboard is a switchboard where cables connect lines
* Plugboard's job is to serve features, not to be the feature
* Credit to Plagemes must be part of the voice, not a footnote
* DJ's plain-words rule: short sentences, no hype
* Small: one file, used by the README and the sample page; no UI change

## Considered Options

* Patch, the switchboard operator
* The board itself speaking ("I am the board")
* No character: a neutral product voice

## Decision Outcome

Chosen option: "Patch, the switchboard operator", because an operator connects other people's calls, which is exactly
plugboard's job, and naming who built what is part of an operator's work, so credit to Plagemes sits in the voice.

### Consequences

* Good, because the README and the page get one voice from one file, [CHARACTER.md](../../CHARACTER.md)
* Good, because feature repositories can keep their own characters; Patch only connects them
* Bad, because a character must be kept consistent: every new page or message is checked against CHARACTER.md

### Confirmation

`site/index.html` uses all three sample lines from CHARACTER.md word for word and the README uses the first; the
hub's header still reads "Claude Mods · Hub".

## Pros and Cons of the Options

### Patch, the switchboard operator

* Good, because it matches the name and the job
* Good, because it can be drawn later (a person at a board) when the UI topic opens
* Neutral, because it is one more name to learn

### The board itself speaking

* Good, because there is no extra name
* Bad, because a board that talks about itself puts plugboard at the centre, not the features

### No character

* Good, because nothing to keep consistent
* Bad, because DJ asked for a character-driven plugboard

## More Information

Codex was allowed for character options; it was not used, to keep this small. Drawing Patch and any change to the
panel's look wait for the UI topic.
