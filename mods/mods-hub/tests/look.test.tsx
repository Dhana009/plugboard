import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine, Plugin } from 'claude-code/testing'
import type { On, RenderPropsOf } from 'claude-code'

import { categoryOf, glyphOf } from '../hooks/icons'
import { ago, badge, controlLine, feedRow, fit, headerCounts, modePill, needsYou, problemsLine, statusReport, statusText, tabLayout } from '../hooks/look'
import { DEFAULT_PREFS, deriveMode } from '../hooks/router'
import { CHOSEN_COLOR } from '../hooks/palette'
import { nextChoice, settingsOfPluggedIn, shownValue, toFeatureSettings } from '../hooks/settings'
import type { ModsChannel, ModsControl, ModsInstalled, ModsNotice } from '../types'
import { PathMap } from './paths'

const NOON = new Date(2026, 9, 7, 12, 0, 0).getTime()
const HERE = deriveMode(DEFAULT_PREFS, 'here', NOON, 12 * 60)
const EMPTY: ModsInstalled = { hello: [], plugins: [], listedAt: null }
const STOP: ModsControl = { id: 'c1', action: 'stop', scope: 'all', reason: 'STOP from the phone', by: 'owner', session: 's', source: 'whatsapp-bridge', at: NOON }


/** Home's More (channels, where notices go) is folded at first (docs/decisions/0003): open it when it is closed. */

/** A switch's current choice: the desktop's primary button, the terminal's blue-violet label (hooks/palette.ts). */
const chosen = (node: unknown): boolean => {
  const json = JSON.stringify(node ?? null)
  return json.includes('"variant":"primary"') || json.includes(CHOSEN_COLOR)
}

async function openMore(ui: { find: (query: { key: string }) => Promise<{ props: Record<string, unknown> } | undefined>; press: (query: { key: string }) => Promise<unknown> }) {
  if ((await ui.find({ key: 'home-more' }))?.props.label === 'More ▸') await ui.press({ key: 'home-more' })
}

describe('look', () => {
  test('the mode pill: presence first, Silent and Night after it', () => {
    expect(modePill(HERE, NOON)).toEqual({ text: '● Here', tone: 'success' })
    expect(modePill({ ...HERE, presence: 'away' }, NOON)).toEqual({ text: '○ Away', tone: 'claude' })
    expect(modePill({ ...HERE, isSilent: true, silentUntil: NOON + 12 * 60_000, isNight: true }, NOON).text).toBe('● Here · Silent 12m · Night')
  })

  test('the status line says only what differs from a quiet afternoon', () => {
    expect(statusText(HERE, null, NOON)).toBeUndefined()
    expect(statusText({ ...HERE, isSilent: true, silentUntil: null, presence: 'away' }, STOP, NOON)).toBe('▪ silent · away · stopped')
    expect(controlLine(STOP)).toMatchObject({ isHalted: true, text: '⏹ Stopped by owner: STOP from the phone · every session' })
    expect(controlLine({ ...STOP, action: 'resume' }).isHalted).toBe(false)
  })

  test('feed rows have fixed columns: a three-cell time, the glyph, a padded badge', () => {
    const notice: ModsNotice = { id: 'n1', level: 'error', title: 'CI failed', body: 'acme/shop\nmain', source: 'ci-watch', at: NOON - 5 * 60_000, targets: ['toast', 'phone'], held: false }
    expect(feedRow(notice, NOON)).toEqual({ when: ' 5m', glyph: '✗', tone: 'error', source: 'ci-watch', text: 'CI failed — acme/shop main', where: '→ phone' })
    expect(feedRow({ ...notice, held: true }, NOON).where).toBe('held for the morning')
    expect(['now', '59m', '3h', '2d'].map(text => text.length <= 3)).toEqual([true, true, true, true])
    expect(ago(30_000)).toBe('now')
    expect(badge('a-very-long-mod-name', 10)).toBe('a-very-lo…')
    expect(badge('ci-watch', 10)).toBe('ci-watch  ')
  })

  test('/hub status is aligned rows under the header line', () => {
    const report = statusReport({ mode: HERE, modeLine: 'here · interaction auto', control: null, channels: [], tabs: [], installed: EMPTY })
    expect(report.split('\n')).toEqual([
      '○━● plugboard',
      'Mode      here · interaction auto',
      'Work      running',
      'Channels  none registered (install a bridge such as whatsapp-bridge or desktop-notify)',
      'Tabs      1: home',
      'Mods      0 mods · 0 on the bus',
    ])
    expect(headerCounts(EMPTY, [], [])).toBe('0 mods · 0 tabs · 0 channels')
  })

  test('a tab carries its owner category glyph; an unknown owner falls back to the Slot', () => {
    expect(categoryOf('cost-meter')).toBe('cost')
    expect(glyphOf(categoryOf('cost-meter'))).toBe('◔')
    expect(categoryOf('someone-elses-mod')).toBe('core')
  })
})

