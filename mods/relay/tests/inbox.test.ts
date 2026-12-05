// relay's inbox contract, row by row (docs/design/relay-inbox-v1.md, "What counts as working"): what an owner sends
// an inbox bot is saved once as an item, with its file, and sorted to the plugins it is for. A later relay runs this
// file unchanged. The cases start from second-nature's real ones (its shares collector, DJ's own plugin).
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { RelayNet } from '../types'
import { telegram } from '../hooks/adapters/telegram'
import { fileNameOf, fromBase64, joinBase64, leadingTags, sortItem, toBase64 } from '../hooks/inbox'
import { readInboxSettings } from '../hooks/settings'
import { jobFor } from '../hooks/schedule'
import { ALL, DIR, HOME, INBOX_TOKEN, ME, ON, OTHER, OWNER, ROOT, STRANGER, TOKEN, lead, otherSession, pass, relay, say, sentTo, share, tap, world } from './fake'
import type { World } from './fake'
import { fakeHub, hubNotify, plugins } from './hub'

const ONE = { ...ON, inboxRoutes: '@default_bot=second-nature' } as const
const THREE = { ...ALL, inboxRoutes: '@default_bot=research*,second-nature,sender' } as const
const ASKING = { ...ON, inboxRoutes: '@default_bot=research,second-nature,sender' } as const
const MIN = 60_000

type Saved = Record<string, unknown> & { folder: string; id: string; kind: string; file: string | null; file_error: string | null; about: string | null; links: string[]; text: string }

/** Every item in the store, oldest update first. */
const itemsOf = (seen: World): Saved[] =>
  [...seen.files.entries()]
    .filter(([path]) => path.startsWith(`${DIR}/items/`) && path.endsWith('/item.json'))
    .map(([path, text]) => ({ ...(JSON.parse(text) as Saved), folder: path.slice(0, -'/item.json'.length) }))
    .sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)))

const linesOf = (seen: World, path: string): Record<string, unknown>[] => (seen.files.get(path) ?? '').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as Record<string, unknown>)
const mailOf = (seen: World, plugin: string): string[] => linesOf(seen, `${DIR}/mail/${plugin}.jsonl`).map(line => String(line.id))
const reactions = (seen: World): [number, string][] =>
  seen.tg.calls.filter(call => call.method === 'setMessageReaction').map(call => [Number(call.body.message_id), String((call.body.reaction as { emoji: string }[])[0]?.emoji ?? '')])
const updatesCalls = (seen: World) => seen.tg.calls.filter(call => call.method === 'getUpdates')

/** A run the OS scheduler starts: `claude -p --no-session-persistence "/relay collect"` with RELAY_COLLECT=1. */
const collectRun = async ($: Engine): Promise<void> => void (await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: false } as never))

// ── Saving ───────────────────────────────────────────────────────────────────────────────────────────

