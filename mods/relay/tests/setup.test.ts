// /relay inbox: the guided setup (docs/design/relay-inbox-setup-v1.md). The questions are the engine's dialog
// (tests/fake.ts queues the answers); the settings it writes are what $.config.set received.
import { expect, test } from 'claude-code/testing'

import { addRoute } from '../hooks/inboxSetup'
import { HOME, INBOX_TOKEN, ON, STRANGER, TOKEN, lead, pass, relay, say, start, world } from './fake'
import { fakeHub, plugins } from './hub'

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
  expect(seen.configs).toEqual([{ key: 'relay.telegramOwnerId', value: STRANGER }, { key: 'relay.inboxRoutes', value: '@default_bot=second-nature' }])
  expect(out.split('\n')[0]).toBe('ready: @default_bot -> second-nature')
  expect(seen.processes.some(run => run.argv[0] === 'launchctl' || run.argv[0] === 'systemctl' || run.argv[0] === 'schtasks')).toBe(true)
  expect(seen.files.has(`${HOME}/Library/LaunchAgents/com.plugboard.relay-collect.plist`) || [...seen.files.keys()].some(path => path.includes('plugboard-relay-collect') || path.includes('relay-collect'))).toBe(true)
  noToken([out, ...seen.logs.map(log => log.text), JSON.stringify(seen.configs)].join('\n'))
})

// Guards: a second run adds the plugin twice, drops another plugin's route, or asks the person what is already known.
test('/relay inbox run again with the owner and route known: no question, nothing rewritten, still ready', { plugins, options: { ...ON, inboxRoutes: '@default_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  const out = await relay($, 'inbox second-nature')
  expect(seen.asked).toEqual([])
  expect(seen.configs).toEqual([])
  expect(out.split('\n')[0]).toBe('ready: @default_bot -> second-nature')
})

// Guards: a route is replaced by the new one, so the first plugin stops receiving.
test('/relay inbox for a second plugin on a bot keeps the first and the other bots', { plugins, options: { ...ON, inboxRoutes: '@other_bot=ci; @default_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  await relay($, 'inbox research')
  expect(seen.configs).toEqual([{ key: 'relay.inboxRoutes', value: '@other_bot=ci; @default_bot=second-nature,research' }])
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

// Guards: a person with no bot is left with an error instead of the next step in words; a token is asked for in the open.
test('/relay inbox with no token says how to create the bot and the /plugin configure screen for the hidden token, and asks nothing in chat', { plugins, options: { enabled: true } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await start($)
  const out = await relay($, 'inbox second-nature')
  expect(out).toContain('@BotFather')
  expect(out).toContain('/plugin configure relay@plugboard')
  expect(out).toContain('Telegram inbox bots')
  expect(out).toContain('Never ask them to type or paste the token in the chat')
  expect(out.split('\n')[0]).toContain('MOST IMPORTANT')
  expect(out).toContain('Run /relay inbox <plugin> again')
  expect(seen.asked).toEqual([])
  expect(seen.configs).toEqual([])
})

// Guards: a plugin is added in the wrong place, twice, or another bot's entry is lost or rewritten.
test('addRoute: new bot, new plugin on a bot, the default, repeats, other entries kept', () => {
  expect(addRoute('', 'bot_a', 'sn')).toBe('@bot_a=sn')
  expect(addRoute('@bot_a=sn', '@Bot_A', 'sn')).toBe('@bot_a=sn')
  expect(addRoute('@bot_a=sn', 'bot_a', 'ci')).toBe('@bot_a=sn,ci')
  expect(addRoute('@bot_a=sn*,ci', 'bot_a', 'rs')).toBe('@bot_a=sn*,ci,rs')
  expect(addRoute('@bot_b=x; broken entry', 'bot_a', 'sn')).toBe('@bot_b=x; broken entry; @bot_a=sn')
  expect(addRoute('@bot_a=sn\n@bot_b=x', 'bot_b', 'y')).toBe('@bot_a=sn; @bot_b=x,y')
})
