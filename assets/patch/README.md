# Patch: character art

Patch is plugboard's operator ([CHARACTER.md](../../CHARACTER.md)). Drawn by Codex from plugboard-lead's briefs,
2026-12-02, picked and reviewed by plugboard-lead.

| Files | What |
|---|---|
| `patch-1.svg` … `patch-4.svg` | round 1: the operator, the jack plate, one line, the right jack |
| `plate-wait.svg`, `plate-found.svg`, `plate-none.svg` | finalist: a piece of the board, alive; its nose is the jack |
| `operator-wait.svg`, `operator-found.svg`, `operator-none.svg` | finalist: a person with a headset and a plug |
| `alive-1.svg` (Sidle), `alive-2.svg` (Mote), `alive-3.svg` (Fold) | round 3, after DJ rejected rounds 1-2 as static icons: shaded, posed, eyes that look; every part in a named group (`body`, `head`, `eye-*`, `gaze-*`, `lids`, `mouth`, `arm`, `cable`, `plug`) for animation. `plug` carries its own `transform`, so animate a wrapper, never the group itself. Live motion test: `docs/design/board/patch-alive.html` |

The board prototype (`docs/design/board/`) shows plate by default and the operator with `?patch=operator`; Patch's
face follows the answer: wait, found (a cable in the lit jack), none (not built yet, ask).