// ── The panel on every surface ──────────────────────────────────────────────────────────────────────

const probe: Plugin = {
  name: 'probe',
  register(on) {
    on('tool.call', async ($, e, next) => {
      if (e.tool !== 'Bash' || !String(e.command).startsWith('probe ')) return next(e)
      const call = JSON.parse(String(e.command).slice(6)) as { method: string; input: never }
      try {
        let value: unknown
        switch (call.method) {
          case 'notify': value = await $.mods.notify(call.input); break
          case 'registerTab': value = await $.mods.registerTab(call.input); break
          case 'registerChannel': value = await $.mods.registerChannel(call.input); break
          case 'setMode': value = await $.mods.setMode(call.input); break
        }
        return { result: JSON.stringify({ value }) }
      } catch (error) {
        return { result: JSON.stringify({ error: String(error) }) }
      }
    })
  },
}

/** A second stand-in mod with no tab of its own: `bare {json}` registers its channel. */
const bare: Plugin = {
  name: 'bare',
  register(on) {
    on('tool.call', async ($, e, next) => {
      if (e.tool !== 'Bash' || !String(e.command).startsWith('bare ')) return next(e)
      const call = JSON.parse(String(e.command).slice(5)) as { input: never }
      return { result: JSON.stringify({ value: await $.mods.registerChannel(call.input) }) }
    })
  },
}

