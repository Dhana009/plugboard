// relay on the phone (docs/design/relay-phone-v1.md): what DJ saw in his briefing bot's chat on 2026-12-06, one test
// per harm. Markdown marks showing as stars, a project and chat title on every briefing, a computer's file path as a
// link, Claude's own "finished" in the briefing chat, setup steps left to /config, a reply to a briefing item lost.
import { expect, test } from 'claude-code/testing'

import { BOLD_CLOSE, BOLD_OPEN, cap, isWebLink, plain, unmark } from '../hooks/format'
import { kindOf } from '../hooks/kinds'
import { readSettings } from '../hooks/settings'
import { DIR, ON, OWNER, STRANGER, TOKEN, lead, pass, relay, say, sentTo, share, world } from './fake'
import { fakeHub, hubNotify, plugins } from './hub'

/** A real shape of Claude's answer: a heading, bold, a code span, a list, a link, a table, a code block. */
const REPLY = [
  '## Summary',
  '',
  'I fixed the **login bug** in `auth.ts` and ran the *whole* suite.',
  '',
  '- Changed `session_timeout` to 30 minutes',
  '* Added a test',
  '  - nested: [the PR](https://github.com/o/r/pull/7)',
  '1. First step stays numbered',
  '> quoted line',
  '',
  '| File | Lines |',
  '|------|------:|',
  '| auth.ts | 12 |',
  '',
  '---',
  '```ts',
  'const a = 2 * 3 // *not* touched',
  '```',
  'snake_case_name and 2 * 3 stay as written.',
].join('\n')

const PLAIN = [
  'Summary',
  '',
  'I fixed the login bug in auth.ts and ran the whole suite.',
  '',
  '• Changed session_timeout to 30 minutes',
  '• Added a test',
  '  • nested: the PR https://github.com/o/r/pull/7',
  '1. First step stays numbered',
  'quoted line',
  '',
  'File · Lines',
  'auth.ts · 12',
  '',
  'const a = 2 * 3 // *not* touched',
  'snake_case_name and 2 * 3 stay as written.',
].join('\n')

// Guards: DJ reads "**login bug**", backticks, "- " and "##" on his phone instead of clean text.
test('a reply with a heading, bold, a code span, a list, a link and a table arrives as clean text, its lines kept', () => {
  expect(unmark(plain(REPLY))).toBe(PLAIN)
  // relay 0.6.0: the bold is kept as marks the adapter turns into real bold (relay-phone-v1.1, 14).
  expect(plain(REPLY)).toContain(`${BOLD_OPEN}login bug${BOLD_CLOSE}`)
  expect(plain('[https://a.example](https://a.example) and ![logo](https://a.example/l.png) and __bold__ ~~old~~ _it_')).toBe('https://a.example and logo https://a.example/l.png and bold old it')
  expect(plain('a\n\n\n\nb')).toBe('a\n\nb')
})

// Guards: a long answer is cut in the middle of a word or a mark, so the last line on the phone is garbage.
test('a long text is cut between words, and says it was cut', () => {
  const long = `${'word '.repeat(700)}end`
  const cut = cap(long, 100)
  expect(cut.endsWith('word …(truncated)')).toBe(true)
  expect(cut.length).toBeLessThanOrEqual(100)
  expect(cap('short')).toBe('short')
})

// Guards: Claude's "finished" message on the phone shows Markdown marks (what DJ saw).
test('Claude\'s own "finished" goes out as plain text, under its chat label', { plugins, options: { ...ON, done: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await $.turn.start({ text: 'fix it', turnId: 't1' })
  await pass(seen, 61_000, 1_000)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: REPLY, durationMs: 61_000, isAborted: false } as never)
  await pass(seen, 1_000)
  expect(sentTo(seen).map(one => one.text)).toEqual([`[shop]\n✅ Claude finished\n${PLAIN}`])
})

