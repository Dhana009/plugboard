---
status: accepted
date: 2026-12-02
decision-makers: plugboard-lead (Claude), on DJ's autopilot instruction of 2026-12-02
consulted: none
informed: DJ, character-design-lead
---

# The sample page lives in `site/` and GitHub Actions publishes it to Pages

## Context and Problem Statement

DJ, 2026-12-02: "Website page will redesign for now… sample site is okay for now." Plugboard needs one public page
that says what it is, how to install it and whose work it is built on. Where does the page live in the repository, and
how does it reach GitHub Pages, without mixing it into the docs Plagemes wrote?

## Decision Drivers

* One home per thing: `docs/` holds Plagemes' contract, architecture and design language, and our decisions
* The redesign comes later, so the page must be easy to replace as a whole
* No build step and no extra tools for a sample

## Considered Options

* Serve `docs/` from the main branch (`docs/index.html`)
* A `site/` folder, published by a GitHub Actions workflow
* A separate `gh-pages` branch

## Decision Outcome

Chosen option: "A `site/` folder, published by a GitHub Actions workflow", because it keeps the page out of `docs/`,
lives on `main` next to the code it describes, and the later redesign replaces one folder.

### Consequences

* Good, because `docs/` keeps one job: the written docs and decisions
* Good, because the page is plain HTML and CSS in one file: nothing to build
* Bad, because it needs one workflow file (`.github/workflows/pages.yml`) and Pages set to "GitHub Actions"

### Confirmation

After a push to `main`, the "Pages" workflow run is green and https://dhana009.github.io/plugboard/ answers 200 with
the page's title.

## Pros and Cons of the Options

### Serve `docs/` from the main branch

* Good, because it needs no workflow
* Bad, because the page and Plagemes' docs share one folder, and Jekyll turns every Markdown file there into a page

### A `site/` folder, published by a GitHub Actions workflow

* Good, because the page has its own folder and the docs stay as they are
* Neutral, because the workflow uses GitHub's own Pages actions only
* Bad, because one more file to keep

### A separate `gh-pages` branch

* Good, because `main` holds no site files
* Bad, because the page and the code drift apart on two branches

## More Information

The page's words come from [CHARACTER.md](../../CHARACTER.md) (decision [0002](0002-patch-the-switchboard-operator.md)).
Revisit when the redesign starts.