function world(on: On) {
  const clock = mock.clock(on, { now: NOON })
  mock.env(on, { HOME: '/home/me' })
  const files = new PathMap<string>()
  const statuses: (string | undefined)[] = []
  on('fs.read', ($, e) => (files.has(e.path) ? { value: files.get(e.path) ?? '' } : { deny: `ENOENT: ${e.path}` }))
  on('fs.write', ($, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.list', ($, e) => ({ deny: `ENOENT: ${e.path}` }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'sess-1234abcd' }))
  on('session.cwd', () => ({ value: '/work/shop' }))
  on('session.repo', () => ({ value: null }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '[]', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', ($, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.render', () => ({ type: 'Box', props: {}, children: [] }) as never)
  on('tool.call', () => ({ result: { stdout: 'ok', stderr: '', interrupted: false }, text: 'ok' }))
  return { clock, files, statuses }
}

const start = ($: Engine) => $.session.start({ cwd: '/work/shop', surface: 'terminal', isInteractive: true })

async function mods($: Engine, method: string, input: unknown = {}, as = 'probe'): Promise<{ value?: any; error?: string }> {
  const ran = await $.tool.call({ tool: 'Bash', command: `${as} ${JSON.stringify({ method, input })}` })
  return JSON.parse(String((ran as { result?: unknown }).result)) as { value?: any; error?: string }
}

const pane = (columns: number, rows = 40): RenderPropsOf['Pane'] => ({ title: 'Claude Mods', isFocused: true, bodyColumns: columns, placement: 'dock', scroll: { offset: 0, bodyRows: rows }, view: {} })

const SURFACES = [
  { surface: 'terminal', columns: 48, label: 'terminal, narrow' },
  { surface: 'terminal', columns: 160, label: 'terminal, wide' },
  { surface: 'desktop', columns: 120, label: 'desktop' },
  { surface: 'mobile', columns: 40, label: 'mobile' },
] as const

for (const { surface, columns, label } of SURFACES) {
  test(`the panel frame and Home on the ${label}`, { plugins: [probe] }, async ($, on) => {
    const w = world(on)
    await start($)
    await w.clock.settle()
    for (let i = 0; i < 11; i += 1) await mods($, 'registerTab', { id: `t${i}`, title: `Tab ${i}`, order: i })
    await mods($, 'registerChannel', { id: 'phone', title: 'WhatsApp', audience: 'me', delivery: 'push', status: 'connected' })
    await mods($, 'notify', { level: 'error', title: 'CI failed', body: 'acme/shop' })
    await w.clock.settle()
    const ui = await $.ui.mount({ plugin: 'mods-hub', surface, component: 'Pane', requestId: 'claude-mods', props: pane(columns) })
    const isTerminal = surface === 'terminal'

    // Header: plugboard's name and the mode as a pill; no counts and no credit line (docs/decisions/0003).
    expect(await ui.find({ type: 'Text', text: 'plugboard' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '● Here' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '0 mods · 11 tabs · 1 channel' })).toBeUndefined()
    // The mark and the tab icons: glyphs in the terminal, Svg elsewhere.
    // The mark is the first Svg off the terminal; the terminal draws glyphs only.
    const mark = await ui.find({ type: 'Svg' })
    if (isTerminal) expect(mark).toBeUndefined()
    else expect(mark?.props).toMatchObject({ alt: 'plugboard' })
    const tabSlot = JSON.stringify(await ui.find({ key: 'slot-tab-t0' }))
    expect(tabSlot.includes('"type":"Svg"')).toBe(!isTerminal)

    // Tabs: digits 0-9 on the pinned row; the tenth tab on goes behind More (a menu on the desktop, a dim second row
    // on the terminal, a fold on the phone); the shown one is the primary.
    expect((await ui.find({ key: 'tab-home' }))?.props).toMatchObject({ hotkey: '0', variant: 'primary' })
    expect((await ui.find({ key: 'tab-t8' }))?.props).toMatchObject({ hotkey: '9', dimColor: true, label: isTerminal ? '▦ Tab 8' : 'Tab 8' })
    if (surface === 'desktop') {
      expect(await ui.find({ key: 'tab-t9' })).toBeUndefined()
      expect((await ui.find({ key: 'tab-more' }))?.props).toMatchObject({ value: '·more', options: [{ label: 'More · 2' }, { value: 't9' }, { value: 't10' }] })
    } else if (surface === 'mobile') {
      expect(await ui.find({ key: 'tab-t9' })).toBeUndefined()
      await ui.press({ key: 'tab-more' })
      expect(await ui.find({ key: 'tab-t9' })).toBeDefined()
      expect((await ui.find({ key: 'tab-t9' }))?.props.hotkey).toBeUndefined()
      await ui.press({ key: 'tab-more' })
    } else {
      const tenth = await ui.find({ key: 'tab-t9' })
      expect(tenth).toBeDefined()
      expect(tenth?.props.hotkey).toBeUndefined()
    }

    // Mode as segmented controls, the current value the primary.
    expect(chosen(await ui.find({ key: 'interaction-auto' }))).toBe(true)
    expect(chosen(await ui.find({ key: 'interaction-off' }))).toBe(false)
    expect(chosen(await ui.find({ key: 'presence-here' }))).toBe(true)

    // Channels with a health dot (under Home's More); the feed row with its time, glyph and badge, one line each.
    await openMore(ui)
    expect(await ui.find({ type: 'Text', text: 'WhatsApp' })).toBeDefined()
    const dot = JSON.stringify(await ui.find({ key: 'dot-phone' }))
    expect(dot).toContain(isTerminal ? '●' : '"alt":"connected"')
    const row = await ui.find({ type: 'Text', text: 'CI failed — acme/shop' })
    expect(row?.props).toMatchObject({ wrap: 'truncate-end' })
    expect(await ui.find({ type: 'Text', text: 'now' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '✗' })).toBeDefined()

    // The control strip: Pause holds the work in this session; the strip keeps its one line and offers Resume.
    await ui.press({ key: 'control-pause' })
    expect(await ui.find({ key: 'resume' })).toBeDefined()
    expect(await ui.find({ key: 'control-pause' })).toBeUndefined()
    expect(w.statuses.at(-1)).toBe('▪ paused')
    await ui.press({ key: 'resume' })
    expect(await ui.find({ key: 'control-pause' })).toBeDefined()
    expect(w.statuses.at(-1)).toBeUndefined()

    // A segment press changes the shared prefs; the pill follows Silent.
    await ui.press({ key: 'silent-on' })
    expect(chosen(await ui.find({ key: 'silent-on' }))).toBe(true)
    expect(await ui.find({ type: 'Text', text: '● Here · Silent' })).toBeDefined()
    expect(w.statuses.at(-1)).toBe('▪ silent')
    await ui.unmount()
  })
}

test('empty states: no channels, nothing in Recent, a tab whose owner draws nothing', { plugins: [probe] }, async ($, on) => {
  const w = world(on)
  await start($)
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'mods-hub', surface: 'desktop', component: 'Pane', requestId: 'claude-mods', props: pane(100) })
  expect(await ui.find({ type: 'Text', text: "Nothing yet. Notifications and other mods' toasts land here." })).toBeDefined()
  await openMore(ui)
  expect(await ui.find({ type: 'Text', text: 'No channels yet: whatsapp-bridge, telegram-bridge, slack-bridge or desktop-notify reach you away from the terminal.' })).toBeDefined()
  await mods($, 'registerTab', { id: 'quiet', title: 'Quiet', command: 'quiet' })
  await w.clock.settle()
  await ui.press({ key: 'tab-quiet' })
  expect(await ui.find({ type: 'Text', text: 'Quiet has nothing to show here yet.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '/quiet opens it.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'by probe · full view: /quiet' })).toBeDefined()
  await ui.unmount()
})

// ── Never past the edge: long hints, many tabs, long Recent rows ───────────────────────────────────

/** The 25 tabs of a full install, by the order convention (docs/ARCHITECTURE.md). */
const MANY_TABS = [
  'Advisor', 'Router', 'Mission Control', 'Autopilot', 'Workflows', 'Brain', 'Guardian', 'Channels', 'Cost', 'Context',
  'Tests', 'Errors', 'Slack', 'Discord', 'Issues', 'Telegram', 'Queue', 'Team', 'Calendar', 'Changes', 'Files', 'Tasks',
  'Timeline', 'Notes', 'Stats',
].map((title, index) => ({ id: title.toLowerCase().replace(/\s+/g, '-'), title, order: (index + 1) * 10 }))

const LONG_HINT = 'Set the sender address (`from`), for example "Acme Studio <digest@acme.studio>", and an API key in the plugin options, then run /email-digest test to send yourself one.'

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown }

/** Every element of a drawn tree, depth first, with the plain text each Text shows. */
function walk(tree: unknown, out: { type: string; props: Record<string, unknown>; text: string }[] = []) {
  if (tree === null || typeof tree !== 'object') return out
  if (Array.isArray(tree)) {
    for (const child of tree) walk(child, out)
    return out
  }
  const node = tree as Node
  const textOf = (value: unknown): string =>
    typeof value === 'string' || typeof value === 'number' ? String(value) : Array.isArray(value) ? value.map(textOf).join('') : value !== null && typeof value === 'object' ? textOf((value as Node).children) : ''
  out.push({ type: String(node.type), props: node.props ?? {}, text: node.type === 'Text' ? textOf(node.children) : '' })
  walk(node.children, out)
  return out
}

test('fit cuts to the cells with an ellipsis; the tab layout pins 0-9 and fits the terminal row', () => {
  expect(fit('short', 10)).toBe('short')
  expect(fit('a  long\nline of text', 8)).toBe('a long…')
  expect([...fit('x'.repeat(500), 40)].length).toBe(40)
  const tabs = MANY_TABS.map(tab => ({ ...tab, owner: 'someone' }))
  for (const columns of [56, 96, 180]) {
    const layout = tabLayout(tabs, { currentId: 'stats', columns, isRow: true, labelOf: tab => `▦ ${tab.title}` })
    expect(layout.pinned.map(tab => tab.title)).toEqual(MANY_TABS.slice(0, 9).map(tab => tab.title))
    expect(layout.overflow).toHaveLength(16)
    // The second row and its `+N more ▾` fit; the shown tab (the last one) is always on it.
    const used = layout.shown.reduce((sum, tab, index) => sum + tab.title.length + 2 + (index === 0 ? 0 : 2), 0)
    expect(used + (layout.hidden.length === 0 ? 0 : 10)).toBeLessThanOrEqual(columns)
    expect(layout.shown.map(tab => tab.id)).toContain('stats')
    expect(layout.shown.length + layout.hidden.length).toBe(16)
  }
  const menu = tabLayout(tabs, { currentId: undefined, columns: 100, isRow: false, labelOf: tab => tab.title })
  expect(menu.shown).toEqual([])
  expect(menu.hidden).toHaveLength(16)
})

const WIDE = [
  { surface: 'desktop', columns: 96, label: 'desktop side panel (about 800px)' },
  { surface: 'terminal', columns: 56, label: 'terminal at 56 columns' },
  { surface: 'terminal', columns: 180, label: 'terminal at 180 columns' },
  { surface: 'mobile', columns: 40, label: 'phone' },
] as const