// Guards: a briefing item starts with "[project · chat] · from plugin" (noise on a phone), or ends with a file path a phone cannot open.
// relay 0.6.0 (v1.1, 15): the sender line is on the first of a burst only, so the next two leave it off.
test('a plugin\'s notice starts "from <plugin>", keeps an https link and drops a local path', { plugins, options: { ...ON, notice: 'always', result: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'success', title: 'ai-briefing: **2 picks**', body: '- Tool A\n- Tool B', topic: 'search-once.briefing.result', url: '/Users/dj/r/ai/quick/x.md' })
  await hubNotify($, { level: 'info', title: 'Tool A', body: 'Why: it is `fast`', url: 'https://tool-a.example/post' })
  await hubNotify($, { level: 'info', title: 'Local', url: 'file:///Users/dj/x.md' })
  await seen.clock.advance(100)
  expect(sentTo(seen).map(one => one.text)).toEqual([
    'from sender\n✅ ai-briefing: 2 picks\n• Tool A\n• Tool B',
    '🔔 Tool A\nWhy: it is fast\nhttps://tool-a.example/post',
    '🔔 Local',
  ])
  expect([isWebLink('https://x.example'), isWebLink('C:\\Users\\dj\\x.md'), isWebLink('~/x.md')]).toEqual([true, false, false])
})

// Guards: the briefing chat fills with Claude's own "finished" messages because results and Claude's "done" share one switch.
test('result on, done off: a plugin\'s result goes out, Claude\'s own "finished" is held', { plugins, options: { ...ON, result: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'success', title: 'Briefing', topic: 'search-once.briefing.result' })
  await hubNotify($, { level: 'error', title: 'Briefing failed', topic: 'search-once.briefing.failed' })
  await seen.clock.advance(100)
  await $.turn.start({ text: 'long job', turnId: 't1' })
  await pass(seen, 61_000, 1_000)
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'All done.', durationMs: 61_000, isAborted: false } as never)
  await pass(seen, 1_000)
  expect(sentTo(seen).map(one => one.text.split('\n').find(line => !line.startsWith('from ')))).toEqual(['✅ Briefing', '❌ Briefing failed'])
  expect(await relay($, 'status')).toMatch(/done: \[shop\] ✅ Claude finished All done\. — done is off/)
})

// Guards: a person who set done = always before relay 0.5.0 stops getting plugins' results after the update.
test('done = always with result unset still sends both: result follows done', { plugins, options: { ...ON, done: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'success', title: 'Deploy finished', topic: 'deploy.finished' })
  await seen.clock.advance(100)
  await $.turn.complete({ turnId: 't1', reason: 'error', answer: 'rate_limit', durationMs: 100, isAborted: false } as never)
  await pass(seen, 1_000)
  expect(sentTo(seen).map(one => one.text.split('\n')[1])).toEqual(['✅ Deploy finished', '❌ Claude stopped on an error'])
  expect([kindOf({ topic: 'x.result' }), kindOf({ topic: 'x.failed' }), kindOf({ kind: 'question', topic: 'x.result' }), kindOf({ topic: 'risk.blocked' })]).toEqual(['result', 'result', 'question', 'blocked'])
  expect(readSettings({}).kinds.result).toBe('off')
  expect(readSettings({ done: 'away', result: 'same as done' }).kinds.result).toBe('away')
  expect(readSettings({ done: 'always', result: 'off' }).kinds.result).toBe('off')
})

// Guards: after /relay inbox says ready, briefings still never arrive because relay or results are off and only /config turns them on.
test('/relay inbox turns on relay and result messages itself, says so in one line, and the next briefing arrives', { plugins, options: { telegramToken: TOKEN, telegramOwnerId: OWNER } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const out = await relay($, 'inbox sender')
  expect(out.split('\n').slice(0, 2)).toEqual(['ready: @default_bot -> sender', 'I switched on for you: relay itself, messages from your plugins.'])
  expect(out).not.toContain('/config')
  expect(seen.configs.filter(one => one.key === 'relay.enabled' || one.key === 'relay.result')).toEqual([{ key: 'relay.enabled', value: true }, { key: 'relay.result', value: 'always' }])
  await hubNotify($, { level: 'success', title: 'ai-briefing: 2 picks', topic: 'search-once.briefing.result' })
  await seen.clock.advance(100)
  await $.turn.complete({ turnId: 't1', reason: 'error', answer: 'rate_limit', durationMs: 100, isAborted: false } as never)
  await pass(seen, 1_000)
  expect(sentTo(seen).map(one => one.text)).toEqual(['from sender\n✅ ai-briefing: 2 picks'])
})

