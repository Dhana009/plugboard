// relay's contract with plugins: the hub's own `hubNotify` fields, read as the README's kinds table says.
// A later version of relay runs this file unchanged (R5): a plugin written today must keep reaching the owner.
import { expect, test } from 'claude-code/testing'

import { ALL, lead, sentTo, world } from './fake'
import { fakeHub, hubNotify, plugins } from './hub'

// One row per line of the README's kinds table; the glyph is the kind (❌ is "done or failed", failed).
const ROWS = [
  { input: { kind: 'question' as const }, glyph: '❓' },
  { input: { kind: 'question' as const, topic: 'risk.blocked' }, glyph: '❓' },
  { input: { topic: 'risk.blocked' }, glyph: '⛔' },
  { input: { topic: 'error.repeated' }, glyph: '⛔' },
  { input: { topic: 'ci.result' }, glyph: '✅' },
  { input: { topic: 'deploy.finished' }, glyph: '✅' },
  { input: { topic: 'deploy.failed' }, glyph: '❌' },
  { input: { topic: 'x.my-plugin.result' }, glyph: '✅' },
  { input: { topic: 'git.push' }, glyph: '🔔' },
  { input: {}, glyph: '🔔' },
]

// Guards: a plugin written for the documented kinds table stops reaching the owner, or lands in the wrong kind, after a relay update.
test('R5: every row of the kinds table, sent through hubNotify, arrives as its kind', { plugins, options: ALL }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  for (const [index, row] of ROWS.entries()) await hubNotify($, { level: 'info', title: `row ${index}`, ...row.input })
  await seen.clock.advance(100)
  expect(sentTo(seen).map(one => one.text.split('\n')[0])).toEqual(ROWS.map((row, index) => `${row.glyph} row ${index}`))
})
