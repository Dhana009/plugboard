// How the hub reads on screen: the pure text of the panel's header, pills, rows and the /hub status report, shared
// by every surface and unit-tested in tests/look.test.ts. The drawing itself is in register.tsx.

import type { ModsChannel, ModsControl, ModsInstalled, ModsLevel, ModsMode, ModsNotice, ModsTab } from '../types'
import { GLYPH } from './router'

/** The colours the hub uses, by meaning (theme keys every surface knows). */
export type Tone = 'success' | 'warning' | 'error' | 'claude' | 'suggestion' | 'subtle' | 'inactive'

export const LEVEL_TONE: Record<ModsLevel, Tone> = { info: 'subtle', success: 'success', warning: 'warning', error: 'error', critical: 'error' }

export const CHANNEL_DOT: Record<ModsChannel['status'], { glyph: string; tone: Tone; hex: string; isHollow: boolean }> = {
  connected: { glyph: '●', tone: 'success', hex: '#a3d18f', isHollow: false },
  connecting: { glyph: '◐', tone: 'warning', hex: '#f0c35a', isHollow: false },
  disconnected: { glyph: '○', tone: 'inactive', hex: '#878073', isHollow: true },
  error: { glyph: '●', tone: 'error', hex: '#f47b6e', isHollow: false },
  unconfigured: { glyph: '◌', tone: 'subtle', hex: '#878073', isHollow: true },
}

const minutesLeft = (until: number, now: number): number => Math.max(1, Math.ceil((until - now) / 60_000))

/** The mode as one short pill: presence first, then Silent and Night when they hold. */
export function modePill(mode: ModsMode, now: number): { text: string; tone: Tone } {
  const presence = mode.presence === 'here' ? '● Here' : mode.presence === 'idle' ? '◐ Idle' : '○ Away'
  const parts = [presence]
  if (mode.isSilent) parts.push(mode.silentUntil === null ? 'Silent' : `Silent ${minutesLeft(mode.silentUntil, now)}m`)
  if (mode.isNight) parts.push('Night')
  const tone: Tone = mode.isSilent || mode.isNight ? 'suggestion' : mode.presence === 'here' ? 'success' : mode.presence === 'idle' ? 'warning' : 'claude'
  return { text: parts.join(' · '), tone }
}

/** Whether automatic work is held, and the line that says by whom. */
export function controlLine(control: ModsControl | null): { isHalted: boolean; text: string; tone: Tone } {
  if (control === null || control.action === 'resume') return { isHalted: false, text: 'Automatic work is running', tone: 'success' }
  const verb = control.action === 'stop' ? '⏹ Stopped' : '⏸ Paused'
  return { isHalted: true, text: `${verb} by ${control.by}: ${control.reason}${control.scope === 'all' ? ' · every session' : ''}`, tone: 'warning' }
}

/**
 * The status line entry: only what differs from a quiet afternoon (Silent, Night, away, held work), `undefined`
 * otherwise so the line stays free for the mods that need it.
 */
export function statusText(mode: ModsMode, control: ModsControl | null, now: number): string | undefined {
  const parts: string[] = []
  if (mode.isSilent) parts.push(mode.silentUntil === null ? 'silent' : `silent ${minutesLeft(mode.silentUntil, now)}m`)
  if (mode.isNight) parts.push('night')
  if (mode.presence === 'away') parts.push('away')
  if (control !== null && control.action !== 'resume') parts.push(control.action === 'stop' ? 'stopped' : 'paused')
  return parts.length === 0 ? undefined : `▪ ${parts.join(' · ')}`
}

/** How many Claude Mods are installed (the CLI's listing), or, before it came back, how many said hello. */
export function modCounts(installed: ModsInstalled): { installed: number; enabled: number; onBus: number; isListed: boolean } {
  const ours = installed.plugins.filter(plugin => plugin.marketplace === 'claude-mods')
  const isListed = installed.listedAt !== null && ours.length > 0
  return {
    installed: isListed ? ours.length : installed.hello.length,
    enabled: isListed ? ours.filter(plugin => plugin.isEnabled).length : installed.hello.length,
    onBus: installed.hello.length,
    isListed,
  }
}

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

/** The header's counts: `165 mods · 25 tabs · 6 channels`. */
export function headerCounts(installed: ModsInstalled, tabs: readonly ModsTab[], channels: readonly ModsChannel[]): string {
  return [plural(modCounts(installed).installed, 'mod'), plural(tabs.length, 'tab'), plural(channels.length, 'channel')].join(' · ')
}

