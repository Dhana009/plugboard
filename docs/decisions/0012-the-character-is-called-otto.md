---
status: accepted
date: 2026-12-03
decision-makers: DJ
consulted: plugboard-lead (the Claude session that builds plugboard)
---

# The character is called Otto

## Context and Problem Statement

plugboard's character is the operator at the switchboard: the features are the lines, and he connects them and keeps
them tidy ([decision 0002](0002-patch-the-switchboard-operator.md), [CHARACTER.md](../../CHARACTER.md)). He speaks
in two places in this repository: the hub, the plugboard panel that `/hub` opens beside the chat in Claude Code,
whose Home tab shows his cards ([decision 0003](0003-hub-home-patch-at-the-desk.md)); and the sample page in
`site/`, published at https://dhana009.github.io/plugboard/. On the website he is drawn as a grandpa dragon with
round glasses and a cardigan (the website repository's
[decision 0005](https://github.com/Dhana009/plugboard-website/blob/main/docs/decisions/0005-patch-is-the-grandpa-dragon.md), private).

He was called Patch. DJ, 2026-12-03: "Patch is not a good name… Give it a very good name… Very easy to pronounce. A
very common name." What should he be called?

## Decision Drivers

* Easy to say and spell in any language: one or two syllables, no odd spelling (the naming guides of Tidio, Zendesk
  and Chatbot.com agree on this)
* A common, warm human first name that suits an old, kind operator (the grandpa dragon above)
* No unfortunate meaning in other languages

## Considered Options

* Otto
* Gus
* Milo
* Leo
* Benny
* Toby

## Decision Outcome

Chosen option: "Otto", because it is the only option that meets all three drivers fully: two syllables, spelled and
said the same in most languages, an old-fashioned warm name, and "Otto the operator" fits the switchboard. DJ was shown
a research page with these six names, the naming guidance and a pick for each reason (the website repository's
`pages/guide.html`, section 1) and answered, 2026-12-03: "agreed".

### Consequences

* Good, because the name is easy for every visitor to say and remember
* Bad, because "Patch" stays in decisions 0002 and 0003, their file names and the hub's design pages in
  `docs/design/`; those are dated records and keep the old name as history, while the living documents
  (CHARACTER.md, README.md, `site/index.html`, `mods/mods-hub`) are renamed
* Neutral, because Otto is also a German shop brand and the Italian word for 8; neither clashes with an operator who
  plugs you in. A search for "Otto" alone finds the shop first; accepted, because nobody finds him by his name alone:
  people reach him through plugboard (the hub, the sample page, the website), and he is always shown with the
  plugboard name beside him, so a search for "plugboard Otto" or "plugboard" finds him

### Confirmation

`git grep -l -w Patch` (run 2026-12-03) returns 8 files, each expected: the rename note in CHARACTER.md ("He was
called Patch until 2026-12-03"), decisions 0002 and 0003, this record, the decisions index, and the three hub design
pages in `docs/design/`. README.md, `site/index.html` and `mods/mods-hub` return no match and say Otto.

## Pros and Cons of the Options

### Otto

* Good, because two syllables, said and spelled the same in most languages
* Good, because an old-fashioned, warm name that suits a grandpa operator; "Otto the operator" is easy to remember
* Bad, because it is also a German shop brand, so a search finds the shop first

### Gus

* Good, because one syllable, easy everywhere, a cosy grandpa feel
* Bad, because it is plain and says nothing about his job

### Milo

* Good, because soft and friendly, very common
* Bad, because many pets and apps already use it, so it is less his own

### Leo

* Good, because short and known worldwide
* Bad, because very common and feels young, not a grandpa

### Benny

* Good, because cheerful and easy to say
* Bad, because a little childish for an old operator

### Toby

* Good, because friendly and easy
* Bad, because it feels young

## More Information

The same decision is recorded for the website as its
[decision 0010](https://github.com/Dhana009/plugboard-website/blob/main/docs/decisions/0010-the-character-is-called-otto.md) (private repository).

**Assumptions:**

- Assumption: Otto is said and spelled the same in English, German, Spanish, Italian, French, Hindi, Telugu and
  Japanese. Checked from general knowledge only (2026-12-03), not with native speakers; to confirm, one native speaker
  per language says the name aloud and writes it.
- Assumption: Otto has no unfortunate meaning in those languages. The meanings known: Italian "eight", Japanese "husband"
  (夫), a German shop brand; none is rude or clashes with a friendly operator. Checked the same way, with the same
  confirmation step.
- Assumption: people who met the name Patch follow the change, since his role and voice stay the same and CHARACTER.md
  notes the rename. We would notice confusion as GitHub issues or messages that still ask about "Patch"; none so far.
