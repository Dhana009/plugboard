# plugboard

**The base that Claude Code features plug into.** Install it once: you get one panel with tabs, and a contract any
feature uses to show its tab, share facts and send notices. A feature plugs in and never builds its own screen again.

> **Otto**, plugboard's operator: "Plug it in. I'll give it a tab." ([who Otto is](CHARACTER.md)) · Page: https://dhana009.github.io/plugboard/

> **Built on [claude-mods](https://github.com/Plagemes/claude-mods) by [Plagemes](https://github.com/plagemes) and
> contributors** (MIT). The hub, its contract and its design are their work; this repository keeps their commit
> history, license and names. Their 219 mods install from [their store](https://plagemes.github.io/claude-mods/).
> Full credits: [CREDITS.md](CREDITS.md) · [NOTICE](NOTICE) · cite: [CITATION.cff](CITATION.cff).

## Install

```
/plugin marketplace add Dhana009/plugboard
/plugin install mods-hub@plugboard
```
Then `/reload-plugins`, and `/hub` opens the panel. Needs Claude Code 2.1.292 or later.

## Plug a feature in

A feature is an ordinary Claude Code mod in its own repository. It follows [docs/MOD_CONTRACT.md](docs/MOD_CONTRACT.md):
it works alone, and with plugboard installed it gets a tab in the panel (`registerTab`) and talks to the others
(`publish`, `notify`, `share`). The why is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

From your own repository (unfold, truescribe, …): follow [docs/PLUG_IN.md](docs/PLUG_IN.md), the short path. Its
settings show on the panel as one-press switches, from its own `userConfig`.

Inside this repository (`mods/<your-mod>/`), copy the client code with:

```
node scripts/sync-shared.mjs add <your-mod> hub-client render-safe
```

Every claude-mods mod plugs in unchanged: the hub keeps its name `mods-hub` and its noun `$.mods`.

## Features that plug in

| Repository | What it adds |
|---|---|
| [onsamepage](https://github.com/Dhana009/onsamepage) | you and Claude on the same page, every reply: reply shapes, personas, depth and style of explaining, marks on replies |
| [fresheyes](https://github.com/Dhana009/fresheyes) | reviews that end: fresh reviewers find once, a fresh fixer fixes, then only "is it fixed?" and "did the fix break anything?", three rounds, then you |
| [search-once](https://github.com/Dhana009/search-once) | research done the same careful way every time, every source saved and every claim led back to its sentence: a tab with its install, today's runs and tokens, and the newest front doors; a notice when its install ends |

## Folders

| Path | Job |
|---|---|
| `mods/mods-hub/` | the panel, `/hub`, and `$.mods` |
| `shared/` | code features copy in (hub client, safe drawing, …); `scripts/sync-shared.mjs` copies it into `mods/`, by hand from other repositories ([docs/PLUG_IN.md](docs/PLUG_IN.md)) |
| `scripts/` | `sync-shared.mjs` (copies shared code), `check-render.mjs` (checks a feature's panel drawing) |
| `docs/` | the contract, the architecture and the design language (all by Plagemes); ours: `PLUG_IN.md` (plug in from your own repository), `decisions/`, `design/` |
| `site/` | the sample page, published to GitHub Pages by `.github/workflows/pages.yml` |
| `CHARACTER.md` | who plugboard is: Otto, its voice and sample lines |

## Credits and license

MIT. Copyright (c) 2026 Plagemes for claude-mods, the original work, and Dhana009 for plugboard's changes and additions.
See [CREDITS.md](CREDITS.md).

## Checks

```
claude plugin test mods/mods-hub      # the hub's own tests
node scripts/sync-shared.mjs --check  # copies in sync
claude plugin validate .              # the plugin and marketplace files
node scripts/check-render.mjs         # panel drawing; needs TypeScript 5 (npm i -g typescript@5); 7 has no JS API
```
