---
status: accepted
date: 2026-12-03
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard)
---

# The character is called Otto

## Context and Problem Statement

plugboard's character, the operator at the switchboard (decision 0002, CHARACTER.md), was called Patch; on the website he is drawn as a grandpa dragon. DJ,
2026-12-03: "Patch is not a good name… Give it a very good name… Very easy to pronounce. A very common name." What
should he be called?

## Decision Drivers

* Easy to say and spell in any language; one or two syllables; no odd spelling (naming guides: Tidio, Zendesk,
  Chatbot.com)
* A common, warm human first name that suits a grandpa
* No unfortunate meaning in other languages

## Considered Options

* Otto
* Gus
* Milo
* Leo
* Benny
* Toby

## Decision Outcome

Chosen option: "Otto", because it is two syllables, spelled and said the same in most languages, a warm grandpa name,
and "Otto the operator" fits the telephone exchange. DJ, 2026-12-03: "agreed".

### Consequences

* Good, because the name is easy for every visitor to say and remember
* Bad, because "Patch" appears in decisions 0002 and 0003, their file names and the hub's design history; the living documents (CHARACTER.md, README, the hub's README and comments, the sample page) are renamed, the dated records keep the old name as history
* Neutral, because Otto is also a German shop brand and the Italian word for 8; neither clashes with a dragon who
  plugs you in

### Confirmation

CHARACTER.md, README.md, site/index.html and mods/mods-hub say Otto; `git grep -w Patch` finds it only in dated records.

## More Information

The same decision is recorded for the website in the plugboard-website repository (its decision 0010), where the options were compared.

**Assumptions:**

- Assumption: visitors and users who met the name Patch on the sample page or the hub follow the change without confusion, since the character's role and voice stay the same.