/** `now`, `4m`, `2h`, `3d`: always three cells wide once padded, so the feed's columns hold. */
export const ago = (ms: number): string =>
  ms < 60_000 ? 'now' : ms < 3_600_000 ? `${Math.floor(ms / 60_000)}m` : ms < 86_400_000 ? `${Math.floor(ms / 3_600_000)}h` : `${Math.floor(ms / 86_400_000)}d`

/** One row of the activity feed, in columns: when, the level, the mod, what, and where it went. */
export function feedRow(notice: ModsNotice, now: number): { when: string; glyph: string; tone: Tone; source: string; text: string; where: string } {
  const outside = notice.targets.filter(target => target !== 'toast')
  return {
    when: ago(Math.max(0, now - notice.at)).padStart(3),
    glyph: GLYPH[notice.level],
    tone: LEVEL_TONE[notice.level],
    source: notice.source,
    text: notice.body === undefined || notice.body === '' ? notice.title : `${notice.title} — ${notice.body.replace(/\s+/g, ' ')}`,
    where: notice.held ? 'held for the morning' : outside.length > 0 ? `→ ${outside.join(', ')}` : notice.targets.length === 0 ? (notice.reason ?? 'kept here') : '',
  }
}

/** A mod's name cut or padded to the badge's width. */
export const badge = (name: string, width: number): string => (name.length > width ? `${name.slice(0, width - 1)}…` : name.padEnd(width))

const ROW = (label: string, value: string): string => `${label.padEnd(10)}${value}`

/** `/hub status`: the header line, then one aligned row each for the mode, the work, channels, tabs and mods. */
export function statusReport(input: {
  mode: ModsMode
  modeLine: string
  control: ModsControl | null
  channels: readonly ModsChannel[]
  tabs: readonly ModsTab[]
  installed: ModsInstalled
}): string {
  const counts = modCounts(input.installed)
  const work = controlLine(input.control)
  const channels =
    input.channels.length === 0
      ? 'none registered (install a bridge such as whatsapp-bridge or desktop-notify)'
      : input.channels.map(channel => `${CHANNEL_DOT[channel.status].glyph} ${channel.id} ${channel.status}`).join(' · ')
  const tabs = ['home', ...input.tabs.map(tab => tab.id)]
  return [
    '○━● plugboard',
    ROW('Mode', input.modeLine),
    ROW('Work', work.isHalted ? work.text : 'running'),
    ROW('Channels', channels),
    ROW('Tabs', `${tabs.length}: ${tabs.join(', ')}`),
    ROW('Mods', `${plural(counts.installed, 'mod')}${counts.isListed ? ` (${counts.enabled} enabled)` : ''} · ${counts.onBus} on the bus`),
  ].join('\n')
}

// ── Fitting text to the room ────────────────────────────────────────────────────────────────────────
//
// Every surface is told to truncate (`wrap="truncate-end"`) and every shrinking Box has `minWidth={0}`, but a remote
// surface lays text out with its own font, so the hub also cuts the text itself to the cells it has: a row can
// never be wider than the pane, whatever the renderer does with a long word.

/** `text` on one line, cut to `cells` with an ellipsis when longer (never fewer than one cell). */
export function fit(text: string, cells: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const room = Math.max(1, Math.floor(cells))
  const chars = [...flat]
  return chars.length <= room ? flat : `${chars.slice(0, room - 1).join('').trimEnd()}…`
}

/** A channel's state in two words, for the row; the owner's long detail goes on the dim line under it. */
export const CHANNEL_STATUS: Record<ModsChannel['status'], { text: string; tone: Tone }> = {
  connected: { text: 'Connected', tone: 'success' },
  connecting: { text: 'Connecting', tone: 'warning' },
  disconnected: { text: 'Offline', tone: 'inactive' },
  error: { text: 'Error', tone: 'error' },
  unconfigured: { text: 'Not set up', tone: 'subtle' },
}

/** Whether a channel needs the person: not set up, or failing. Only these offer Set up and show their detail. */
export const needsSetup = (status: ModsChannel['status']): boolean => status === 'unconfigured' || status === 'error'

/** Hotkeys `0`–`9`: Home and the first nine tabs. Their buttons always draw; the rest go behind More. */
export const PINNED_TABS = 9

/**
 * The tab bar's two parts: the pinned tabs (the ones with a digit, in order) and the overflow. On the terminal the
 * overflow is a second dim row of what fits in `columns` (the shown tab always among them) and a `+N` for the rest;
 * `shown` is that row, `hidden` what the `+N` stands for. Elsewhere it is one menu: `shown` empty.
 */