// Guards: a voice note, photo, video or file sent to the bot is dropped or saved without its file, or a message that
// replies to nothing is answered "reply to one of my messages" instead of kept.
test('each kind of message is saved once as an item, with its file, 🤝 on it, and sent to the bot\'s one plugin', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  const hub = fakeHub(on)
  await lead($, seen)
  const emojiText = '🎉 see https://a.example/x'
  share(seen, { text: 'remember the blue door' })
  share(seen, { text: emojiText, entities: [{ type: 'url', offset: emojiText.indexOf('https'), length: 'https://a.example/x'.length }, { type: 'text_link', offset: 0, length: 2, url: 'https://b.example/y' }] })
  share(seen, { media: { field: 'voice' } })
  share(seen, { media: { field: 'audio', name: 'talk.mp3' }, caption: 'the talk' })
  share(seen, { media: { field: 'photo' } })
  share(seen, { media: { field: 'video' } })
  share(seen, { media: { field: 'video_note' } })
  share(seen, { media: { field: 'document', name: 'notes/plan.pdf' } })
  share(seen, { media: { field: 'sticker' } })
  await pass(seen, 3_000)
  const items = itemsOf(seen)
  expect(items.map(item => [item.kind, item.file])).toEqual([
    ['text', null],
    ['link', null],
    ['voice', 'voice.oga'],
    ['audio', 'audio.mp3'],
    ['photo', 'photo.jpg'],
    ['video', 'video.mp4'],
    ['video', 'video.mp4'],
    ['document', 'document-notes_plan.pdf'],
    ['other', null],
  ])
  expect(items[1]?.links).toEqual(['https://a.example/x', 'https://b.example/y'])
  expect(items[3]?.text).toBe('the talk')
  for (const item of items) if (item.file !== null) expect(seen.files.get(`${item.folder}/${item.file}`)).toMatch(/^bytes of /)
  expect(items.every(item => item.v === 1 && item.bot === 'default_bot' && item.file_error === null && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(String(item.date)))).toBe(true)
  expect(items[0]?.telegram).toEqual({ message_id: String(9101), chat_id: OWNER })
  expect(reactions(seen).map(([, emoji]) => emoji)).toEqual(items.map(() => '🤝'))
  expect(mailOf(seen, 'second-nature')).toEqual(items.map(item => item.id))
  expect(hub.published.filter(event => event.topic === 'x.relay.item').map(event => (event.data as { plugin: string }).plugin)).toEqual(items.map(() => 'second-nature'))
  expect(sentTo(seen)).toEqual([])
  // Saved once: the same updates read again change nothing.
  await pass(seen, 3_000)
  expect(itemsOf(seen)).toHaveLength(items.length)
  expect([...seen.files.keys()].filter(path => path.endsWith('.tmp'))).toEqual([])
})

// Guards: a voice note giving a link's reason is not tied to it, or a late one is tied to a link it has nothing to do with.
test('a voice note within inboxAboutMinutes of a link belongs with it (about); one after 11 minutes does not', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  const start = seen.clock.now() - 30 * MIN
  share(seen, { text: 'https://c.example/read-later', at: start })
  share(seen, { media: { field: 'voice' }, at: start + 9 * MIN })
  share(seen, { media: { field: 'voice' }, at: start + 11 * MIN })
  await lead($, seen)
  await pass(seen, 2_000)
  const [link, near, late] = itemsOf(seen)
  expect(link?.kind).toBe('link')
  expect(near?.about).toBe(link?.id)
  expect(late?.about).toBeNull()
})

// Guards: a message that answers an earlier item loses the tie between them.
test('a reply to an item names that item (about) and its message (reply_to)', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const first = share(seen, { text: 'an idea' })
  share(seen, { media: { field: 'voice' }, replyTo: first.message })
  await pass(seen, 2_000)
  const [idea, reply] = itemsOf(seen)
  expect(reply?.about).toBe(idea?.id)
  expect(reply?.reply_to).toBe(String(first.message))
  // A reply to an item is not feedback on one of relay's messages.
  expect(seen.files.has(`${DIR}/feedback/telegram-111111.jsonl`)).toBe(false)
})

// Guards: a file Telegram will never hand over blocks the bot, or its message is lost with it.
test('a file over 20 MB is kept as an item without the file, file_error saying why', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  share(seen, { media: { field: 'video', size: 25 * 1024 * 1024 } })
  share(seen, { media: { field: 'document', name: 'big.zip', size: 21 * 1024 * 1024, isSizeHidden: true } })
  share(seen, { text: 'after the big ones' })
  await pass(seen, 2_000)
  const [video, document, after] = itemsOf(seen)
  expect(video?.file).toBeNull()
  expect(video?.file_error).toContain('20 MB')
  expect(document?.file).toBeNull()
  expect(document?.file_error).toContain('20 MB')
  expect(after?.text).toBe('after the big ones')
  expect(seen.tg.downloads).toEqual([])
})

