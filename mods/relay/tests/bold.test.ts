// relay 0.6.0 (docs/design/relay-phone-v1.md, v1.1): real bold on the phone, and one sender line per burst.
// What DJ asked on 2026-12-06: bold labels and titles without stars, and "from <plugin>" once, not on every message.
import { expect, test } from 'claude-code/testing'

import type { RelayNet } from '../types'
import { telegram } from '../hooks/adapters/telegram'
import { needsSenderLine } from '../hooks/burst'
import { boldOf, cap, plain } from '../hooks/format'
import { DIR, ON, lead, pass, sentTo, world } from './fake'
import type { Sent } from './fake'
import { fakeHub, hubNotify, plugins } from './hub'

const TOKEN = '333333:CCEmovedTokenForTests0123456789abcde'

/** The words each bold entity covers, read back from the text Telegram got, as Telegram reads them (UTF-16). */
const boldWords = (one: { text: string; entities?: { offset: number; length: number }[] }): string[] =>
  (one.entities ?? []).map(entity => one.text.slice(entity.offset, entity.offset + entity.length))

/** The adapter's sendMessage body for one text, at a test address. */
async function sentBody(text: string): Promise<Record<string, unknown>> {
  let body: Record<string, unknown> = {}
  const net: RelayNet = async (_url, init) => {
    body = JSON.parse(init.body) as Record<string, unknown>
    return { status: 200, text: JSON.stringify({ ok: true, result: { message_id: 1 } }) }
  }
  await telegram('https://tg.example').send(net, TOKEN, '4242', text)
  return body
}

// Guards: stars shown to the person instead of bold, and bold landing on the wrong letters after an emoji or non-Latin text.
test('a plugin\'s **label** arrives bold, no stars, on the right words after emoji and non-Latin text', { plugins, options: { ...ON, result: 'always' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'success', title: '**AI briefing** 🚀', body: '👨‍👩‍👧 **Why:** it is fast\n日本語 **見出し** and **Ünïcödé** end\n[link](https://a.example)', topic: 'x.briefing.result' })
  await seen.clock.advance(100)
  const [one] = sentTo(seen)
  expect(one?.text).toBe('from sender\n✅ AI briefing 🚀\n👨‍👩‍👧 Why: it is fast\n日本語 見出し and Ünïcödé end\nlink https://a.example')
  expect(one?.text).not.toContain('*')
  expect(boldWords(one as Sent)).toEqual(['AI briefing', 'Why:', '見出し', 'Ünïcödé'])
  expect(one?.entities?.every(entity => entity.type === 'bold')).toBe(true)
})

// Guards: a plugin that sends no stars sees its message change, or Telegram given parse_mode (one bad escape refuses the message).
test('no stars: no entities field and no parse_mode; other marks and unbalanced or empty ** are only stripped', async () => {
  const body = await sentBody(plain('# Title\n- a `code` __under__ *it* [t](https://x.example)'))
  expect(body.text).toBe('Title\n• a code under it t https://x.example')
  expect('entities' in body).toBe(false)
  expect('parse_mode' in body).toBe(false)
  expect(plain('one ** two **** three **open')).toBe('one  two  three open')
  // Inside a code span the stars are the code, kept as written.
  expect(plain('run `ls **/*.ts`')).toBe('run ls **/*.ts')
})

// Guards: a long message cut inside a bold span, so Telegram gets an entity past the text's end and refuses the whole message.
test('a cut never ends inside a bold span, and every entity is inside the text Telegram gets', async () => {
  // Telegram's own limit (4096): the bold span straddles it.
  const long = plain(`${'word '.repeat(816)}**the bold label that straddles the limit** tail`)
  const body = await sentBody(long)
  const text = String(body.text)
  expect(text.length).toBeLessThanOrEqual(4096)
  expect(text.endsWith('…(truncated)')).toBe(true)
  for (const entity of (body.entities ?? []) as { offset: number; length: number }[]) expect(entity.offset + entity.length).toBeLessThanOrEqual(text.length)
  expect(text).not.toContain('the bold')
  // relay's own cut (3,000 characters) keeps the bold before the cut and drops the span it would split.
  const cut = boldOf(cap(plain(`**Head** ${'word '.repeat(600)}**split here** end`)))
  expect(cut.spans).toEqual([{ offset: 0, length: 4 }])
  expect(cut.text).not.toContain('split')
  // One span longer than the limit: its words stay, unbolded, rather than an empty message.
  expect(boldOf(cap(plain(`**${'long '.repeat(700)}**`))).spans).toEqual([])
})