for (const { surface, columns, label } of WIDE) {
  test(`nothing runs past the edge on the ${label}: long channel hints, 25 tabs, long Recent rows`, { plugins: [probe, bare] }, async ($, on) => {
    const w = world(on)
    await start($)
    await w.clock.settle()
    for (const tab of MANY_TABS) await mods($, 'registerTab', tab)
    await mods($, 'registerChannel', { id: 'email', title: 'Email digest', audience: 'me', delivery: 'pull', status: 'unconfigured', detail: LONG_HINT }, 'bare')
    await mods($, 'registerChannel', { id: 'slack', title: 'Slack', audience: 'team', delivery: 'push', status: 'unconfigured', detail: 'No Slack credentials: set the botToken and channelId options, or run /slack-bridge setup to paste them.' })
    await mods($, 'registerChannel', { id: 'telegram', title: 'Telegram', audience: 'me', delivery: 'push', status: 'error', detail: 'The bot token was refused by api.telegram.org (401 Unauthorized); make a new one with @BotFather.' })
    await mods($, 'registerChannel', { id: 'desktop', title: 'Desktop', audience: 'me', delivery: 'push', status: 'connected' })
    const updated = Array.from({ length: 12 }, (_, i) => `mod-number-${i} 1.0.${i} → 1.0.${i + 1}`).join(', ')
    await mods($, 'notify', { level: 'success', title: `Updated ${updated}. Run /reload-plugins to apply.` })
    await w.clock.settle()
    const ui = await $.ui.mount({ plugin: 'mods-hub', surface, component: 'Pane', requestId: 'claude-mods', props: pane(columns, 60) })

    const elements = walk(await ui.drawn())
    // Every one-line Text is cut to the pane; the texts that wrap do so on purpose and stay within two lines.
    for (const one of elements.filter(el => el.type === 'Text')) {
      const cells = [...one.text].length
      if (one.props.wrap === 'wrap') expect(cells).toBeLessThanOrEqual(2 * columns)
      else expect(cells).toBeLessThanOrEqual(columns)
    }
    // Every Box that grows into the rest of its row may shrink below its text (the desktop's flex needs minWidth 0).
    for (const box of elements.filter(el => el.type === 'Box' && el.props.flexGrow === 1)) expect(box.props.minWidth).toBe(0)

    // Channels (under Home's More): a short state in the row, the hint dim and wrapping under it, a switch drawn like the mode's segments.
    await openMore(ui)
    expect(await ui.find({ type: 'Text', text: 'Not set up' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Error$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Connected$/ })).toBeDefined()
    const hint = await ui.find({ type: 'Text', text: /^Set the sender address/ })
    expect(hint?.props).toMatchObject({ dimColor: true, wrap: 'wrap' })
    expect(await ui.find({ type: 'Button', text: /^\[o(n|ff)\]$/ })).toBeUndefined()
    expect(chosen(await ui.find({ key: 'channel-email-on' }))).toBe(true)
    expect(await ui.find({ key: 'setup-email' })).toBeDefined()
    expect(await ui.find({ key: 'setup-telegram' })).toBeDefined()
    expect(await ui.find({ key: 'setup-desktop' })).toBeUndefined()
    await ui.press({ key: 'channel-email-off' })
    expect(chosen(await ui.find({ key: 'channel-email-off' }))).toBe(true)
    expect(JSON.parse(w.files.get('/home/me/.claude/claude-mods/hub/prefs.json') ?? '{}').channels?.email?.isEnabled).toBe(false)

    // Set up with no tab of the owner's: the whole hint unfolds with where the options live; again, it folds.
    await ui.press({ key: 'setup-email' })
    expect(await ui.find({ type: 'Text', text: LONG_HINT })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Its options: /plugin, then bare.' })).toBeDefined()
    await ui.press({ key: 'setup-email' })
    expect(await ui.find({ type: 'Text', text: 'Its options: /plugin, then bare.' })).toBeUndefined()

    // Recent: one line, cut with an ellipsis.
    const recent = await ui.find({ type: 'Text', text: /^Updated mod-number-0/ })
    expect(recent?.props).toMatchObject({ wrap: 'truncate-end' })
    expect(String(recent?.text).endsWith('…')).toBe(true)

    // Tabs: 0-9 pinned, the rest behind More.
    expect((await ui.find({ key: 'tab-cost' }))?.props).toMatchObject({ hotkey: '9' })
    expect((await ui.find({ key: 'tab-context' }))?.props.hotkey).toBeUndefined()
    if (surface === 'desktop') {
      expect(await ui.find({ key: 'tab-stats' })).toBeUndefined()
      await (ui as unknown as { select: (target: { key: string; value: string }) => Promise<unknown> }).select({ key: 'tab-more', value: 'stats' })
      expect((await ui.find({ key: 'tab-more' }))?.props).toMatchObject({ value: 'stats' })
      expect(await ui.find({ type: 'Text', text: 'Stats has nothing to show here yet.' })).toBeDefined()
    } else {
      if ((await ui.find({ key: 'tab-more' })) !== undefined) await ui.press({ key: 'tab-more' })
      expect(await ui.find({ key: 'tab-stats' })).toBeDefined()
      await ui.press({ key: 'tab-stats' })
      expect(await ui.find({ type: 'Text', text: 'Stats has nothing to show here yet.' })).toBeDefined()
      // A tab press folds More again; the shown tab stays on the bar (the terminal's second row, the phone's More).
      if (surface === 'terminal') expect((await ui.find({ key: 'tab-stats' }))?.props).toMatchObject({ variant: 'primary' })
      else expect((await ui.find({ key: 'tab-more' }))?.props).toMatchObject({ label: 'Stats ▾' })
    }
    // Set up of a channel whose owner has a tab opens that tab in the panel.
    await ui.press({ key: 'tab-home' })
    await openMore(ui)
    await ui.press({ key: 'setup-slack' })
    expect(await ui.find({ type: 'Text', text: 'CHANNELS' })).toBeUndefined()
    await ui.unmount()
  })
}

// ── Home: Otto's cards, the problems line and More (docs/decisions/0003) ──────────────────────────

describe('what needs you', () => {
  const channel = (id: string, status: ModsChannel['status'], detail?: string): ModsChannel => ({ id, title: id, owner: `${id}-bridge`, audience: 'me', delivery: 'push', status, ...(detail === undefined ? {} : { detail }), at: NOON }) as ModsChannel
  const error = (id: string, minutesAgo: number): ModsNotice => ({ id, level: 'error', title: `Broke ${id}`, source: 'ci-watch', at: NOON - minutesAgo * 60_000, targets: ['toast'], held: false })
  const base = { isChannelOn: () => true, tabs: [], later: [], now: NOON }

  test('errors of the last hour first, newest first; then failed channels, then channels to set up', () => {
    const items = needsYou({ ...base, channels: [channel('mail', 'unconfigured'), channel('tg', 'error', 'Token refused'), channel('desk', 'connected')], inbox: [error('old', 61), error('a', 30), error('b', 5)] }).shown
    expect(items.map(item => item.key)).toEqual(['n:b', 'n:a', 'c:tg:error', 'c:mail:unconfigured'])
    expect(items[2]).toMatchObject({ level: 'error', text: "tg has a problem.", detail: 'Token refused', fix: { label: 'Set it up', channelId: 'tg' } })
    expect(items[3]).toMatchObject({ level: 'warning', text: "mail isn't set up.", detail: "So I can't reach you there when you're away." })
    // An error with no tab of its source's has nothing to fix here: only Got it.
    expect(items[0]?.fix).toBeNull()
  })

  test('a source with a tab gets Open; a switched-off channel and the cards put aside drop out', () => {
    const tabs = [{ id: 'ci', title: 'CI', owner: 'ci-watch', order: 1 }]
    const { shown, aside } = needsYou({ ...base, tabs, isChannelOn: id => id !== 'mail', later: ['c:tg:error', 'n:gone'], channels: [channel('mail', 'unconfigured'), channel('tg', 'error')], inbox: [error('a', 1)] })
    expect(shown.map(item => item.key)).toEqual(['n:a'])
    expect(shown[0]?.fix).toEqual({ label: 'Open', tabId: 'ci' })
    // Put aside: counted only while the card still exists (n:gone is not).
    expect(aside.map(item => item.key)).toEqual(['c:tg:error'])
  })

  test('the problems line: all quiet, how many need you, and how many wait for later', () => {
    expect(problemsLine(0, 0)).toEqual({ text: 'All quiet.', tone: 'success' })
    expect(problemsLine(1, 0)).toEqual({ text: '⚠ 1 thing needs you.', tone: 'warning' })
    expect(problemsLine(3, 2).text).toBe('⚠ 3 things need you. · 2 for later')
    expect(problemsLine(0, 2).text).toBe('Nothing new. · 2 for later')
  })
})

test('Home on the terminal: problems line, work line, two cards then more, Later and Show all, Set it up opens More', { plugins: [probe] }, async ($, on) => {
  const w = world(on)
  await start($)
  await w.clock.settle()
  await mods($, 'registerChannel', { id: 'phone', title: 'WhatsApp', audience: 'me', delivery: 'push', status: 'unconfigured', detail: 'Scan the QR code to link your phone.' })
  await mods($, 'registerChannel', { id: 'tg', title: 'Telegram', audience: 'me', delivery: 'push', status: 'error', detail: 'The bot token was refused.' })
  await mods($, 'registerChannel', { id: 'desk', title: 'Desktop', audience: 'me', delivery: 'push', status: 'connected' })
  await mods($, 'notify', { level: 'error', title: 'CI failed', body: 'acme/shop' })
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'mods-hub', surface: 'terminal', component: 'Pane', requestId: 'claude-mods', props: pane(56, 60) })

  // The first two lines: what needs you, then the work with Pause and Stop.
  expect(await ui.find({ type: 'Text', text: '⚠ 3 things need you.' })).toBeDefined()
  expect(await ui.find({ key: 'control-pause' })).toBeDefined()
  expect(await ui.find({ key: 'control-stop' })).toBeDefined()
  // Two cards, errors first, each framed in its level's colour; the third waits behind Show.
  expect((await ui.find({ key: 'card-c:tg:error' }))?.props).toMatchObject({ borderStyle: 'round', borderColor: 'error' })
  expect(await ui.find({ type: 'Text', text: 'The bot token was refused.' })).toBeDefined()
  expect(await ui.find({ key: 'card-c:phone:unconfigured' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '+1 more' })).toBeDefined()
  await ui.press({ key: 'cards-all' })
  expect(await ui.find({ key: 'card-c:phone:unconfigured' })).toBeDefined()
  expect((await ui.find({ key: 'fix-c:phone:unconfigured' }))?.props).toMatchObject({ label: 'Set it up', variant: 'primary' })

  // Later: the card leaves, the line counts it; Show all brings it back.
  await ui.press({ key: 'later-c:tg:error' })
  expect(await ui.find({ key: 'card-c:tg:error' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '⚠ 2 things need you. · 1 for later' })).toBeDefined()
  await ui.press({ key: 'later-show' })
  expect(await ui.find({ key: 'card-c:tg:error' })).toBeDefined()

  // Quick settings stay one press each, Off before On.
  expect(await ui.find({ type: 'Text', text: 'QUICK SETTINGS' })).toBeDefined()
  expect(chosen(await ui.find({ key: 'interaction-auto' }))).toBe(true)

  // Set it up for a channel whose owner has no tab: More opens with its hint unfolded.
  expect(await ui.find({ type: 'Text', text: 'CHANNELS' })).toBeUndefined()
  await ui.press({ key: 'fix-c:phone:unconfigured' })
  expect(await ui.find({ type: 'Text', text: 'CHANNELS' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'Its options: /plugin, then probe.' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'WHERE NOTICES GO' })).toBeDefined()
  await ui.press({ key: 'home-more' })
  expect(await ui.find({ type: 'Text', text: 'CHANNELS' })).toBeUndefined()
  await ui.unmount()
})