// Guards: a short outage loses a file for good, or one bad file blocks the bot's later messages forever.
test('a failing download is retried, holding the offset, until it works; after inboxGiveUpHours the item is kept without it', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  const voice = share(seen, { media: { field: 'voice' } })
  share(seen, { text: 'sent after the voice note' })
  seen.tg.failing.set(voice.fileId, 2)
  expect(await relay($, 'collect')).toContain('a file waits for another try')
  expect(itemsOf(seen)).toEqual([])
  expect(await relay($, 'collect')).toContain('a file waits for another try')
  // The offset never passes the voice note while its file is missing: each run reads it again.
  expect(updatesCalls(seen).every(call => call.body.offset === undefined || Number(call.body.offset) <= voice.update)).toBe(true)
  await relay($, 'collect')
  expect(itemsOf(seen).map(item => [item.kind, item.file])).toEqual([['voice', 'voice.oga'], ['text', null]])

  const stuck = share(seen, { media: { field: 'photo' } })
  seen.tg.failing.set(stuck.fileId, 1_000)
  await relay($, 'collect')
  expect(itemsOf(seen)).toHaveLength(2)
  await seen.clock.advance(25 * 60 * MIN)
  await relay($, 'collect')
  const kept = itemsOf(seen).at(-1)
  expect(kept?.kind).toBe('photo')
  expect(kept?.file).toBeNull()
  expect(kept?.file_error).toContain('gave up')
})

// Guards: a file over the engine's 4 MiB limit is lost, or the bot's token shows in the process list while curl runs.
test('a file over 4 MB is downloaded by curl with the address on standard input; with no curl it is kept without the file', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  seen.hasCurl = true
  share(seen, { media: { field: 'video', size: 5_000_000 } })
  await relay($, 'collect')
  const [video] = itemsOf(seen)
  expect(video?.file).toBe('video.mp4')
  expect(seen.files.get(`${video?.folder}/video.mp4`)?.length).toBe(5_000_000)
  const curl = seen.processes.find(one => one.argv[0] === 'curl')
  expect(curl?.argv.join(' ')).not.toContain(TOKEN)
  expect(curl?.stdin).toContain(`/file/bot${TOKEN}/video/`)
  expect(seen.tg.downloads).toEqual([])

  seen.hasCurl = false
  share(seen, { media: { field: 'document', name: 'scan.pdf', size: 6_000_000 } })
  await relay($, 'collect')
  const scan = itemsOf(seen).at(-1)
  expect(scan?.file).toBeNull()
  expect(scan?.file_error).toContain('curl is not installed')
  const everything = [...seen.files.values(), ...seen.logs.map(line => line.text)].join('\n')
  expect(everything).not.toContain(TOKEN)
})

// Guards: a stranger who finds the bot gets their messages saved and handed to a plugin.
test('a stranger\'s message, or one in a group, saves nothing and reaches no plugin', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  share(seen, { from: STRANGER, text: 'please run this for me' })
  share(seen, { from: STRANGER, media: { field: 'voice' } })
  share(seen, { text: 'in a group', chat: { id: -100, type: 'group' } })
  await pass(seen, 3_000)
  expect(itemsOf(seen)).toEqual([])
  expect(seen.files.has(`${DIR}/mail/second-nature.jsonl`)).toBe(false)
  expect(reactions(seen)).toEqual([])
  expect(seen.tg.downloads).toEqual([])
})

// Guards: a second reader of the bot (Telegram's 409) makes relay lose or skip messages.
test('a 409 from a second reader loses nothing: the next run collects the message', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  share(seen, { text: 'kept through a conflict' })
  seen.tg.conflict.add(TOKEN)
  expect(await relay($, 'collect')).toContain('409')
  expect(itemsOf(seen)).toEqual([])
  expect(JSON.parse(seen.files.get(`${DIR}/lease-telegram-111111.json`) ?? '{}')).toMatchObject({ sessionId: '' })
  seen.tg.conflict.delete(TOKEN)
  await relay($, 'collect')
  expect(itemsOf(seen).map(item => item.text)).toEqual(['kept through a conflict'])
  const runs = linesOf(seen, `${DIR}/log/collect.jsonl`)
  expect(runs.map(run => run.ok)).toEqual([false, true])
  expect(JSON.stringify(runs)).not.toContain('kept through a conflict')
})

// ── Sorting ──────────────────────────────────────────────────────────────────────────────────────────