// Guards: after setup the briefing chat still fills with "Claude finished" (done was on before), or done is turned off without a yes.
test('/relay inbox with done on asks once to keep the chat for results; yes turns done off, no keeps both', { plugins, options: { ...ON, done: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  seen.answers.push('No, keep both')
  await relay($, 'inbox sender')
  expect(seen.configs.map(one => one.key)).not.toContain('relay.done')
  // Asked once: a second run (results already on) asks nothing more.
  await relay($, 'inbox research')
  expect(seen.asked).toHaveLength(1)
})

test('/relay inbox with done on: "Yes, results only" turns done off and says so', { plugins, options: { ...ON, done: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  seen.answers.push('Yes, results only')
  const out = await relay($, 'inbox sender')
  expect(seen.configs.filter(one => one.key === 'relay.done')).toEqual([{ key: 'relay.done', value: 'off' }])
  expect(out.split('\n')[1]).toBe('I switched on for you: messages from your plugins, only results in this chat (Claude\'s own "finished" messages are off).')
  await hubNotify($, { level: 'success', title: 'Briefing', topic: 'search-once.briefing.result' })
  await seen.clock.advance(100)
  await $.turn.complete({ turnId: 't1', reason: 'error', answer: 'rate_limit', durationMs: 100, isAborted: false } as never)
  await pass(seen, 1_000)
  expect(sentTo(seen).map(one => one.text.split('\n')[1])).toEqual(['✅ Briefing'])
})

// Guards: a person who has not set relay up is told to open /config, or told nothing they can do.
test('relay off: /relay test and /relay setup name the /relay command that turns it on, never /config', { plugins, options: { telegramToken: TOKEN } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  say(seen, { from: STRANGER, text: 'hi', name: 'Alex' })
  await lead($, seen)
  const test = await relay($, 'test')
  const setup = await relay($, 'setup')
  expect(test).toBe('relay is off (enabled = false): /relay inbox <plugin> turns it on.')
  expect(`${test}\n${setup}`).not.toContain('/config')
})

// Guards: DJ replies to one briefing item and the plugin never learns which item (notice) the reply was about.
test('a reply to one of a plugin\'s notices is saved for that plugin with the notice\'s id and the message it answered', { plugins, options: { ...ON, result: 'always', inboxRoutes: '@default_bot=research,sender' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'info', title: 'Item 1: Tool A', topic: 'search-once.briefing.result' })
  await hubNotify($, { level: 'info', title: 'Item 2: Tool B', topic: 'search-once.briefing.result' })
  await seen.clock.advance(100)
  const second = sentTo(seen)[1]
  share(seen, { text: 'more like this one', replyTo: second?.id })
  await pass(seen, 2_000)
  const mail = (seen.files.get(`${DIR}/mail/sender.jsonl`) ?? '').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as { path: string })
  expect(mail).toHaveLength(1)
  const item = JSON.parse(seen.files.get(`${mail[0]?.path}/item.json`) ?? '{}') as Record<string, unknown>
  expect([item.text, item.reply_to, item.notice]).toEqual(['more like this one', String(second?.id), 'n2'])
  const feedback = (seen.files.get(`${DIR}/feedback/telegram-111111.jsonl`) ?? '').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as Record<string, unknown>)
  expect(feedback).toEqual([expect.objectContaining({ kind: 'note', value: 'more like this one', messageId: String(second?.id), notice: 'n2' })])
  expect(seen.files.has(`${DIR}/mail/research.jsonl`)).toBe(false)
})
