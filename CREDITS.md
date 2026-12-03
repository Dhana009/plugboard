# Credits

Plugboard is built on **[claude-mods](https://github.com/Plagemes/claude-mods)** by **[Plagemes](https://github.com/plagemes)
and contributors**, MIT licensed. The hub, its contract, its checks and its design are their work. Thank you.

- Their repository: https://github.com/Plagemes/claude-mods
- Their store on the web: https://plagemes.github.io/claude-mods/
- Their license: [MIT](https://github.com/Plagemes/claude-mods/blob/e9815ce/LICENSE), "Copyright (c) 2026 Plagemes",
  kept in our [LICENSE](LICENSE) and [NOTICE](NOTICE)
- How to cite both: [CITATION.cff](CITATION.cff) (GitHub shows it as "Cite this repository")

## Their history is kept

The git history of this repository starts with **their own commits**, with their authors, dates and messages, for every
file we took (`git log -- mods/mods-hub` shows them). Only the files below were kept, so the commit ids differ from
theirs; the source is their commit
[`e9815ce`](https://github.com/Plagemes/claude-mods/commit/e9815cead031a647d51b71d6ecbf9ca1b3842197) (version 2.0.0).
Some of their commits are authored "Claude": Plagemes built claude-mods with Claude Code, and kept those names; we kept them too.

## What we took

| Here | Original | Version | Changed by us |
|---|---|---|---|
| `mods/mods-hub/` | [mods/mods-hub](https://github.com/Plagemes/claude-mods/tree/e9815ce/mods/mods-hub) | 1.1.3 | the Home redesign of [decision 0003](docs/decisions/0003-hub-home-patch-at-the-desk.md), listed below |
| `shared/` | [shared](https://github.com/Plagemes/claude-mods/tree/e9815ce/shared) | — | nothing |
| `scripts/sync-shared.mjs` | [scripts/sync-shared.mjs](https://github.com/Plagemes/claude-mods/blob/e9815ce/scripts/sync-shared.mjs) | — | nothing |
| `scripts/check-render.mjs` | [scripts/check-render.mjs](https://github.com/Plagemes/claude-mods/blob/e9815ce/scripts/check-render.mjs) | — | a new rule, `hub-plugin`: a tab hook on the hub's pane must name `plugin` (Claude Code 2.1.335), with its test in `scripts/tests/check-render.test.mjs` |
| `docs/MOD_CONTRACT.md` | [docs/MOD_CONTRACT.md](https://github.com/Plagemes/claude-mods/blob/e9815ce/docs/MOD_CONTRACT.md) | — | section 7: the tab hook's matcher names `plugin: '*'`, and why |
| `docs/ARCHITECTURE.md` | [docs/ARCHITECTURE.md](https://github.com/Plagemes/claude-mods/blob/e9815ce/docs/ARCHITECTURE.md) | — | section 2 and section 7: the tab hook's matcher names `plugin: '*'`, and why |
| `docs/DESIGN.md` | [docs/DESIGN.md](https://github.com/Plagemes/claude-mods/blob/e9815ce/docs/DESIGN.md) | — | nothing |
| `LICENSE` | [LICENSE](https://github.com/Plagemes/claude-mods/blob/e9815ce/LICENSE) | — | one copyright line added for our changes, theirs first |

### Changes to `mods/mods-hub/` (decision 0003)

| Part | Change |
|---|---|
| Home | Patch's cards (what needs you, each with its fix and Later), a problems line and the work line on top; Mode renamed Quick settings (You are, Questions, Silent, Night hours); channels and routing moved behind More; the Mods count row removed; the channel switch reads Off then On; sections open with a full-width line; plugboard's own colours (`hooks/palette.ts`: orange names and mark, blue-violet for the choice that is on). Their tests changed only to open More first and to read the chosen colour. |
| Quick settings for features | New `hooks/settings.ts`: every plugged-in feature's own `userConfig` rows (through `$.config.list` / `$.config.set`) drawn as one-press rows under its name, folded; secrets masked, locked rows read-only. |
| Header | "Claude Mods · Hub" with their Slot mark and the counts became plugboard's mark (`○━●`) and name, with the mode pill; the panel title, `/hub` replies and `/hub status` say plugboard. DJ chose to keep the credit in these files, not on the panel. |

Their name stays where they put it: `mods/mods-hub/.claude-plugin/plugin.json` still names Plagemes as author, with
their homepage and repository, and their Slot mark stays in `hooks/icons.ts` for the tab icons.

When we change a taken file, its row here says what changed. When Plagemes change theirs, compare from `e9815ce` and
bring the change in on purpose.

## Giving back

Anything we build that would help claude-mods goes back to them: an issue first, then a pull request.