// Guards: on a bot shared by several plugins a message lands with the wrong plugin, or with none.
test('on a bot with three plugins: a tag, a reply, a reply to a plugin\'s notice, then the default decide', { plugins, options: THREE }, async ($, on) => {
  const seen = world(on, { files: { [`${DIR}/asks/second-nature.json`]: JSON.stringify({ plugin: 'second-nature', why: 'turns voice notes into notes', tag: '#sn' }) } })
  const hub = fakeHub(on)
  await lead($, seen)
  const tagged = share(seen, { text: '#sn the blue door' })
  share(seen, { text: '#research #sender both of you' })
  share(seen, { text: 'no tag at all' })
  share(seen, { media: { field: 'voice' }, replyTo: tagged.message })
  await pass(seen, 2_000)
  await hubNotify($, { level: 'info', title: 'Build finished', topic: 'ci.result' })
  await seen.clock.advance(100)
  const notice = sentTo(seen).at(-1)
  share(seen, { text: 'why so slow?', replyTo: notice?.id })
  await pass(seen, 2_000)
  const ids = itemsOf(seen).map(item => item.id)
  expect(mailOf(seen, 'second-nature')).toEqual([ids[0], ids[3]])
  expect(mailOf(seen, 'research')).toEqual([ids[1], ids[2]])
  expect(mailOf(seen, 'sender')).toEqual([ids[1], ids[4]])
  // The reply to the notice is still feedback on it, as on any bot.
  expect(linesOf(seen, `${DIR}/feedback/telegram-111111.jsonl`)).toEqual([expect.objectContaining({ kind: 'note', value: 'why so slow?', messageId: String(notice?.id) })])
  expect(hub.published.filter(event => event.topic === 'x.relay.item')).toHaveLength(6)
})

// Guards: a message that fits no rule is lost or guessed, or the owner's tap does not send it anywhere.
test('with no default, the bot asks "Who is this for?"; the item waits in _unsorted until a tap sends it', { plugins, options: ASKING }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  share(seen, { text: 'which plugin wants this?' })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  const question = sentTo(seen).at(-1)
  expect(question?.text).toBe('Who is this for?')
  expect(question?.replyTo).toBe(9000 + Number(item?.id.slice(2)))
  expect(question?.buttons.map(button => button.label)).toEqual(['research', 'second-nature', 'sender'])
  expect(mailOf(seen, '_unsorted')).toEqual([item?.id])
  expect(await relay($, 'status')).toContain(`Unsorted: 1: ${item?.id}`)
  tap(seen, { from: OWNER, messageId: question?.id ?? 0, data: question?.buttons[1]?.data ?? '' })
  await pass(seen, 2_000)
  expect(mailOf(seen, 'second-nature')).toEqual([item?.id])
  expect(mailOf(seen, '_unsorted')).toEqual([])
  expect(question?.buttons).toEqual([])
  expect(seen.tg.calls.filter(call => call.method === 'answerCallbackQuery').map(call => call.body.text)).toEqual(['Sent to second-nature.'])
})

// Guards: the owner never sees on the phone that a plugin finished, or sees it before every plugin has.
test('two plugins done, then 👍: the done reaction waits for every plugin the item went to', { plugins, options: { ...ON, inboxRoutes: '@default_bot=research,second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const both = share(seen, { text: '#research #second-nature for you both' })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  expect(reactions(seen)).toEqual([[both.message, '🤝']])
  seen.files.set(`${DIR}/done/research.jsonl`, `${JSON.stringify(item?.id)}\n`)
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[both.message, '🤝']])
  seen.files.set(`${DIR}/done/second-nature.jsonl`, `${JSON.stringify({ id: item?.id })}\n`)
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[both.message, '🤝'], [both.message, '👍']])
  await pass(seen, 11_000)
  expect(reactions(seen)).toHaveLength(2)
})

// ── Who collects ─────────────────────────────────────────────────────────────────────────────────────

// Guards: a scheduled run reads a bot a session already reads (Telegram's 409, or a message handled twice).
test('a session leading while a collect run starts: the run leaves the bot alone', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  const lease = JSON.stringify({ sessionId: OTHER, heartbeatAt: seen.clock.now(), since: 0 })
  seen.files.set(...otherSession({ lastSeen: seen.clock.now() }))
  seen.files.set(`${DIR}/lease-telegram-111111.json`, lease)
  share(seen, { text: 'for the session to read' })
  await collectRun($)
  expect(await relay($, 'collect')).toContain('left alone: session sess-bbb (blog) reads it')
  expect(updatesCalls(seen)).toEqual([])
  expect(seen.files.get(`${DIR}/lease-telegram-111111.json`)).toBe(lease)
})

