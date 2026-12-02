// plugboard's own colours for the hub (docs/decisions/0003, the approved drawings in docs/design/). Everything else
// on the panel takes its colour from the person's Claude Code theme by meaning (success, warning, error).

/** Orange: plugboard's mark and every feature's name. Fixed, because themes paint "claude" in their own colour. */
export const NAME_COLOR = '#d77757'

/**
 * Blue-violet: the choice that is on now, in every switch. Fixed too: themes paint "suggestion" in their own colour
 * (teal in DJ's). A mid tone, bold, so it reads on dark and light backgrounds alike.
 */
export const CHOSEN_COLOR = '#8f94f7'