export function tabLayout<T extends { id: string; title: string }>(
  tabs: readonly T[],
  input: { currentId: string | undefined; columns: number; isRow: boolean; labelOf: (tab: T) => string },
): { pinned: T[]; overflow: T[]; shown: T[]; hidden: T[] } {
  const pinned = tabs.slice(0, PINNED_TABS)
  const overflow = tabs.slice(PINNED_TABS)
  if (!input.isRow || overflow.length === 0) return { pinned, overflow, shown: [], hidden: overflow }
  const MORE_CELLS = 10 // `+NN more ▾` and its gap
  const GAP = 2
  let used = 0
  const shown: T[] = []
  for (const [index, tab] of overflow.entries()) {
    const width = [...input.labelOf(tab)].length + (shown.length === 0 ? 0 : GAP)
    const isLast = index === overflow.length - 1
    if (used + width + (isLast ? 0 : MORE_CELLS) > input.columns) break
    shown.push(tab)
    used += width
  }
  const current = overflow.find(tab => tab.id === input.currentId)
  if (current !== undefined && !shown.includes(current)) {
    if (shown.length > 0) shown.pop()
    shown.push(current)
  }
  return { pinned, overflow, shown, hidden: overflow.filter(tab => !shown.includes(tab)) }
}


// ── What needs the person (Patch's cards, docs/decisions/0003) ─────────────────────────────────────

/** One thing that needs the person: Patch's sentence, a dim detail, and the fix (none: only "Got it"). */
export type NeedsYou = {
  key: string
  level: 'error' | 'warning'
  text: string
  detail: string
  fix: { label: string; channelId?: string; tabId?: string } | null
}

/** An error notice asks for the person for this long; after that it lives in Recent only. */
export const NEEDS_YOU_WINDOW_MS = 60 * 60_000

/**
 * What needs the person, errors first (newest first), then channels to set up: an error or critical notice of the
 * last hour, a switched-on channel that failed, a switched-on channel not set up. `later` holds the keys put aside:
 * those come back in `aside`, so the problems line counts only cards that still exist.
 */
export function needsYou(input: {
  channels: readonly ModsChannel[]
  isChannelOn: (id: string) => boolean
  inbox: readonly ModsNotice[]
  tabs: readonly ModsTab[]
  later: readonly string[]
  now: number
}): { shown: NeedsYou[]; aside: NeedsYou[] } {
  const tabOf = (owner: string): string | undefined => input.tabs.find(tab => tab.owner === owner)?.id
  const errors: NeedsYou[] = input.inbox
    .filter(notice => (notice.level === 'error' || notice.level === 'critical') && input.now - notice.at <= NEEDS_YOU_WINDOW_MS)
    .sort((a, b) => b.at - a.at)
    .map(notice => {
      const tabId = tabOf(notice.source)
      return {
        key: `n:${notice.id}`,
        level: 'error' as const,
        text: `${notice.source}: ${notice.title}`,
        detail: notice.body === undefined || notice.body === '' ? '' : notice.body.replace(/\s+/g, ' '),
        fix: tabId === undefined ? null : { label: 'Open', tabId },
      }
    })
  const channels: NeedsYou[] = input.channels
    .filter(channel => needsSetup(channel.status) && input.isChannelOn(channel.id))
    .sort((a, b) => (a.status === 'error' ? 0 : 1) - (b.status === 'error' ? 0 : 1))
    .map(channel => ({
      // The status is in the key: a channel put aside while not set up comes back when it fails.
      key: `c:${channel.id}:${channel.status}`,
      level: channel.status === 'error' ? ('error' as const) : ('warning' as const),
      text: channel.status === 'error' ? `${channel.title} has a problem.` : `${channel.title} isn't set up.`,
      detail:
        channel.detail !== undefined && channel.detail !== ''
          ? channel.detail.replace(/\s+/g, ' ')
          : channel.status === 'error'
            ? 'It stopped sending.'
            : "So I can't reach you there when you're away.",
      fix: { label: 'Set it up', channelId: channel.id, ...(tabOf(channel.owner) === undefined ? {} : { tabId: tabOf(channel.owner) }) },
    }))
  const all = [...errors, ...channels]
  return { shown: all.filter(item => !input.later.includes(item.key)), aside: all.filter(item => input.later.includes(item.key)) }
}

/** The line under the tabs: "All quiet." or how many things need the person, with how many were put aside. */
export function problemsLine(count: number, later: number): { text: string; tone: Tone } {
  const aside = later === 0 ? '' : ` · ${later} for later`
  if (count === 0) return { text: later === 0 ? 'All quiet.' : `Nothing new.${aside}`, tone: later === 0 ? 'success' : 'subtle' }
  return { text: `⚠ ${plural(count, 'thing')} need${count === 1 ? 's' : ''} you.${aside}`, tone: 'warning' }
}