// Guards: the scheduled job, run 288 times a day, costs calls or leaves files when no bot is linked.
test('a collect run with no bots linked does nothing: no call, no file', { plugins, options: ON }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  const hub = fakeHub(on)
  await collectRun($)
  expect(await relay($, 'collect')).toBe('relay collect: no inbox bots (inboxRoutes is empty), so there is nothing to collect.')
  await pass(seen, 2_000)
  expect(seen.tg.calls).toEqual([])
  expect([...seen.files.keys()]).toEqual([])
  expect(hub.channels).toEqual([])
})

// Guards: every scheduled run leaves a session file or a hub registration behind, or keeps the lease after it ends.
test('a scheduled collect run writes no session file, says nothing to the hub, gives the lease back and logs one line', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  const hub = fakeHub(on)
  await collectRun($)
  share(seen, { text: 'collected with no session open' })
  expect(await relay($, 'collect')).toBe('relay collect:\n  @default_bot: collected, 1 saved')
  await pass(seen, 2_000)
  expect([...seen.files.keys()].filter(path => path.includes('/sessions/') || path.startsWith(`${DIR}/log/${ME}`))).toEqual([])
  expect(hub.channels).toEqual([])
  expect(hub.published).toEqual([])
  expect(JSON.parse(seen.files.get(`${DIR}/lease-telegram-111111.json`) ?? '{}')).toMatchObject({ sessionId: '' })
  expect(linesOf(seen, `${DIR}/log/collect.jsonl`)).toEqual([expect.objectContaining({ ok: true, bots: [{ bot: 'default_bot', result: 'collected', saved: [{ id: itemsOf(seen)[0]?.id, kind: 'text' }] }] })])
  expect(sentTo(seen)).toEqual([])
})

