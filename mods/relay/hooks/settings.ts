import type { RelayKind, RelayRule } from '../types'

/** The kinds, in the order the README and /relay status list them. */
export const KINDS: readonly RelayKind[] = ['permission', 'blocked', 'question', 'done', 'notice']
const RULES: readonly RelayRule[] = ['off', 'always', 'away']

/** One app's bot settings, read by the app's prefix: `telegramToken`, `telegramProjectTokens`, `telegramOwnerId`. */
export type BotSettings = {
  /** The default token (R11). */
  token: string
  /** Project tokens: the folder and its token (R12), longest folder first. */
  projects: { folder: string; token: string }[]
  /** The owner's numeric user id, from the settings alone (R22); '' when unset or not a number. */
  ownerId: string
}

export type Settings = {
  /** The main switch (R15). */
  enabled: boolean
  /** One switch per kind (R14, R16). */
  kinds: Record<RelayKind, RelayRule>
  /** A turn shorter than this sends no "done" message. */
  doneAfterMs: number
  /** 👍, 👎 and 📝 Note under plugins' notices (R23), off until the owner turns it on; notes and reactions are saved either way. */
  feedback: boolean
  /** What was wrong in the values, in words that never quote a token. */
  problems: string[]
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '')

/** The core's switches. Anything unknown is off: nothing reaches the owner until they turn it on (R14). */
export function readSettings(options: Readonly<Record<string, unknown>>): Settings {
  const problems: string[] = []
  const kinds = {} as Record<RelayKind, RelayRule>
  for (const kind of KINDS) {
    const value = text(options[kind]) || 'off'
    const rule = RULES.find(one => one === value)
    if (rule === undefined) problems.push(`${kind} must be off, always or away (read as off)`)
    kinds[kind] = rule ?? 'off'
  }
  const seconds = Number(options.doneAfterSeconds ?? 60)
  if (!Number.isFinite(seconds) || seconds < 0) problems.push('doneAfterSeconds must be 0 or more (read as 60)')
  return {
    enabled: options.enabled === true,
    kinds,
    doneAfterMs: (Number.isFinite(seconds) && seconds >= 0 ? seconds : 60) * 1000,
    feedback: options.feedback === true,
    problems,
  }
}

/** One app's bot settings. A pair without `=` or a folder that is not absolute is skipped and named in `problems`. */
export function readBot(options: Readonly<Record<string, unknown>>, app: string, problems: string[] = []): BotSettings {
  const projects: BotSettings['projects'] = []
  const pairs = text(options[`${app}ProjectTokens`]).split(',').map(pair => pair.trim()).filter(pair => pair !== '')
  pairs.forEach((pair, index) => {
    const cut = pair.lastIndexOf('=')
    const folder = cut > 0 ? pair.slice(0, cut).trim().replace(/\/+$/, '') : ''
    const token = cut > 0 ? pair.slice(cut + 1).trim() : ''
    if (folder === '' || token === '') problems.push(`${app}ProjectTokens: pair ${index + 1} is not <folder>=<token> (skipped)`)
    else if (!folder.startsWith('/') && !folder.startsWith('~')) problems.push(`${app}ProjectTokens: pair ${index + 1} needs a full folder path (skipped)`)
    else projects.push({ folder, token })
  })
  const owner = text(options[`${app}OwnerId`])
  if (owner !== '' && !/^\d{1,20}$/.test(owner)) problems.push(`${app}OwnerId must be your numeric user id (read as unset)`)
  return {
    token: text(options[`${app}Token`]),
    projects: projects.sort((a, b) => b.folder.length - a.folder.length),
    ownerId: /^\d{1,20}$/.test(owner) ? owner : '',
  }
}

/** The token a session uses: the project pair whose folder holds its working folder, else the default (R11, R12). */
export function tokenFor(bot: BotSettings, cwd: string, home: string): { token: string; folder?: string } {
  const at = (folder: string): string => (folder.startsWith('~') ? `${home.replace(/\/+$/, '')}${folder.slice(1)}` : folder)
  const pair = bot.projects.find(one => cwd === at(one.folder) || cwd.startsWith(`${at(one.folder)}/`))
  return pair === undefined ? { token: bot.token } : { token: pair.token, folder: pair.folder }
}

/** Every token set for an app, the default first, each with where it applies (for /relay status). */
export const allTokens = (bot: BotSettings): { where: string; token: string }[] => [
  ...(bot.token === '' ? [] : [{ where: 'default', token: bot.token }]),
  ...bot.projects.map(one => ({ where: one.folder, token: one.token })),
]
