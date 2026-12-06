// /relay inbox: the guided setup (docs/design/relay-inbox-setup-v1.md). The questions are the engine's dialog
// (tests/fake.ts queues the answers); the settings it writes are what $.config.set received.
import { expect, test } from 'claude-code/testing'

import { addRoute, removeBot } from '../hooks/inboxSetup'
import { parseTokenFile, withTokens } from '../hooks/tokenFile'
import { DIR, HOME, INBOX_TOKEN, ON, OWNER, PROJECT_TOKEN, STRANGER, TOKEN, lead, pass, relay, say, sentTo, start, world } from './fake'
import { fakeHub, hubNotify, plugins } from './hub'

const NO_OWNER = { ...ON, telegramOwnerId: '' } as const
const questionsOf = (asked: unknown[]): string[] => asked.flatMap(call => ((call as { questions: { question: string }[] }).questions).map(one => one.question))
const noToken = (text: string): void => {
  for (const token of [TOKEN, INBOX_TOKEN]) expect(text).not.toContain(token)
}

// Guards: a person is sent into raw settings (or the plugin writes a wrong id) instead of answering one question.
test('/relay inbox: one yes to "is this you", then the id, the route and the schedule are saved and it says ready', { plugins, options: NO_OWNER }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  seen.answers.push('Yes')
  say(seen, { from: STRANGER, text: 'hi bot', name: 'Alex' })
  await lead($, seen)
  const out = await relay($, 'inbox second-nature')
  expect(questionsOf(seen.asked)).toEqual(['Is this you: Alex (555)?'])
  expect(seen.configs).toEqual([{ key: 'relay.telegramOwnerId', value: STRANGER }, { key: 'relay.inboxRoutes', value: '@default_bot=second-nature' }, { key: 'relay.result', value: 'always' }])
  expect(out.split('\n').slice(0, 2)).toEqual(['ready: @default_bot -> second-nature', 'I switched on for you: messages from your plugins.'])
  expect(seen.processes.some(run => run.argv[0] === 'launchctl' || run.argv[0] === 'systemctl' || run.argv[0] === 'schtasks')).toBe(true)
  expect(seen.files.has(`${HOME}/Library/LaunchAgents/com.plugboard.relay-collect.plist`) || [...seen.files.keys()].some(path => path.includes('plugboard-relay-collect') || path.includes('relay-collect'))).toBe(true)
  noToken([out, ...seen.logs.map(log => log.text), JSON.stringify(seen.configs)].join('\n'))
})