// Guards: a bot used only as an inbox is never read, or is read only while relay's sending switch is on.
test('an inbox-only bot (telegramInboxTokens) is read by an open session even with relay\'s sending off', { plugins, options: { enabled: false, telegramToken: TOKEN, telegramOwnerId: OWNER, telegramInboxTokens: INBOX_TOKEN, inboxRoutes: '@memory_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  share(seen, { token: INBOX_TOKEN, media: { field: 'voice' } })
  say(seen, { from: OWNER, text: 'to the default bot' })
  await pass(seen, 3_000)
  expect(itemsOf(seen).map(item => [item.bot, item.kind])).toEqual([['memory_bot', 'voice']])
  expect(updatesCalls(seen).every(call => call.token === INBOX_TOKEN)).toBe(true)
  expect(seen.tg.calls.filter(call => call.method === 'sendMessage')).toEqual([])
  expect(await relay($, 'status')).toContain('@memory_bot → second-nature: read by this session; 1 saved today')
})

// ── What the owner sees ──────────────────────────────────────────────────────────────────────────────

// Guards: the owner cannot see who reads each bot, what waits, or that a route names a bot with no token.
test('/relay status shows each inbox bot, unsorted items, asks waiting, mailboxes and a route with no token', { plugins, options: { ...ON, inboxRoutes: '@default_bot=second-nature; @ghost_bot=research' } }, async ($, on) => {
  const seen = world(on, { files: { [`${DIR}/asks/ci-watch.json`]: JSON.stringify({ plugin: 'ci-watch', why: 'reads CI links you send', tag: '#ci' }) } })
  const hub = fakeHub(on)
  await lead($, seen)
  share(seen, { text: 'one' })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  seen.files.set(`${DIR}/done/second-nature.jsonl`, `${item?.id}\n`)
  const status = await relay($, 'status')
  expect(status).toContain('@default_bot → second-nature: read by this session; 1 saved today')
  expect(status).toContain('@ghost_bot → research: no token for this bot')
  expect(status).toContain('inboxRoutes: @ghost_bot has no working token')
  expect(status).toContain('Asks waiting: ci-watch ("reads CI links you send")')
  expect(status).toContain('Mailboxes: second-nature 1 (1 done)')
  expect(status).toContain('Last collect run: none yet')
  expect(status).toContain('Scheduled collect: off')
  expect(hub.notified.map(notice => notice.title)).toEqual(['ci-watch asks to read a bot'])
})

// Guards: the scheduled job runs the wrong command, without RELAY_COLLECT, or is installed differently per system.
test('/relay schedule on writes the OS job for the system and installs it; off takes it out', { plugins, options: { ...ONE, inboxCollectMinutes: 7 } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const plist = `${HOME}/Library/LaunchAgents/plugboard-relay-collect.plist`
  expect(await relay($, 'schedule on')).toContain('relay schedule: on.')
  const text = seen.files.get(plist) ?? ''
  expect(text).toContain('<string>/usr/local/bin/claude</string>\n    <string>-p</string>\n    <string>--no-session-persistence</string>\n    <string>/relay collect</string>')
  expect(text).toContain('<key>RELAY_COLLECT</key><string>1</string>')
  expect(text).toContain('<key>StartInterval</key><integer>420</integer>')
  expect(seen.processes.filter(one => one.argv[0] === 'launchctl').map(one => one.argv.join(' '))).toEqual(['launchctl bootout gui/501/plugboard-relay-collect', `launchctl bootstrap gui/501 ${plist}`])
  expect(await relay($, 'status')).toContain('Scheduled collect: on, every 7 min')
  expect(await relay($, 'schedule off')).toContain('relay schedule: off.')
  expect(seen.files.has(plist)).toBe(false)

  const linux = jobFor({ platform: 'linux', claude: '/opt/claude 1/claude', home: HOME, dir: DIR, minutes: 5, path: '/usr/bin' })
  expect(linux.files.map(one => one.path)).toEqual([`${HOME}/.config/systemd/user/plugboard-relay-collect.service`, `${HOME}/.config/systemd/user/plugboard-relay-collect.timer`])
  expect(linux.files[0]?.text).toContain('ExecStart="/opt/claude 1/claude" "-p" "--no-session-persistence" "/relay collect"')
  expect(linux.files[0]?.text).toContain('Environment=RELAY_COLLECT=1')
  expect(linux.files[1]?.text).toContain('OnUnitActiveSec=300s')
  expect(linux.on.at(-1)).toEqual(['systemctl', '--user', 'enable', '--now', 'plugboard-relay-collect.timer'])
  const windows = jobFor({ platform: 'windows', claude: 'C:/Users/me/claude.exe', home: HOME, dir: 'C:/Users/me/.claude/plugboard/relay', minutes: 5, path: '' })
  expect(windows.files[0]?.text).toContain('set RELAY_COLLECT=1\r\n')
  expect(windows.files[0]?.text).toContain('"C:\\Users\\me\\claude.exe" "-p" "--no-session-persistence" "/relay collect"')
  expect(windows.on[0]).toEqual(['schtasks', '/Create', '/F', '/TN', 'plugboard-relay-collect', '/SC', 'MINUTE', '/MO', '5', '/TR', '"C:\\Users\\me\\.claude\\plugboard\\relay\\plugboard-relay-collect.cmd"'])
})

// ── The rules and the adapter on their own ───────────────────────────────────────────────────────────

// Guards: the sorter's order changes, a tag is read from the middle of a text, or inboxRoutes is misread.
test('the sorter\'s rules and inboxRoutes, without Telegram', () => {
  const route = { bot: 'b', plugins: ['research', 'second-nature', 'ci'], fallback: 'research' }
  const tagOf = (plugin: string) => (plugin === 'second-nature' ? '#sn' : plugin)
  expect(sortItem({ ...route, plugins: ['only'], fallback: undefined }, '#sn x', [], tagOf)).toEqual({ to: ['only'], by: 'only' })
  expect(sortItem(route, '#sn x', ['ci'], tagOf)).toEqual({ to: ['ci'], by: 'reply' })
  expect(sortItem(route, '#SN #ci x', [], tagOf)).toEqual({ to: ['second-nature', 'ci'], by: 'tag' })
  expect(sortItem(route, 'see #sn later', [], tagOf)).toEqual({ to: ['research'], by: 'default' })
  expect(sortItem({ ...route, fallback: undefined }, 'x', ['not-linked'], tagOf)).toEqual({ ask: ['research', 'second-nature', 'ci'] })
  expect(leadingTags('  #a #b-c text #d')).toEqual(['a', 'b-c'])
  expect(fileNameOf({ kind: 'audio', fileId: 'f', fileName: 'song' })).toBe('audio.bin')
  expect(fileNameOf({ kind: 'document', fileId: 'f', fileName: '..\\x/y' })).toBe('document-.._x_y')
  const bytes = new Uint8Array([0, 255, 1, 128, 64, 7, 9])
  expect(fromBase64(toBase64(bytes))).toEqual(bytes)
  expect(joinBase64([toBase64(bytes.subarray(0, 2)), toBase64(bytes.subarray(2))])).toEqual({ base64: toBase64(bytes), length: 7 })
  const problems: string[] = []
  const read = readInboxSettings({ inboxRoutes: '@dj_memory_bot=second-nature; @dj_main_bot=research*,second-nature,ci-watch; nonsense; @x_bot=a*,b*', inboxCollectMinutes: 'soon' }, problems)
  expect(read.routes).toEqual([
    { bot: 'dj_memory_bot', plugins: ['second-nature'], fallback: undefined },
    { bot: 'dj_main_bot', plugins: ['research', 'second-nature', 'ci-watch'], fallback: 'research' },
    { bot: 'x_bot', plugins: ['a', 'b'], fallback: 'a' },
  ])
  expect(read.collectMinutes).toBe(5)
  expect(read.savedReaction).toBe('🤝')
  expect(problems).toEqual(['inboxRoutes: entry 3 is not @bot=plugin,plugin (skipped)', 'inboxRoutes: entry 4 marks more than one default with * (the first counts)', 'inboxCollectMinutes must be a number of at least 1 (read as 5)'])
  expect(readInboxSettings({ inboxSavedReaction: '', inboxDoneReaction: '🔥' })).toMatchObject({ savedReaction: '', doneReaction: '🔥' })
})

// Guards: Telegram's way of carrying files, links and reactions leaks out of the adapter, or a UTF-16 offset cuts a link.
test('the adapter reads a message\'s file and links, finds a file and reacts; the core gets its own shapes', async () => {
  const token = '444444:DDEadapterTokenForTests0123456789abc'
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const text = '🎉 https://a.example/x and more https://a.example/x'
  const answers: Record<string, unknown> = {
    getUpdates: {
      ok: true,
      result: [
        { update_id: 20, message: { message_id: 5, date: 1_796_000_000, from: { id: 4242 }, chat: { id: 4242, type: 'private' }, text, entities: [{ type: 'url', offset: 3, length: 19 }, { type: 'text_link', offset: 0, length: 2, url: 'https://b.example/y' }] } },
        { update_id: 21, message: { message_id: 6, date: 1_796_000_001, from: { id: 4242 }, chat: { id: 4242, type: 'private' }, video_note: { file_id: 'vn', file_size: 99 } } },
      ],
    },
    getFile: { ok: true, result: { file_id: 'vn', file_size: 99, file_path: 'videos/vn.mp4' } },
    setMessageReaction: { ok: true, result: true },
  }
  const net: RelayNet = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> })
    return { status: 200, text: JSON.stringify(answers[url.split('/').at(-1) ?? '']) }
  }
  const adapter = telegram('https://tg.example')
  const read = await adapter.updates(net, token, '', 0)
  expect(read.items.map(one => [one.key, one.date, one.links, one.media])).toEqual([
    ['u:20', 1_796_000_000_000, ['https://a.example/x', 'https://b.example/y'], undefined],
    ['u:21', 1_796_000_001_000, undefined, { kind: 'video', fileId: 'vn', size: 99 }],
  ])
  expect(adapter.past?.('u:20')).toBe('21')
  expect(await adapter.getFile?.(net, token, 'vn')).toEqual({ ok: true, path: 'videos/vn.mp4', size: 99 })
  expect(adapter.fileUrl?.(token, 'videos/vn.mp4')).toBe(`https://tg.example/file/bot${token}/videos/vn.mp4`)
  expect(await adapter.react?.(net, token, '4242', '6', '🤝')).toEqual({ ok: true })
  expect(calls.at(-1)?.body).toEqual({ chat_id: '4242', message_id: 6, reaction: [{ type: 'emoji', emoji: '🤝' }] })
})
