// The hub-plugin rule of scripts/check-render.mjs: another mod's hook on the hub's pane names a plugin.
// Run: node --test scripts/tests/*.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHECK = new URL('../check-render.mjs', import.meta.url).pathname

/** A mod folder holding one hooks file whose hub-pane hook uses `matcher`; returns check-render's output. */
function checkMod(name, matcher) {
  const dir = join(mkdtempSync(join(tmpdir(), 'check-render-')), name)
  mkdirSync(join(dir, 'hooks'), { recursive: true })
  writeFileSync(join(dir, 'hooks', 'tab.tsx'), [
    "export const register = (on) => {",
    "  on('ui.render', " + matcher + ", async ($, e, next) => {",
    "    if (!(await hubTabIs($, 'router'))) return next(e)",
    "    const { Box } = $.ui.resolve(e)",
    "    return <Box flexDirection=\"column\">{hubTabBelow(await next(e))}</Box>",
    "  }).catch(async ($, e, next) => next(e))",
    "}",
    "",
  ].join('\n'))
  return spawnSync(process.execPath, [CHECK, dir], { encoding: 'utf8' }).stdout
}

test('a tab hook without plugin is flagged', () => {
  assert.match(checkMod('router', "{ component: 'Pane', requestId: 'claude-mods' }"), /hub-plugin/)
})

test("a tab hook naming plugin '*' passes the rule", () => {
  assert.doesNotMatch(checkMod('router', "{ plugin: '*', component: 'Pane', requestId: 'claude-mods' }"), /hub-plugin/)
})

test('the hub itself may leave plugin out: the pane is its own', () => {
  assert.doesNotMatch(checkMod('mods-hub', "{ component: 'Pane', requestId: 'claude-mods' }"), /hub-plugin/)
})