// ── Quick settings for every plugged-in feature (docs/decisions/0003) ──────────────────────────────

const ROWS = [
  { key: 'theme', label: 'Theme', kind: 'choice', value: 'dark', options: ['dark', 'light'], provider: { plugin: 'engine', tier: 'core' }, isLocked: false },
  { key: 'mods-hub.idleMinutes', label: 'Idle after (minutes)', kind: 'number', value: 10, provider: { plugin: 'mods-hub', tier: 'local' }, isLocked: false },
  { key: 'probe.marks', label: 'Marks', description: 'A mark on each reply.', kind: 'boolean', value: true, provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
  { key: 'probe.shape', label: 'Reply shape', kind: 'choice', value: 'Short', options: ['Short', 'Normal', 'Long'], provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
  { key: 'probe.style', label: 'Style', kind: 'choice', value: 'a', options: ['a', 'b', 'c', 'd'], provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
  { key: 'probe.depth', label: 'Depth', kind: 'number', value: 3, provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
  { key: 'probe.apiKey', label: 'API key', kind: 'text', value: 'sk-123', provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
  { key: 'probe.team', label: 'Team', kind: 'text', value: 'acme', provider: { plugin: 'probe', tier: 'managed' }, isLocked: true },
  { key: 'other@inline.flag', label: 'Flag', kind: 'boolean', value: false, provider: { plugin: 'other@inline', tier: 'local' }, isLocked: false },
] as const

describe('features\' quick settings', () => {
  const settings = toFeatureSettings(ROWS as never)

  test('only the plugins\' own rows, never Claude Code\'s or the hub\'s; names lose their @suffix', () => {
    expect(settings.map(setting => setting.key)).toEqual(['probe.marks', 'probe.shape', 'probe.style', 'probe.depth', 'probe.apiKey', 'probe.team', 'other@inline.flag'])
    expect(settings.at(-1)?.plugin).toBe('other')
  })

  test('grouped by feature, only the ones plugged in (hello or a tab)', () => {
    expect(settingsOfPluggedIn(settings, new Set(['probe'])).map(group => [group.plugin, group.settings.length])).toEqual([['probe', 6]])
    expect(settingsOfPluggedIn(settings, new Set(['other@inline', 'probe'])).map(group => group.plugin)).toEqual(['other', 'probe'])
    expect(settingsOfPluggedIn(settings, new Set())).toEqual([])
  })

  test('a secret never shows; many choices step round', () => {
    const byKey = (key: string) => settings.find(setting => setting.key === key)!
    expect(shownValue(byKey('probe.apiKey'))).toBe('••• set')
    expect(shownValue({ ...byKey('probe.apiKey'), value: '' })).toBe('not set')
    expect(shownValue(byKey('probe.team'))).toBe('acme')
    expect(nextChoice(byKey('probe.style'))).toBe('b')
    expect(nextChoice({ ...byKey('probe.style'), value: 'd' })).toBe('a')
  })
})

test('a plugged-in feature\'s settings fold under its name and change in one press', { plugins: [probe] }, async ($, on) => {
  const w = world(on)
  const sets: { key: string; value: unknown }[] = []
  let rows = ROWS.map(row => ({ ...row })) as Record<string, unknown>[]
  let lists = 0
  const written: string[] = []
  const installedWrites: string[] = []
  on('state.set', ($, e, next) => {
    if (e.plugin === 'mods-hub') written.push(e.key)
    if (e.plugin === 'mods-hub' && e.key === 'installed') installedWrites.push(JSON.stringify(e.value))
    return next(e)
  })
  on('config.list', () => {
    lists += 1
    return { value: rows } as never
  })
  on('config.set', ($$, e) => {
    sets.push({ key: e.key, value: e.value })
    rows = rows.map(row => (row.key === e.key ? { ...row, value: e.value } : row))
    return { value: e.value } as never
  })
  await start($)
  await w.clock.settle()
  // Plugged in by owning a tab (saying hello counts too).
  await mods($, 'registerTab', { id: 'probe-tab', title: 'Probe' })
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'mods-hub', surface: 'terminal', component: 'Pane', requestId: 'claude-mods', props: pane(56, 80) })

  // Folded: the feature's name, how many settings, Show.
  expect(lists).toBeGreaterThan(0)
  expect(await ui.find({ type: 'Text', text: 'probe' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '· 6 settings' })).toBeDefined()
  expect(await ui.find({ key: 'cfg-probe.marks-on' })).toBeUndefined()
  // A feature that is not plugged in, and the hub's own settings, never show.
  expect(await ui.find({ key: 'feature-other' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Idle after (minutes)' })).toBeUndefined()

  await ui.press({ key: 'feature-fold-probe' })
  expect(chosen(await ui.find({ key: 'cfg-probe.marks-on' }))).toBe(true)
  expect(chosen(await ui.find({ key: 'cfg-probe.marks-off' }))).toBe(false)
  expect(await ui.find({ type: 'Text', text: 'A mark on each reply.' })).toBeDefined()
  expect(chosen(await ui.find({ key: 'cfg-probe.shape-Short' }))).toBe(true)
  expect((await ui.find({ key: 'cfg-probe.style-next' }))?.props).toMatchObject({ label: 'a ▸' })
  expect(await ui.find({ type: 'Text', text: '••• set · change it in /config' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'acme · set by your admin' })).toBeDefined()
  expect(await ui.find({ key: 'cfg-probe.team-row' })).toBeDefined()

  // One press each: on/off, a choice, a step, a number.
  await ui.press({ key: 'cfg-probe.marks-off' })
  await ui.press({ key: 'cfg-probe.shape-Long' })
  await ui.press({ key: 'cfg-probe.style-next' })
  await ui.press({ key: 'cfg-probe.depth-up' })
  expect(sets).toEqual([
    { key: 'probe.marks', value: false },
    { key: 'probe.shape', value: 'Long' },
    { key: 'probe.style', value: 'b' },
    { key: 'probe.depth', value: 4 },
  ])
  await w.clock.settle()
  expect(chosen(await ui.find({ key: 'cfg-probe.marks-off' }))).toBe(true)
  expect(JSON.stringify(await ui.find({ key: 'cfg-probe.depth-row' }))).toContain('"children":["4"]')
  await ui.unmount()
})

test('a channel put aside while not set up comes back when it fails', () => {
  const ch = (status: ModsChannel['status']) => [{ id: 'wa', title: 'WhatsApp', owner: 'wa-bridge', audience: 'me', delivery: 'push', status } as ModsChannel]
  const base = { isChannelOn: () => true, tabs: [], inbox: [], later: ['c:wa:unconfigured'], now: NOON }
  expect(needsYou({ ...base, channels: ch('unconfigured') }).shown).toEqual([])
  expect(needsYou({ ...base, channels: ch('error') }).shown.map(item => item.text)).toEqual(['WhatsApp has a problem.'])
})

test('a feature setting reads in full: its whole name, its control beside it, its whole description under it', { plugins: [probe] }, async ($, on) => {
  const w = world(on)
  const label = 'Compact and restart after the handoff'
  const description = 'Once the handoff is written and the turn ends, the session compacts and starts again from the handoff, so nothing is lost.'
  on('config.list', () => ({ value: [
    { key: 'probe.compact', label, description, kind: 'boolean', value: true, provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
    { key: 'probe.mode', label: 'Permission mode after restart', description: 'The mode a restarted session opens in.', kind: 'choice', value: 'auto', options: ['auto', 'default', 'plan', 'acceptEdits'], provider: { plugin: 'probe', tier: 'local' }, isLocked: false },
  ] }) as never)
  on('config.set', ($$, e) => ({ value: e.value }) as never)
  await start($)
  await w.clock.settle()
  await mods($, 'registerTab', { id: 'probe-tab', title: 'Probe' })
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'mods-hub', surface: 'terminal', component: 'Pane', requestId: 'claude-mods', props: pane(56, 80) })
  await ui.press({ key: 'feature-fold-probe' })
  // Never cut to "Compact and re…": the name and the description are whole, wrapping instead.
  expect((await ui.find({ type: 'Text', text: label }))?.props).toMatchObject({ wrap: 'wrap' })
  expect(await ui.find({ type: 'Text', text: description })).toBeDefined()
  expect(JSON.stringify(await ui.drawn())).not.toContain('Compact and re…')
  // A choice with many values says what it steps through.
  expect(await ui.find({ type: 'Text', text: 'The mode a restarted session opens in. Press to change: auto · default · plan · acceptEdits' })).toBeDefined()
  expect(chosen(await ui.find({ key: 'cfg-probe.compact-on' }))).toBe(true)
  await ui.unmount()
})