// Guards: the sender line missing on a plugin's first message, repeated on every message of a burst, or missing after another sender's message.
test('one sender line per burst: first message only; again after another plugin, Claude\'s own moment, or the quiet minutes', { plugins, options: { ...ON, result: 'always', done: 'always', senderLineMinutes: 1 } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const notify = (title: string) => hubNotify($, { level: 'info', title, topic: 'x.briefing.result' })
  await notify('Item 1')
  await notify('Item 2')
  await seen.clock.advance(100)
  // Another plugin speaks in between: the next item from sender must say who it is from again.
  await hubNotify($, { level: 'info', title: 'Deploy', topic: 'deploy.result', from: 'ci-watch' } as never)
  await seen.clock.advance(100)
  await notify('Item 3')
  await seen.clock.advance(100)
  // Claude's own moment keeps its [project] label and also ends the burst.
  await $.turn.complete({ turnId: 't1', reason: 'error', answer: 'rate_limit', durationMs: 100, isAborted: false } as never)
  await pass(seen, 1_000)
  await notify('Item 4')
  // A burst of 1 minute (senderLineMinutes 1) keeps the test's clock short: 59 s keeps the burst, 60 s ends it.
  await seen.clock.advance(59_000)
  await notify('Item 5')
  await seen.clock.advance(60_000)
  await notify('Item 6')
  await seen.clock.advance(100)
  expect(sentTo(seen).map(one => one.text)).toEqual([
    'from sender\n✅ Item 1',
    '✅ Item 2',
    'from ci-watch\n✅ Deploy',
    'from sender\n✅ Item 3',
    '[shop]\n❌ Claude stopped on an error\nrate_limit',
    'from sender\n✅ Item 4',
    '✅ Item 5',
    'from sender\n✅ Item 6',
  ])
})

// Guards: after a restart (a new session) the sender line repeats inside a burst that already started, or is left off one that has not.
const NOW = Date.UTC(2026, 11, 4, 12, 0, 0)
const RESTARTS = [
  { was: 'sender', ago: 60_000, expected: '✅ Item', why: 'same plugin a minute ago: no line' },
  { was: 'ci-watch', ago: 60_000, expected: 'from sender\n✅ Item', why: 'another plugin last: the line' },
  { was: 'sender', ago: 30 * 60_000, expected: 'from sender\n✅ Item', why: 'same plugin half an hour ago: the line' },
]
for (const one of RESTARTS) {
  const files = {
    [`${DIR}/sessions/sess-old.json`]: JSON.stringify({ id: 'sess-old', project: 'shop', lastSeen: NOW - 60_000, ended: true, sentIds: [], waiting: [], lastSent: { 'telegram-111111/4242': { sender: one.was, at: NOW - one.ago } } }),
  }
  test(`the burst survives a restart, read from relay's folder: ${one.why}`, { plugins, options: { ...ON, result: 'always' } }, async ($, on) => {
    const seen = world(on, { now: NOW, files })
    fakeHub(on)
    await lead($, seen)
    await hubNotify($, { level: 'info', title: 'Item', topic: 'x.briefing.result' })
    await seen.clock.advance(100)
    expect(sentTo(seen).map(sent => sent.text)).toEqual([one.expected])
  })
}

// Guards: senderLineMinutes 0 (the old behaviour) still drops the line, or a coarse clock (Windows) drops it when two senders share a time or the clock moved back.
test('senderLineMinutes 0 shows the line on every message; equal times or a clock moved back show it too', () => {
  const chat = 'telegram-1/42'
  const rec = (sender: string, at: number) => ({ [chat]: { sender, at } })
  expect(needsSenderLine([rec('a', 1_000)], chat, 'a', 2_000, 0)).toBe(true)
  expect(needsSenderLine([rec('a', 1_000)], chat, 'a', 2_000, 600_000)).toBe(false)
  expect(needsSenderLine([rec('a', 1_000), rec('b', 1_000)], chat, 'a', 1_000, 600_000)).toBe(true)
  expect(needsSenderLine([rec('a', 5_000)], chat, 'a', 1_000, 600_000)).toBe(true)
  expect(needsSenderLine([rec('a', 1_000)], 'telegram-2/42', 'a', 2_000, 600_000)).toBe(true)
})