// Guards: a second run adds the plugin twice, drops another plugin's route, or asks the person what is already known.
test('/relay inbox run again with the owner and route known: no question, nothing rewritten, still ready', { plugins, options: { ...ON, result: 'always', inboxRoutes: '@default_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  const out = await relay($, 'inbox second-nature')
  expect(seen.asked).toEqual([])
  expect(seen.configs).toEqual([])
  expect(out.split('\n')[0]).toBe('ready: @default_bot -> second-nature')
  expect(out).not.toContain('I switched on')
})

// Guards: a route is replaced by the new one, so the first plugin stops receiving.
test('/relay inbox for a second plugin on a bot keeps the first and the other bots', { plugins, options: { ...ON, result: 'always', inboxRoutes: '@other_bot=ci; @default_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  await relay($, 'inbox research')
  expect(seen.configs).toEqual([{ key: 'relay.inboxRoutes', value: '@other_bot=ci; @default_bot=second-nature,research' }])
})

// Guards: /relay inbox <plugin> staying on the bot the plugin is already on, so a second bot could never be linked to it.
test('/relay inbox <plugin> @bot links that bot, and a bot that is not yours changes nothing', { plugins, options: { ...ON, result: 'always', inboxRoutes: '@default_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  expect(await relay($, 'inbox research @nope_bot')).toContain('@nope_bot is not one of your bots (@default_bot)')
  expect(seen.configs).toEqual([])
  expect((await relay($, 'inbox research @default_bot')).split('\n')[0]).toBe('ready: @default_bot -> research')
  expect(seen.configs).toEqual([{ key: 'relay.inboxRoutes', value: '@default_bot=second-nature,research' }])
})

// Guards: an id is chosen for the person, or saved after "No".
test('/relay inbox: nobody wrote to the bot yet, or the person says No: nothing is saved', { plugins, options: NO_OWNER }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  expect(await relay($, 'inbox second-nature')).toContain('send @default_bot any message')
  say(seen, { from: STRANGER, text: 'hi bot', name: 'Alex' })
  await pass(seen, 12_000)
  seen.answers.push('No')
  expect(await relay($, 'inbox second-nature')).toContain('not confirmed')
  expect(seen.configs).toEqual([])
})

// Guards: a person with no bot is left with an error instead of the next step in words; the file is made private; a token is asked for in the open.
test('/relay inbox with no token makes bots.env (empty, chmod 600) and says where it is and what to put in it, asking nothing in chat', { plugins, options: { enabled: true } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  const out = await relay($, 'inbox second-nature')
  expect(out.split('\n')[0]).toContain(`${DIR}/bots.env`)
  expect(out).toContain('@BotFather')
  expect(out).toContain('@your_bot_username=<the token>')
  expect(out).toContain('Never ask them')
  expect(out.split('\n').length).toBeLessThan(8)
  expect(seen.files.get(`${DIR}/bots.env`)).toContain('@bot_name=token')
  expect(seen.files.get(`${DIR}/bots.env`)).not.toMatch(/\d{5,}:/)
  expect(seen.processes.some(run => run.argv.join(' ') === `chmod 600 ${DIR}/bots.env`)).toBe(true)
  expect(seen.asked).toEqual([])
  expect(seen.configs).toEqual([])
})

// Guards: a token the person pasted into the file is not found, so setup keeps sending them back; or it leaks into output or logs.
test('a token in bots.env is used: /relay inbox goes on to the id question and never prints the token', { plugins, options: { enabled: true, telegramOwnerId: '' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  seen.files.set(`${DIR}/bots.env`, `# my bots\n@default_bot=${TOKEN}\n`)
  seen.answers.push('Yes')
  say(seen, { from: STRANGER, text: 'hi bot', name: 'Alex' })
  await lead($, seen)
  const out = await relay($, 'inbox second-nature')
  expect(questionsOf(seen.asked)).toEqual(['Is this you: Alex (555)?'])
  expect(out.split('\n')[0]).toBe('ready: @default_bot -> second-nature')
  noToken([out, ...seen.logs.map(log => log.text), JSON.stringify(seen.configs)].join('\n'))
})

// Guards: a token added to the file after the session started is missed until a restart.
test('a token added to bots.env after the session started is found by the next /relay inbox', { plugins, options: { enabled: true, telegramOwnerId: '' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  expect(await relay($, 'inbox second-nature')).toContain("Put your bot's token in this file")
  seen.files.set(`${DIR}/bots.env`, `@default_bot=${TOKEN}\n`)
  say(seen, { from: STRANGER, text: 'hi bot', name: 'Alex' })
  seen.answers.push('Yes')
  expect((await relay($, 'inbox second-nature')).split('\n')[0]).toBe('ready: @default_bot -> second-nature')
})

// Guards: a bad line is skipped silently (the person never learns why), or its text (a token) is quoted back.
test('a bad line in bots.env is named by its number, never quoted; the good lines still work', () => {
  const found = parseTokenFile(`@a=${TOKEN}\nnot a token ${INBOX_TOKEN.slice(0, 8)}\n\n# note\n${INBOX_TOKEN}\n@a=${TOKEN}\n`)
  expect(found.tokens).toEqual([TOKEN, INBOX_TOKEN])
  expect(found.problems).toEqual(['bots.env line 2 is not @bot_name=token (skipped)'])
  expect(withTokens('x:1, y:2', ['y:2', 'z:3'])).toBe('x:1,y:2,z:3')
})

// Guards: a plugin is added in the wrong place, twice, or another bot's entry is lost or rewritten.
test('removeBot: only that bot\'s entry goes, the others stay in order', () => {
  // Guards: a deleted bot kept in the inbox list, failing at every collect with no way to take it out.
  expect(removeBot('@a_bot=second-nature; @b_bot=search-once*; @c_bot=x', 'b_bot')).toBe('@a_bot=second-nature; @c_bot=x')
  expect(removeBot('@a_bot=x', '@A_BOT')).toBe('')
  expect(removeBot('@a_bot=x', 'zz_bot')).toBe('@a_bot=x')
})

test('addRoute: new bot, new plugin on a bot, the default, repeats, other entries kept', () => {
  expect(addRoute('', 'bot_a', 'sn')).toBe('@bot_a=sn')
  expect(addRoute('@bot_a=sn', '@Bot_A', 'sn')).toBe('@bot_a=sn')
  expect(addRoute('@bot_a=sn', 'bot_a', 'ci')).toBe('@bot_a=sn,ci')
  expect(addRoute('@bot_a=sn*,ci', 'bot_a', 'rs')).toBe('@bot_a=sn*,ci,rs')
  expect(addRoute('@bot_b=x; broken entry', 'bot_a', 'sn')).toBe('@bot_b=x; broken entry; @bot_a=sn')
  expect(addRoute('@bot_a=sn\n@bot_b=x', 'bot_b', 'y')).toBe('@bot_a=sn; @bot_b=x,y')
})


// ── Sending through bots.env (docs/design/relay-token-file-v1.md, v1.1) ─────────────────────────────

const FILE_ONLY = { enabled: true, notice: 'always', telegramOwnerId: OWNER } as const
const noticeTokens = (seen: ReturnType<typeof world>): string[] => sentTo(seen).map(one => one.token)

// Guards: a person who put their bot in bots.env gets no notices until they paste the same token a second time into /plugin configure.
test('outgoing notice with only bots.env set goes out on that bot', { plugins, options: FILE_ONLY }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  seen.files.set(`${DIR}/bots.env`, `@default_bot=${TOKEN}\n`)
  await lead($, seen)
  await hubNotify($, { level: 'info', title: 'hello from the file' })
  await seen.clock.advance(100)
  expect(sentTo(seen).map(one => [one.token, one.text.split('\n')[1]])).toEqual([[TOKEN, '🔔 hello from the file']])
  const status = await relay($, 'status')
  expect(status).toContain('sends notices: @default_bot (bots.env)')
  noToken(status)
})

// Guards: a bot in bots.env takes over notices that a set option (the default or a project's bot) already sends.
test('options still win: telegramToken sends, not the bots.env bot', { plugins, options: { ...FILE_ONLY, telegramToken: PROJECT_TOKEN } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  seen.files.set(`${DIR}/bots.env`, `@default_bot=${TOKEN}  # notices\n`)
  await lead($, seen)
  await hubNotify($, { level: 'info', title: 'hello' })
  await seen.clock.advance(100)
  expect(await relay($, 'test')).toBe('Sent a test message through @shop_bot.')
  expect(noticeTokens(seen)).toEqual([PROJECT_TOKEN, PROJECT_TOKEN])
  expect(await relay($, 'status')).toContain('sends notices: @shop_bot (telegramToken)')
})

// Guards: with several bots in the file, notices go out through a bot the person did not choose, or the choice is never shown.
test('two bots, notices bot marked: notices go out on the marked one, and status says which', { plugins, options: FILE_ONLY }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  seen.files.set(`${DIR}/bots.env`, `@default_bot=${TOKEN}\n@memory_bot=${INBOX_TOKEN}  # notices\n`)
  await lead($, seen)
  await hubNotify($, { level: 'info', title: 'hello' })
  await seen.clock.advance(100)
  expect(noticeTokens(seen)).toEqual([INBOX_TOKEN])
  expect(await relay($, 'status')).toContain('sends notices: @memory_bot (bots.env)')
  // Unmarked, the first bot sends; a second mark is named by its line, never quoted.
  expect(parseTokenFile(`@a=${TOKEN}\n@b=${INBOX_TOKEN}\n`).notices).toBe(TOKEN)
  const twice = parseTokenFile(`@a=${TOKEN} # notices\n@b=${INBOX_TOKEN} #notices\n`)
  expect([twice.notices, twice.tokens, twice.problems]).toEqual([TOKEN, [TOKEN, INBOX_TOKEN], ['bots.env line 2 is marked # notices too (the first mark counts)']])
})

// Guards: with no bot anywhere, relay sends nowhere silently or answers with something new and unclear.
test('no bots and no options: the same clear refusal as today', { plugins, options: FILE_ONLY }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  expect(await relay($, 'test')).toBe('No token is set: run /relay setup.')
  expect(seen.tg.sent).toEqual([])
})

// Guards: DJ's journey: the bot in bots.env, /relay inbox says ready, then /relay test still refuses (no token, or no owner id until a restart).
test('/relay inbox with only bots.env says which bot receives and which sends, then /relay test reaches the saved owner id', { plugins, options: { enabled: true, telegramOwnerId: '' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  seen.files.set(`${DIR}/bots.env`, `@default_bot=${TOKEN}\n`)
  seen.answers.push('Yes')
  say(seen, { from: STRANGER, text: 'hi bot', name: 'Alex' })
  await lead($, seen)
  const out = await relay($, 'inbox second-nature')
  expect(out.split('\n')[0]).toBe('ready: @default_bot -> second-nature')
  expect(out).toContain('Bots I read: @default_bot (for second-nature).')
  expect(out).toContain('Messages from your plugins arrive from @default_bot. Try it now: /relay test')
  expect(await relay($, 'test')).toBe('Sent a test message through @default_bot.')
  expect(sentTo(seen, STRANGER).map(one => one.token)).toEqual([TOKEN])
  noToken([out, ...seen.logs.map(log => log.text)].join('\n'))
})
