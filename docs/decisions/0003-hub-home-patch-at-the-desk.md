---
status: accepted
date: 2026-12-02
decision-makers: DJ
consulted: plugboard-lead (Claude), two Impeccable design reviews
informed: character-design-lead
---

# The hub's Home tab becomes "Patch at the desk", with quick settings for every feature

## Context and Problem Statement

The hub came from claude-mods with Plagemes' header ("Claude Mods · Hub") and a Home tab of stacked sections: Mode,
work, Channels, Routing, Mods, Recent. DJ, 2026-12-02: change the name, "add our own touch", and design it so it does
"not create more confusion… ready to act, actionable, and clarity". He liked one thing most: the one-press Mode rows
("very quick to action"), and asked that every feature other people build get the same quick settings. Which Home
should plugboard draw, keeping every function the hub has?

Versions compared (drawings in [docs/design/](../design/)): A same board with our name, B the switchboard, C what
needs you first, D C refined; then three new designs: Patch at the desk, Cockpit, One card at a time.

## Decision Drivers

* Nothing confusing; every problem has its fix button on the same card or line; plain words
* One clear place for the eye first; no clutter on a busy day
* One-press switch rows for DJ's settings and for every plugged-in feature's own settings
* Every function the hub has today stays: presence, interaction, silent with minutes, night with hours, pause, stop
  and resume, channels with on/off, set-up and hint, routing of 5 levels, tabs with digit keys, the recent feed
* Plugboard's character (Patch, [CHARACTER.md](../../CHARACTER.md)) drives it

## Considered Options

* Patch at the desk, with quick settings
* Cockpit (four tiles)
* One card at a time
* D: today's list, refined

## Decision Outcome

Chosen option: "Patch at the desk, with quick settings", because it is the character-driven plugboard DJ asked for,
each problem reads as one plain sentence with its fix next to it, and his favourite one-press rows stay on the main
screen and extend to every feature. Review: 28/40 on Nielsen's heuristics, "sound and ready to build" with the fixes
below, all part of this decision.

What Home draws, top to bottom:

1. Header: the mark, "plugboard", the mode pill. No credit line in the panel (DJ: keep the credit in the
   documentation; the MIT license asks for the notice in the files, not the screen).
2. Tabs, as today, with digit keys.
3. Problems line: "⚠ N things need you" or "All quiet". It holds no buttons.
4. Work line: today's `controlLine` text in full (who paused, why, every session) with [ Pause ] [ Stop ], or
   [ Resume ] when held.
5. Patch's cards: one per thing that needs DJ (a channel not set up or failing, an error not yet seen), errors first,
   at most 2 shown, then "+N more [ Show ▾ ]". Each card: one or two plain sentences, its fix button, [ Later ].
   Later moves it to "+N later [ Show ]" on the problems line; nothing disappears.
6. Quick settings: DJ's rows (You are, Questions, Silent with minutes, Night hours with on-now) as one-press
   buttons, Off before On everywhere (the channel switch too). Then one row per plugged-in feature that has settings,
   folded ("onsamepage · 3 settings [ Show ▾ ]"), the one for the current tab or last changed unfolded; after 4,
   "+N more features ▾". Rows come from each plugin's own `userConfig` through `$.config.list` and change through
   `$.config.set`, read off the drawing path and cached; the author adds nothing. Booleans as [ Off ] [ On ], up to 3
   choices as buttons, more as one button that steps, numbers as [ − ] n [ + ] (the engine gives no limits, so they never dim; a refusal shows as a toast), text as its
   value with "change it in /config", secrets as "••• set" (known by name: token, secret, password, key, auth,
   webhook…; the engine marks no row sensitive), locked rows dim with "set by your admin" and no buttons. Each
   row's description, dim, under it.
7. Recent: today's feed in full (time, level, source, text, where it went).
8. [ More ▸ ]: channels exactly as `drawChannel` draws them today, and routing of the 5 levels.

At 40 columns the dim side notes go first, then buttons move under their label, as `drawChannel` does today.

### Consequences

* Good, because the first two lines answer "is anything wrong?" and "is work running?", with the fix next to each problem
* Good, because every feature gets quick settings from what it already declares
* Bad, because `register.tsx` (Plagemes' file) changes a lot; each change gets a row in CREDITS.md, and their 48
  tests must still pass, changed only where they assert the old header or layout
* Bad, because channels and routing are one press deeper (behind More ▸); a channel that needs set-up still raises
  its own card on top

### Confirmation

The hub's tests pass, with new tests for each part above; `check-render` is clean; a real `/hub` in DJ's theme shows
the problems line, the work line with Pause and Stop, a card with its fix, quick settings for the hub and for one
feature, and More ▸ unfolds channels and routing. DJ judges the colours in his own theme.

## Pros and Cons of the Options

### Patch at the desk, with quick settings

* Good, because it is character-driven and every problem carries its fix
* Good, because quick settings reach every feature
* Neutral, because it is a medium-to-large change to the hub's drawing

### Cockpit

* Good, because four coloured tiles show the whole state at a glance
* Bad, because at about 52 columns each tile is 25 wide and names and buttons are cramped

### One card at a time

* Good, because it has the least clutter
* Bad, because it hides how many problems wait

### D: today's list, refined

* Good, because it is the smallest change
* Bad, because DJ asked for a whole new design, not a refinement

## More Information

Drawings: [hub-panel-versions.html](../design/hub-panel-versions.html), [hub-panel-d.html](../design/hub-panel-d.html),
[hub-panel-concepts.html](../design/hub-panel-concepts.html),
[hub-panel-patch-settings.html](../design/hub-panel-patch-settings.html). Plugin name `mods-hub`, the noun `$.mods`
and the pane id `claude-mods` stay, so every claude-mods mod and feature still plugs in.

**Assumptions:**

- `$.config.set` may change another plugin's `userConfig` row (the engine's typings say a plugin's set goes through
  the other plugins' hooks); proved in a real session before the quick-settings part ships.
- The terminal Button and Box props the hub uses today (variant, dimColor, borders) draw the same in DJ's theme;
  colours follow his theme by meaning, so he judges them in his own `/hub`.
