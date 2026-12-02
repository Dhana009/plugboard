// Every plugged-in feature's own settings as quick-settings rows (docs/decisions/0003): read from the `/config` rows
// Claude Code builds out of each plugin's `userConfig`, so a feature's author adds nothing. Pure: the reading and the
// drawing are in register.tsx.

import type { ConfigRow } from 'claude-code'

import type { ModsFeatureSetting } from '../types'

/** One setting of one feature, as the panel keeps it in state. */
export type FeatureSetting = ModsFeatureSetting

/** A feature and its settings, in the order `/config` lists them. */
export type FeatureSettings = { plugin: string; settings: FeatureSetting[] }

/** Rows that are not a feature's: Claude Code's own, and the hub's (its switches are the panel itself). */
const NOT_A_FEATURE: ReadonlySet<string> = new Set(['engine', 'mods-hub'])

/** A text setting whose value must never show on screen. */
const SECRET = /token|secret|pass(word|wd|phrase)?|api[-_ ]?key|auth|credential|webhook|private|pin\b/i

/** Choices drawn as one button each; more than this step through one button instead. */
export const MAX_CHOICE_BUTTONS = 3

/** A plugin's name without the `@marketplace` (or `@inline`) a loaded copy may carry. */
export const baseName = (name: string): string => name.split('@')[0] ?? name

/** The plugins' own rows from `$.config.list()` (`<plugin>.<field>`), flattened to what the panel needs. */
export function toFeatureSettings(rows: readonly ConfigRow[]): FeatureSetting[] {
  return rows
    .filter(row => row.provider.plugin !== 'engine' && row.key.includes('.') && !NOT_A_FEATURE.has(baseName(row.key.slice(0, row.key.indexOf('.')))))
    .map(row => ({
      key: row.key,
      plugin: baseName(row.key.slice(0, row.key.indexOf('.'))),
      label: row.label,
      description: row.description ?? '',
      kind: row.kind,
      value: row.value,
      options: row.options ?? [],
      isLocked: row.isLocked,
    }))
}

/** The settings of the features plugged into the hub (they said hello or own a tab), by feature name. */
export function settingsOfPluggedIn(settings: readonly FeatureSetting[], pluggedIn: ReadonlySet<string>): FeatureSettings[] {
  const byPlugin = new Map<string, FeatureSetting[]>()
  const names = new Set([...pluggedIn].map(baseName))
  for (const setting of settings) {
    if (!names.has(setting.plugin)) continue
    byPlugin.set(setting.plugin, [...(byPlugin.get(setting.plugin) ?? []), setting])
  }
  return [...byPlugin.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([plugin, list]) => ({ plugin, settings: list }))
}

/** What a setting shows when it is not a switch: a secret as set or not set, a list joined, the rest as it is. */
export function shownValue(setting: FeatureSetting): string {
  if (setting.kind === 'text' && SECRET.test(`${setting.key} ${setting.label}`)) return setting.value === '' ? 'not set' : '••• set'
  if (Array.isArray(setting.value)) return setting.value.join(', ')
  return String(setting.value)
}

/** The choice after the current one, round to the first: one button that steps through many choices. */
export function nextChoice(setting: FeatureSetting): string {
  const at = setting.options.indexOf(String(setting.value))
  return setting.options[(at + 1) % setting.options.length] ?? String(setting.value)
}
