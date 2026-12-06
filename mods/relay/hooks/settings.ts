import type { RelayKind, RelayRule } from '../types'
import { INBOX_DEFAULTS, SENDER_LINE_DEFAULT_MINUTES } from './constants'
import { isFullPath, isInside, slashed } from './shared/paths'

/** The kinds, in the order the README and /relay status list them. */
export const KINDS: readonly RelayKind[] = ['permission', 'blocked', 'question', 'done', 'result', 'notice']
const RULES: readonly RelayRule[] = ['off', 'always', 'away']
/** `result`'s default: it follows `done`, so a person who set done keeps getting plugins' results (relay-phone-v1, 8). */
export const SAME_AS_DONE = 'same as done'

/** One app's bot settings, read by the app's prefix: `telegramToken`, `telegramProjectTokens`, `telegramOwnerId`. */
export type BotSettings = {
  /** The default token (R11). */
  token: string
  /** Project tokens: the folder and its token (R12), longest folder first. */
  projects: { folder: string; token: string }[]
  /** The owner's numeric user id, from the settings alone (R22); '' when unset or not a number. */
  ownerId: string
  /** Bots used only as inboxes (`<app>InboxTokens`, comma-separated): they belong to no session (inbox v1). */
  inbox: string[]
}

/** One bot of `inboxRoutes`: its username (no @), the plugins it serves in order, and its `*` default. */
export type InboxRoute = { bot: string; plugins: string[]; fallback: string | undefined }

/** The inbox's settings (docs/design/relay-inbox-v1.md, "Settings"). */
export type InboxSettings = {
  routes: InboxRoute[]
  collectMinutes: number
  aboutMs: number
  giveUpMs: number
  /** The reactions on a saved and on a done item; '' sends none. */
  savedReaction: string
  doneReaction: string
}

export type Settings = {
  /** The main switch (R15). */
  enabled: boolean
  /** One switch per kind (R14, R16). */
  kinds: Record<RelayKind, RelayRule>
  /** Whether `result` is following `done` (unset, or `same as done`), for /relay status and /relay inbox. */
  isResultAsDone: boolean
  /** A turn shorter than this sends no "done" message. */
  doneAfterMs: number
  /** 👍, 👎 and 📝 Note under plugins' notices (R23), off until the owner turns it on; notes and reactions are saved either way. */
  feedback: boolean
  /** A plugin's "from <plugin>" line is left off its next messages to a chat for this long (0: on every message). */
  senderLineMs: number
  /** What was wrong in the values, in words that never quote a token. */
  problems: string[]
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '')

/** The core's switches. Anything unknown is off: nothing reaches the owner until they turn it on (R14). */
export function readSettings(options: Readonly<Record<string, unknown>>): Settings {
  const problems: string[] = []
  const kinds = {} as Record<RelayKind, RelayRule>
  const isResultAsDone = (text(options.result) || SAME_AS_DONE) === SAME_AS_DONE
  for (const kind of KINDS) {
    const value = kind === 'result' && isResultAsDone ? text(options.done) || 'off' : text(options[kind]) || 'off'
    if (kind === 'result' && isResultAsDone) {
      kinds.result = RULES.find(one => one === value) ?? 'off'
      continue
    }
    const rule = RULES.find(one => one === value)
    if (rule === undefined) problems.push(`${kind} must be off, always or away${kind === 'result' ? ` or ${SAME_AS_DONE}` : ''} (read as off)`)
    kinds[kind] = rule ?? 'off'
  }
  const seconds = Number(options.doneAfterSeconds ?? 60)
  if (!Number.isFinite(seconds) || seconds < 0) problems.push('doneAfterSeconds must be 0 or more (read as 60)')
  const senderMinutes = numberOr(options.senderLineMinutes, SENDER_LINE_DEFAULT_MINUTES, 'senderLineMinutes', 0, problems)
  return {
    enabled: options.enabled === true,
    kinds,
    isResultAsDone,
    doneAfterMs: (Number.isFinite(seconds) && seconds >= 0 ? seconds : 60) * 1000,
    feedback: options.feedback === true,
    senderLineMs: senderMinutes * 60_000,
    problems,
  }
}

/** One app's bot settings. A pair without `=` or a folder that is not absolute is skipped and named in `problems`. */
export function readBot(options: Readonly<Record<string, unknown>>, app: string, problems: string[] = []): BotSettings {
  const projects: BotSettings['projects'] = []
  const pairs = text(options[`${app}ProjectTokens`]).split(',').map(pair => pair.trim()).filter(pair => pair !== '')
  pairs.forEach((pair, index) => {
    const cut = pair.lastIndexOf('=')
    const folder = cut > 0 ? slashed(pair.slice(0, cut).trim()) : ''
    const token = cut > 0 ? pair.slice(cut + 1).trim() : ''
    if (folder === '' || token === '') problems.push(`${app}ProjectTokens: pair ${index + 1} is not <folder>=<token> (skipped)`)
    else if (!isFullPath(folder)) problems.push(`${app}ProjectTokens: pair ${index + 1} needs a full folder path (skipped)`)
    else projects.push({ folder, token })
  })
  const owner = text(options[`${app}OwnerId`])
  if (owner !== '' && !/^\d{1,20}$/.test(owner)) problems.push(`${app}OwnerId must be your numeric user id (read as unset)`)
  return {
    token: text(options[`${app}Token`]),
    projects: projects.sort((a, b) => b.folder.length - a.folder.length),
    ownerId: /^\d{1,20}$/.test(owner) ? owner : '',
    inbox: [...new Set(text(options[`${app}InboxTokens`]).split(/[\s,]+/).filter(token => token !== ''))],
  }
}

/** A plugin's name as inboxRoutes, mail and done files spell it. */
const PLUGIN_NAME = /^[A-Za-z0-9][\w.-]{0,39}$/

const numberOr = (value: unknown, fallback: number, name: string, min: number, problems: string[]): number => {
  if (value === undefined || value === '') return fallback
  const read = Number(value)
  if (Number.isFinite(read) && read >= min) return read
  problems.push(`${name} must be a number of at least ${min} (read as ${fallback})`)
  return fallback
}

/**
 * The inbox settings. `inboxRoutes` is `@bot=plugin,plugin*; @bot2=plugin`: one entry per bot, `*` marking its default.
 * An entry that does not read is skipped and named in `problems`, as the tokens' pairs are.
 */
export function readInboxSettings(options: Readonly<Record<string, unknown>>, problems: string[] = []): InboxSettings {
  const routes: InboxRoute[] = []
  const entries = text(options.inboxRoutes).split(/[;\n]/).map(entry => entry.trim()).filter(entry => entry !== '')
  entries.forEach((entry, index) => {
    const cut = entry.indexOf('=')
    const bot = (cut > 0 ? entry.slice(0, cut) : '').trim().replace(/^@/, '')
    const names = (cut > 0 ? entry.slice(cut + 1) : '').split(',').map(name => name.trim()).filter(name => name !== '')
    const where = `inboxRoutes: entry ${index + 1}`
    if (!/^\w{3,64}$/.test(bot) || names.length === 0) return void problems.push(`${where} is not @bot=plugin,plugin (skipped)`)
    if (routes.some(one => one.bot.toLowerCase() === bot.toLowerCase())) return void problems.push(`${where} names @${bot} again (skipped)`)
    const defaults = names.filter(name => name.endsWith('*')).map(name => name.slice(0, -1).trim())
    const plugins = [...new Set(names.map(name => name.replace(/\*$/, '').trim()))]
    const bad = plugins.filter(name => !PLUGIN_NAME.test(name))
    if (bad.length > 0) return void problems.push(`${where}: "${bad[0]}" is not a plugin name (skipped)`)
    if (defaults.length > 1) problems.push(`${where} marks more than one default with * (the first counts)`)
    routes.push({ bot, plugins, fallback: defaults[0] })
  })
  const reaction = (value: unknown, fallback: string): string => (value === undefined ? fallback : text(value))
  return {
    routes,
    collectMinutes: Math.round(numberOr(options.inboxCollectMinutes, INBOX_DEFAULTS.collectMinutes, 'inboxCollectMinutes', 1, problems)),
    aboutMs: numberOr(options.inboxAboutMinutes, INBOX_DEFAULTS.aboutMinutes, 'inboxAboutMinutes', 0, problems) * 60_000,
    giveUpMs: numberOr(options.inboxGiveUpHours, INBOX_DEFAULTS.giveUpHours, 'inboxGiveUpHours', 0, problems) * 3_600_000,
    savedReaction: reaction(options.inboxSavedReaction, INBOX_DEFAULTS.savedReaction),
    doneReaction: reaction(options.inboxDoneReaction, INBOX_DEFAULTS.doneReaction),
  }
}

/** The route of a bot, by its username (Telegram's are case-insensitive). */
export const routeOf = (routes: readonly InboxRoute[], username: string): InboxRoute | undefined =>
  routes.find(one => one.bot.toLowerCase() === username.replace(/^@/, '').toLowerCase())

/** The person's home folder (HOME, else USERPROFILE, else HOMEDRIVE and HOMEPATH): shared with the hub (shared/paths.ts). */
export { homeOf } from './shared/paths'

/** The token a session uses: the project pair whose folder holds its working folder, else the default (R11, R12). */
export function tokenFor(bot: BotSettings, cwd: string, home: string): { token: string; folder?: string } {
  const at = (folder: string): string => (folder.startsWith('~') ? `${home.replace(/\/+$/, '')}${folder.slice(1)}` : folder)
  // `/` and `\\` alike, and a Windows drive path without case, so C:\\Work\\shop is inside a pair for C:/work/shop.
  const pair = bot.projects.find(one => isInside(cwd, at(one.folder)))
  return pair === undefined ? { token: bot.token } : { token: pair.token, folder: pair.folder }
}

/** Every token set for an app, the default first, then projects', then inbox bots', each with where it applies (for /relay status). */
export const allTokens = (bot: BotSettings): { where: string; token: string }[] => [
  ...(bot.token === '' ? [] : [{ where: 'default', token: bot.token }]),
  ...bot.projects.map(one => ({ where: one.folder, token: one.token })),
  ...bot.inbox.map(token => ({ where: 'inbox', token })),
]
