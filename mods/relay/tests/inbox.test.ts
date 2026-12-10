// relay's inbox contract, row by row (docs/design/relay-inbox-v1.md, "What counts as working"): what an owner sends
// an inbox bot is saved once as an item, with its file, and sorted to the plugins it is for. A later relay runs this
// file unchanged. The cases start from second-nature's real ones (its shares collector, DJ's own plugin).
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { RelayNet } from '../types'
import { telegram } from '../hooks/adapters/telegram'
import { extensionOf, fileNameOf, fromBase64, joinBase64, leadingTags, routeTags, sortItem, toBase64 } from '../hooks/inbox'
import { leaseAction, parseLease } from '../hooks/lease'
import { homeOf, readBot, readInboxSettings, tokenFor } from '../hooks/settings'
import { jobFor } from '../hooks/schedule'
import { ALL, DIR, HOME, INBOX_TOKEN, ME, ON, OTHER, OWNER, ROOT, STRANGER, TOKEN, lead, norm, otherSession, pass, relay, say, sentTo, share, start, tap, world } from './fake'
import type { World } from './fake'
import { fakeHub, hubNotify, plugins } from './hub'

const ONE = { ...ON, inboxRoutes: '@default_bot=second-nature' } as const
const THREE = { ...ALL, inboxRoutes: '@default_bot=research*,second-nature,sender' } as const
const ASKING = { ...ON, inboxRoutes: '@default_bot=research,second-nature,sender' } as const
/** relay's keys for the fake's bots (`telegram-<bot id>`): items/<key>/, and the start of every item's key. */
const BOT = 'telegram-111111'
const INBOX_BOT = 'telegram-333333'
const MIN = 60_000
const LEASE = `${DIR}/lease-${BOT}.json`

type Saved = Record<string, unknown> & { folder: string; key: string; id: string; bot: string; kind: string; file: string | null; file_name: string | null; file_error: string | null; about: string | null; links: string[]; text: string; date: string }

/** Every item in the store, oldest update first. */
const itemsOf = (seen: World): Saved[] =>
  [...seen.files.entries()]
    .filter(([path]) => path.startsWith(`${DIR}/items/`) && path.endsWith('/item.json'))
    .map(([path, text]) => ({ ...(JSON.parse(text) as Saved), folder: path.slice(0, -'/item.json'.length) }))
    .sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)) || a.bot.localeCompare(b.bot))

const linesOf = (seen: World, path: string): Record<string, unknown>[] => (seen.files.get(path) ?? '').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as Record<string, unknown>)
/** The keys in a plugin's mailbox, in order. */
const mailOf = (seen: World, plugin: string): string[] => linesOf(seen, `${DIR}/mail/${plugin}.jsonl`).map(line => String(line.key))
const reactions = (seen: World): [number, string][] =>
  seen.tg.calls.filter(call => call.method === 'setMessageReaction').map(call => [Number(call.body.message_id), String((call.body.reaction as { emoji: string }[])[0]?.emoji ?? '')])
const updatesCalls = (seen: World) => seen.tg.calls.filter(call => call.method === 'getUpdates')
const isTmp = (seen: World): string[] => [...seen.files.keys()].filter(path => path.endsWith('.tmp'))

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
  share(seen, { media: { field: 'audio', name: 'talk.MP3' }, caption: 'the talk' })
  share(seen, { media: { field: 'photo' } })
  share(seen, { media: { field: 'video' } })
  share(seen, { media: { field: 'video_note' } })
  share(seen, { media: { field: 'document', name: 'plan.pdf' } })
  share(seen, { media: { field: 'sticker' } })
  await pass(seen, 3_000)
  const items = itemsOf(seen)
  expect(items.map(item => [item.kind, item.file, item.file_name])).toEqual([
    ['text', null, null],
    ['link', null, null],
    ['voice', 'voice.oga', null],
    ['audio', 'audio.mp3', 'talk.MP3'],
    ['photo', 'photo.jpg', null],
    ['video', 'video.mp4', null],
    ['video', 'video.mp4', null],
    ['document', 'document.pdf', 'plan.pdf'],
    ['other', null, null],
  ])
  expect(items[1]?.links).toEqual(['https://a.example/x', 'https://b.example/y'])
  expect(items[3]?.text).toBe('the talk')
  for (const item of items) if (item.file !== null) expect(seen.files.get(`${item.folder}/${item.file}`)).toMatch(/^bytes of /)
  expect(items.every(item => item.v === 1 && item.bot === BOT && item.bot_name === 'default_bot' && item.key === `${BOT}/${item.id}` && item.file_error === null)).toBe(true)
  expect(items.every(item => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(item.date) && item.folder === `${DIR}/items/${BOT}/${item.date.slice(0, 10)}/${item.id.slice(2)}`)).toBe(true)
  expect(items[0]?.telegram).toEqual({ message_id: String(9101), chat_id: OWNER })
  expect(reactions(seen).map(([, emoji]) => emoji)).toEqual(items.map(() => '🤝'))
  expect(linesOf(seen, `${DIR}/mail/second-nature.jsonl`).map(line => Object.keys(line).sort())).toEqual(items.map(() => ['at', 'key', 'path']))
  expect(mailOf(seen, 'second-nature')).toEqual(items.map(item => item.key))
  expect(hub.published.filter(event => event.topic === 'x.relay.item').map(event => event.data)).toEqual(items.map(item => ({ plugin: 'second-nature', key: item.key, path: item.folder })))
  expect(sentTo(seen)).toEqual([])
  // Saved once: the same updates read again change nothing.
  await pass(seen, 3_000)
  expect(itemsOf(seen)).toHaveLength(items.length)
  expect(isTmp(seen)).toEqual([])
})

// Guards: a sender's file name places a file outside its item folder, or puts the sender's text in a path.
test('a document named ..\\CON:x.exe is saved as document.bin inside its folder; its name is kept as text only', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  share(seen, { media: { field: 'document', name: '..\\CON:x.exe' } })
  share(seen, { media: { field: 'audio', name: '../../evil' } })
  await pass(seen, 2_000)
  const [document, audio] = itemsOf(seen)
  expect([document?.file, document?.file_name]).toEqual(['document.bin', '..\\CON:x.exe'])
  expect([audio?.file, audio?.file_name]).toEqual(['audio.bin', '../../evil'])
  const stored = [...seen.files.keys()].filter(path => path.startsWith(`${DIR}/items/`))
  expect(stored.sort()).toEqual([`${audio?.folder}/audio.bin`, `${audio?.folder}/item.json`, `${document?.folder}/document.bin`, `${document?.folder}/item.json`].sort())
})

// Guards: a voice note giving a link's reason is not tied to it, or a late one is tied to a link it has nothing to do with.
test('a voice note exactly inboxAboutMinutes (10:00) after a link belongs with it (about); one at 10:01 does not', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  const start = seen.clock.now() - 30 * MIN
  share(seen, { text: 'https://c.example/read-later', at: start })
  share(seen, { media: { field: 'voice' }, at: start + 10 * MIN })
  share(seen, { media: { field: 'voice' }, at: start + 10 * MIN + 1_000 })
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
  expect(seen.files.has(`${DIR}/feedback/${BOT}.jsonl`)).toBe(false)
})

// Guards: a file Telegram will never hand over blocks the bot, or relay refuses a file on a size it judged itself.
test('a file getFile refuses as too big is written at once without the file, with a reported size and with none', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  share(seen, { media: { field: 'video', size: 25 * 1024 * 1024 } })
  share(seen, { media: { field: 'document', name: 'big.zip', size: 21 * 1024 * 1024, isSizeHidden: true } })
  share(seen, { text: 'after the big ones' })
  await pass(seen, 2_000)
  const [video, document, after] = itemsOf(seen)
  expect([video?.file, document?.file]).toEqual([null, null])
  expect(video?.file_error).toContain('too big')
  expect(document?.file_error).toContain('too big')
  expect(after?.text).toBe('after the big ones')
  expect(seen.tg.calls.filter(call => call.method === 'getFile')).toHaveLength(2)
  expect(seen.tg.downloads).toEqual([])
  expect(seen.files.has(`${DIR}/pending-${BOT}.json`) ? JSON.parse(seen.files.get(`${DIR}/pending-${BOT}.json`) ?? '{}').items : []).toEqual([])
})

// Guards: a short outage loses a file for good, or a failing file holds up the messages sent after it.
test('a download failing then succeeding: the message waits on the pending list, later ones are saved, then it is saved with its file', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  const sentAt = seen.clock.now() - 2 * MIN
  const voice = share(seen, { media: { field: 'voice' }, at: sentAt })
  share(seen, { text: 'sent after the voice note' })
  seen.tg.failing.set(voice.fileId, 2)
  expect(await relay($, 'collect')).toBe('relay collect:\n  @default_bot: collected, 1 saved, 1 file to try again')
  expect(itemsOf(seen).map(item => item.text)).toEqual(['sent after the voice note'])
  await seen.clock.advance(10_000)
  expect(await relay($, 'collect')).toContain('0 saved, 1 file to try again')
  // The offset moved past the voice note at once: it is never read from Telegram again.
  expect(updatesCalls(seen).slice(1).every(call => Number(call.body.offset) > voice.update)).toBe(true)
  await seen.clock.advance(20_000)
  expect(await relay($, 'collect')).toBe('relay collect:\n  @default_bot: collected, 1 saved')
  const [saved] = itemsOf(seen)
  expect([saved?.kind, saved?.file, saved?.file_error]).toEqual(['voice', 'voice.oga', null])
  expect(Date.parse(saved?.date ?? '')).toBe(Math.floor(sentAt / 1000) * 1000)
  expect(mailOf(seen, 'second-nature')).toEqual([itemsOf(seen)[1]?.key, saved?.key])
})

// Guards: one file that never downloads blocks the bot's later messages until Telegram's 24-hour hold loses them.
test('a download failing for the whole give-up time: three later messages are saved at once, it is saved without its file after 24 h', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  const stuck = share(seen, { media: { field: 'photo' } })
  seen.tg.failing.set(stuck.fileId, 1_000_000)
  for (const text of ['one', 'two', 'three']) share(seen, { text })
  await relay($, 'collect')
  expect(itemsOf(seen).map(item => item.text)).toEqual(['one', 'two', 'three'])
  for (let hour = 0; hour < 23; hour += 1) {
    await seen.clock.advance(60 * MIN)
    await relay($, 'collect')
  }
  expect(itemsOf(seen)).toHaveLength(3)
  await seen.clock.advance(61 * MIN)
  await relay($, 'collect')
  const photo = itemsOf(seen)[0]
  expect([photo?.kind, photo?.file]).toEqual(['photo', null])
  expect(photo?.file_error).toContain('gave up after 24 h')
  expect(JSON.parse(seen.files.get(`${DIR}/pending-${BOT}.json`) ?? '{}').items).toEqual([])
})

// Guards: a file over the engine's 4 MiB limit is lost, or the bot's token shows in the process list while curl runs.
test('a file over 4 MiB is downloaded by curl with the address on standard input; with no curl it is kept without the file', { plugins, options: ONE }, async ($, on) => {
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
  expect(JSON.parse(seen.files.get(LEASE) ?? '{}')).toMatchObject({ sessionId: '' })
  seen.tg.conflict.delete(TOKEN)
  await relay($, 'collect')
  expect(itemsOf(seen).map(item => item.text)).toEqual(['kept through a conflict'])
  const runs = linesOf(seen, `${DIR}/log/collect.jsonl`)
  expect(runs.map(run => run.ok)).toEqual([false, true])
  expect(JSON.stringify(runs)).not.toContain('kept through a conflict')
})

// ── Sorting ──────────────────────────────────────────────────────────────────────────────────────────

// Guards: on a bot shared by several plugins a message lands with the wrong plugin, or with none.
test('on a bot with three plugins: tags (asked and by name), a reply, a reply to a plugin\'s notice, then the default decide', { plugins, options: THREE }, async ($, on) => {
  const seen = world(on, { files: { [`${DIR}/asks/second-nature.json`]: JSON.stringify({ plugin: 'second-nature', why: 'turns voice notes into notes', tag: '#sn' }) } })
  const hub = fakeHub(on)
  await lead($, seen)
  const tagged = share(seen, { text: '#sn the blue door' })
  share(seen, { text: '#research #sender both of you' })
  share(seen, { text: 'no tag at all' })
  share(seen, { media: { field: 'voice' }, replyTo: tagged.message })
  share(seen, { text: '#second-nature by its name' })
  await pass(seen, 2_000)
  await hubNotify($, { level: 'info', title: 'Build finished', topic: 'ci.result' })
  await seen.clock.advance(100)
  const notice = sentTo(seen).at(-1)
  share(seen, { text: 'why so slow?', replyTo: notice?.id })
  await pass(seen, 2_000)
  const keys = itemsOf(seen).map(item => item.key)
  expect(mailOf(seen, 'second-nature')).toEqual([keys[0], keys[3], keys[4]])
  expect(mailOf(seen, 'research')).toEqual([keys[1], keys[2]])
  expect(mailOf(seen, 'sender')).toEqual([keys[1], keys[5]])
  // The reply to the notice is still feedback on it, as on any bot.
  expect(linesOf(seen, `${DIR}/feedback/${BOT}.jsonl`)).toEqual([expect.objectContaining({ kind: 'note', value: 'why so slow?', messageId: String(notice?.id) })])
  expect(hub.published.filter(event => event.topic === 'x.relay.item')).toHaveLength(7)
})

// Guards: a reply to a notice of a plugin not linked to the inbox bot is lost, or stops being feedback.
test('a reply to the notice of a plugin not linked to the bot is feedback, and an item the other rules sort (here the default)', { plugins, options: { ...ALL, inboxRoutes: '@default_bot=research*,second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'info', title: 'Deploy finished', topic: 'deploy.finished' })
  await seen.clock.advance(100)
  const notice = sentTo(seen).at(-1)
  share(seen, { text: 'took too long', replyTo: notice?.id })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  expect(item?.reply_to).toBe(String(notice?.id))
  expect(mailOf(seen, 'research')).toEqual([item?.key])
  expect(linesOf(seen, `${DIR}/feedback/${BOT}.jsonl`)).toEqual([expect.objectContaining({ kind: 'note', value: 'took too long', messageId: String(notice?.id) })])
})

// Guards: a voice note answering an unlinked plugin's notice is lost: it is no feedback (no text), so only the inbox keeps it.
test('a voice reply to the notice of a plugin not linked to the bot is an item, sorted to the bot\'s default', { plugins, options: { ...ALL, inboxRoutes: '@default_bot=research*,second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  await hubNotify($, { level: 'info', title: 'Deploy finished', topic: 'deploy.finished' })
  await seen.clock.advance(100)
  const notice = sentTo(seen).at(-1)
  share(seen, { media: { field: 'voice' }, replyTo: notice?.id })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  expect([item?.kind, item?.file, item?.reply_to]).toEqual(['voice', 'voice.oga', String(notice?.id)])
  expect(mailOf(seen, 'research')).toEqual([item?.key])
  expect(seen.files.has(`${DIR}/feedback/${BOT}.jsonl`)).toBe(false)
})

// Guards: a tag meant for a plugin on another bot, or one two plugins share, sends a message to the wrong plugin.
test('a tag of a plugin not linked to the bot is plain text; an asked tag two plugins share counts for neither', { plugins, options: { ...ON, inboxRoutes: '@default_bot=research*,alpha,beta; @memory_bot=ci-watch' } }, async ($, on) => {
  const ask = (plugin: string, tag: string) => [`${DIR}/asks/${plugin}.json`, JSON.stringify({ plugin, why: '', tag })]
  const seen = world(on, { files: Object.fromEntries([ask('alpha', '#x'), ask('beta', '#x'), ask('ci-watch', '#ci')]) })
  fakeHub(on)
  await lead($, seen)
  share(seen, { text: '#ci-watch not on this bot' })
  share(seen, { text: '#ci not on this bot either' })
  share(seen, { text: '#x shared by two' })
  share(seen, { text: '#beta by name' })
  await pass(seen, 2_000)
  const keys = itemsOf(seen).map(item => item.key)
  expect(mailOf(seen, 'research')).toEqual([keys[0], keys[1], keys[2]])
  expect(mailOf(seen, 'beta')).toEqual([keys[3]])
  expect(seen.files.has(`${DIR}/mail/alpha.jsonl`)).toBe(false)
  expect(seen.files.has(`${DIR}/mail/ci-watch.jsonl`)).toBe(false)
  expect(await relay($, 'status')).toContain('tag #x is asked by alpha and beta on this bot: it counts for none (names still work)')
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
  expect(mailOf(seen, '_unsorted')).toEqual([item?.key])
  expect(await relay($, 'status')).toContain(`Unsorted: 1: ${item?.key}`)
  tap(seen, { from: OWNER, messageId: question?.id ?? 0, data: question?.buttons[1]?.data ?? '' })
  await pass(seen, 2_000)
  expect(mailOf(seen, 'second-nature')).toEqual([item?.key])
  expect(mailOf(seen, '_unsorted')).toEqual([])
  expect(question?.buttons).toEqual([])
  expect(seen.tg.calls.filter(call => call.method === 'answerCallbackQuery').map(call => call.body.text)).toEqual(['Sent to second-nature.'])
})

// Guards: an item still waiting for "Who is this for?" is shown as done, or never gets 👍 once a tap has sorted it.
test('an item waiting in _unsorted keeps 🤝 and gets no 👍; after a tap sorts it and that plugin marks it done, it gets 👍', { plugins, options: ASKING }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const sent = share(seen, { text: 'for whom?' })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  // Every plugin on the bot marks it done while it waits: it is still no one's, so no 👍.
  for (const plugin of ['research', 'second-nature', 'sender']) seen.files.set(`${DIR}/done/${plugin}.jsonl`, `${JSON.stringify({ key: item?.key })}\n`)
  await pass(seen, 22_000)
  expect(reactions(seen)).toEqual([[sent.message, '🤝']])
  for (const plugin of ['research', 'second-nature', 'sender']) seen.files.delete(`${DIR}/done/${plugin}.jsonl`)
  const question = sentTo(seen).at(-1)
  tap(seen, { from: OWNER, messageId: question?.id ?? 0, data: question?.buttons[1]?.data ?? '' })
  await pass(seen, 11_000)
  expect(mailOf(seen, 'second-nature')).toEqual([item?.key])
  expect(reactions(seen)).toEqual([[sent.message, '🤝']])
  seen.files.set(`${DIR}/done/second-nature.jsonl`, `${JSON.stringify({ key: item?.key })}\n`)
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[sent.message, '🤝'], [sent.message, '👍']])
})

// Guards: an item that waited for a tap is forgotten after the owner gives the bot a default, or a sorted item moves.
test('an unsorted item is sorted to the new default at the next collect after the owner adds one; sorted items stay', { plugins, options: { ...ON, inboxRoutes: '@default_bot=research*,second-nature' } }, async ($, on) => {
  const folder = `${DIR}/items/${BOT}/2026-12-04/150`
  const item = { v: 1, key: `${BOT}/u:150`, id: 'u:150', bot: BOT, bot_name: 'default_bot', date: '2026-12-04T10:00:00+00:00', kind: 'text', text: 'waited for a tap', links: [], file: null, file_name: null, file_error: null, about: null, reply_to: null, telegram: { message_id: '9150', chat_id: OWNER } }
  const line = (key: string, path: string) => `${JSON.stringify({ key, path, at: 1 })}\n`
  const other = line(`${INBOX_BOT}/u:7`, `${DIR}/items/${INBOX_BOT}/2026-12-04/7`)
  const sorted = line(`${BOT}/u:149`, `${DIR}/items/${BOT}/2026-12-04/149`)
  const seen = world(on, {
    env: { RELAY_COLLECT: '1' },
    files: { [`${folder}/item.json`]: JSON.stringify(item), [`${DIR}/mail/_unsorted.jsonl`]: line(item.key, folder) + other, [`${DIR}/mail/second-nature.jsonl`]: sorted },
  })
  fakeHub(on)
  await collectRun($)
  await relay($, 'collect')
  expect(mailOf(seen, 'research')).toEqual([item.key])
  expect(seen.files.get(`${DIR}/mail/_unsorted.jsonl`)).toBe(other)
  expect(seen.files.get(`${DIR}/mail/second-nature.jsonl`)).toBe(sorted)
  await relay($, 'collect')
  expect(mailOf(seen, 'research')).toEqual([item.key])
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
  seen.files.set(`${DIR}/done/research.jsonl`, `${JSON.stringify({ key: item?.key })}\n`)
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[both.message, '🤝']])
  seen.files.set(`${DIR}/done/second-nature.jsonl`, `${JSON.stringify({ key: item?.key })}\n`)
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[both.message, '🤝'], [both.message, '👍']])
  await pass(seen, 11_000)
  expect(reactions(seen)).toHaveLength(2)
})

// Guards: two bots' items with the same update id are mixed up, so one bot's message is marked done for the other's.
test('two bots linked to one plugin, both with update 812345, one marked done: only that item gets 👍', { plugins, options: { ...ON, telegramInboxTokens: INBOX_TOKEN, inboxRoutes: '@default_bot=second-nature; @memory_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  seen.tg.nextUpdate = 812_344
  share(seen, { text: 'to the default bot' })
  seen.tg.nextUpdate = 812_344
  share(seen, { token: INBOX_TOKEN, text: 'to the memory bot' })
  await pass(seen, 2_000)
  const items = itemsOf(seen)
  expect(items.map(item => [item.key, item.text])).toEqual([[`${BOT}/u:812345`, 'to the default bot'], [`${INBOX_BOT}/u:812345`, 'to the memory bot']])
  expect(mailOf(seen, 'second-nature').sort()).toEqual([`${BOT}/u:812345`, `${INBOX_BOT}/u:812345`])
  seen.files.set(`${DIR}/done/second-nature.jsonl`, `${JSON.stringify({ key: `${INBOX_BOT}/u:812345` })}\n`)
  await pass(seen, 11_000)
  const done = seen.tg.calls.filter(call => call.method === 'setMessageReaction' && (call.body.reaction as { emoji: string }[])[0]?.emoji === '👍')
  expect(done.map(call => call.token)).toEqual([INBOX_TOKEN])
})

// ── Who collects ─────────────────────────────────────────────────────────────────────────────────────

// Guards: a scheduled run reads a bot a session already reads (Telegram's 409, or a message handled twice).
test('a session leading while a collect run starts: the run leaves the bot alone', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  const lease = JSON.stringify({ sessionId: OTHER, heartbeatAt: seen.clock.now(), since: 0 })
  seen.files.set(...otherSession({ lastSeen: seen.clock.now() }))
  seen.files.set(LEASE, lease)
  share(seen, { text: 'for the session to read' })
  await collectRun($)
  expect(await relay($, 'collect')).toContain('left alone: session sess-bbb (blog) reads it')
  expect(updatesCalls(seen)).toEqual([])
  expect(seen.files.get(LEASE)).toBe(lease)
})

// Guards: a long collect run (a 20 MB download) looks stale, and a session starts reading the same bot.
test('a collect run lasting past 30 s keeps its lease: a session would not take it', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  seen.hasCurl = true
  seen.curlMs = 45_000
  share(seen, { media: { field: 'video', size: 5_000_000 } })
  const running = relay($, 'collect')
  await pass(seen, 35_000, 1_000)
  const lease = parseLease(JSON.parse(seen.files.get(LEASE) ?? 'null'))
  expect(lease?.sessionId.startsWith('collect:')).toBe(true)
  expect(leaseAction(lease, OTHER, seen.clock.now())).toBe('follow')
  await pass(seen, 15_000, 1_000)
  expect(await running).toBe('relay collect:\n  @default_bot: collected, 1 saved')
  expect(itemsOf(seen).map(item => item.file)).toEqual(['video.mp4'])
  expect(JSON.parse(seen.files.get(LEASE) ?? '{}')).toMatchObject({ sessionId: '' })
})

// Guards: a run that lost its lease mid-download keeps writing, so two readers write the same bot's files.
test('a collect run whose lease is taken mid-run writes nothing more for that bot', { plugins, options: ONE }, async ($, on) => {
  const seen = world(on, { env: { RELAY_COLLECT: '1' } })
  fakeHub(on)
  await collectRun($)
  seen.hasCurl = true
  seen.curlMs = 40_000
  share(seen, { media: { field: 'video', size: 5_000_000 } })
  share(seen, { text: 'after the video' })
  const running = relay($, 'collect')
  await pass(seen, 15_000, 1_000)
  const taken = JSON.stringify({ sessionId: OTHER, heartbeatAt: seen.clock.now(), since: seen.clock.now() })
  seen.files.set(LEASE, taken)
  await pass(seen, 30_000, 1_000)
  expect(await running).toBe('relay collect:\n  @default_bot: stopped: another reader took the bot, 0 saved')
  expect(itemsOf(seen)).toEqual([])
  expect([...seen.files.keys()].filter(path => /\/(poll|pending|items)-/.test(path))).toEqual([])
  expect(isTmp(seen)).toEqual([])
  expect(seen.files.get(LEASE)).toBe(taken)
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
  expect(JSON.parse(seen.files.get(LEASE) ?? '{}')).toMatchObject({ sessionId: '' })
  expect(linesOf(seen, `${DIR}/log/collect.jsonl`)).toEqual([expect.objectContaining({ ok: true, bots: [{ bot: '@default_bot', result: 'collected', saved: [{ key: itemsOf(seen)[0]?.key, kind: 'text' }] }] })])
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
  expect(itemsOf(seen).map(item => [item.bot, item.bot_name, item.kind])).toEqual([[INBOX_BOT, 'memory_bot', 'voice']])
  expect(updatesCalls(seen).every(call => call.token === INBOX_TOKEN)).toBe(true)
  expect(seen.tg.calls.filter(call => call.method === 'sendMessage')).toEqual([])
  expect(await relay($, 'status')).toContain(`@memory_bot (${INBOX_BOT}) → second-nature: read by this session; 1 saved today`)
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
  seen.files.set(`${DIR}/done/second-nature.jsonl`, `${JSON.stringify({ key: item?.key })}\n`)
  const status = await relay($, 'status')
  expect(status).toContain(`@default_bot (${BOT}) → second-nature: read by this session; 1 saved today`)
  expect(status).toContain('@ghost_bot → research: no token for this bot')
  expect(status).toContain('inboxRoutes: @ghost_bot has no working token')
  expect(status).toContain('Asks waiting: ci-watch ("reads CI links you send")')
  expect(status).toContain('Mailboxes: second-nature 1 (1 done)')
  expect(status).toContain('Last collect run: none yet')
  expect(status).toContain('Scheduled collect: off')
  expect(hub.notified.map(notice => notice.title)).toEqual(['ci-watch asks to read a bot'])
})

// Guards: an edit of inboxRoutes drops a plugin's bot and nothing says so, so what the owner sends is lost for days.
test('a plugin that had a route and lost it is told again, as a warning; one still linked is not', { plugins, options: { ...ON, inboxRoutes: '@default_bot=research' } }, async ($, on) => {
  const seen = world(on, { files: {
    [`${DIR}/asks/second-nature.json`]: JSON.stringify({ plugin: 'second-nature', why: 'turns voice notes into notes', tag: '#sn' }),
    [`${DIR}/asks/research.json`]: JSON.stringify({ plugin: 'research', why: '', tag: '' }),
    [`${DIR}/asks-told.json`]: JSON.stringify({ told: [], linked: ['research', 'second-nature', 'by-hand'] }),
  } })
  const hub = fakeHub(on)
  await lead($, seen)
  expect(hub.notified.map(notice => [notice.level, notice.title])).toEqual([['warning', 'second-nature lost its bot'], ['warning', 'by-hand lost its bot']])
  expect(JSON.parse(seen.files.get(`${DIR}/asks-told.json`) ?? '{}')).toEqual({ told: ['second-nature:turns voice notes into notes'], linked: ['research'] })
})

// Guards: emptying inboxRoutes (the last route gone) loses the bot with no word, the commonest way to lose it.
test('the last route taken out still warns, and marks it told', { plugins, options: { ...ON, inboxRoutes: '' } }, async ($, on) => {
  const seen = world(on, { files: {
    [`${DIR}/asks/second-nature.json`]: JSON.stringify({ plugin: 'second-nature', why: '', tag: '' }),
    [`${DIR}/asks-told.json`]: JSON.stringify({ told: [], linked: ['second-nature'] }),
  } })
  const hub = fakeHub(on)
  await lead($, seen)
  expect(hub.notified.map(notice => notice.title)).toEqual(['second-nature lost its bot'])
  expect(JSON.parse(seen.files.get(`${DIR}/asks-told.json`) ?? '{}')).toEqual({ told: ['second-nature:'], linked: [] })
})

// Guards: the scheduled job runs the wrong command, without RELAY_COLLECT, or keeps sending its text to the model as a
// prompt once relay is gone (the cost guard), or is installed differently per system.
test('/relay schedule on writes the OS job and its cost guard and installs it; off takes it out', { plugins, options: { ...ONE, inboxCollectMinutes: 7 } }, async ($, on) => {
  const seen = world(on, { env: { CLAUDE_CONFIG_DIR: '/home/me/.claude-work' } })
  fakeHub(on)
  await lead($, seen)
  const plist = `${HOME}/Library/LaunchAgents/plugboard-relay-collect.plist`
  const guard = `${DIR}/plugboard-relay-collect.sh`
  expect(await relay($, 'schedule on')).toContain('relay schedule: on.')
  const text = seen.files.get(plist) ?? ''
  expect(text).toContain(`<string>/bin/sh</string>\n    <string>${guard}</string>`)
  expect(text).toContain('<key>RELAY_COLLECT</key><string>1</string>')
  expect(text).toContain('<key>CLAUDE_CONFIG_DIR</key><string>/home/me/.claude-work</string>')
  expect(text).toContain('<key>StartInterval</key><integer>420</integer>')
  const script = seen.files.get(guard) ?? ''
  // (a) relay installed and enabled, else the job removes itself before any claude -p; (b) the run, capped and as JSON;
  // (c) a run that reached the model, cost money or gave no local command result removes the job too.
  expect(script).toContain('LIST=$("$CLAUDE" plugin list --json 2>/dev/null) || fail "claude plugin list did not run"')
  expect(script).toContain('/"id": *"/ { done(); isRelay = ($0 ~ /"id": *"relay@/)')
  expect(script).toContain("|| remove \"relay is not installed and enabled\"")
  expect(script.indexOf('plugin list')).toBeLessThan(script.indexOf("'-p'"))
  expect(script).toContain(`OUT=$("$CLAUDE" '-p' '--no-session-persistence' '--max-budget-usd' '0.05' '--output-format' 'json' '/relay collect' 2>>"$LOG")`)
  // Only a sign of a model call removes the job; a run with no result from relay is a failure that keeps it.
  expect(script).toContain('grep -Eq \'"num_turns": *[1-9]\' && remove')
  expect(script).toContain('grep -Eq \'"total_cost_usd": *[0-9.]*[1-9]\' && remove')
  expect(script).toContain('*\'"local_command"\'*) ;; *) fail')
  expect(script).toContain(`  echo "$1" >> "$FAILING"\n  exit 0`)
  expect(script).toContain('rm -f "$FAILING"\nexit 0')
  expect(script).toContain(`  rm -f '${plist}'\n  launchctl bootout "gui/$(id -u)/plugboard-relay-collect" 2>/dev/null\n  exit 0`)
  expect(seen.processes.filter(one => one.argv[0] === 'launchctl').map(one => one.argv.join(' '))).toEqual(['launchctl bootout gui/501/plugboard-relay-collect', `launchctl bootstrap gui/501 ${plist}`])
  expect(await relay($, 'status')).toContain('Scheduled collect: on, every 7 min')
  // Runs that failed with no sign of a model call keep the job; three in a row show as failing.
  seen.files.set(`${DIR}/log/collect-failing.txt`, 'claude plugin list did not run\nclaude plugin list did not run\n')
  expect(await relay($, 'status')).toContain('Scheduled collect: on, every 7 min')
  seen.files.set(`${DIR}/log/collect-failing.txt`, 'claude plugin list did not run\nclaude plugin list did not run\nthe run gave no result from relay\n')
  expect(await relay($, 'status')).toContain('Scheduled collect: failing (the run gave no result from relay)')
  // The guard took its job out: status says so, with why.
  seen.files.delete(plist)
  seen.files.set(`${DIR}/log/collect-errors.txt`, '2026-12-04T12:00:00Z relay is not installed and enabled; the job removed itself (run /relay schedule on to start it again)\n')
  expect(await relay($, 'status')).toContain('Scheduled collect: off (it removed itself: 2026-12-04T12:00:00Z relay is not installed and enabled;')
  expect(await relay($, 'schedule off')).toContain('relay schedule: off.')
  expect([seen.files.has(plist), seen.files.has(guard)]).toEqual([false, false])

  const linux = jobFor({ platform: 'linux', claude: '/opt/claude 1/claude', home: HOME, dir: DIR, minutes: 5, path: '/usr/bin' })
  expect(linux.files.map(one => one.path)).toEqual([`${HOME}/.config/systemd/user/plugboard-relay-collect.service`, `${HOME}/.config/systemd/user/plugboard-relay-collect.timer`, guard])
  expect(linux.files[0]?.text).toContain(`ExecStart="/bin/sh" "${guard}"`)
  expect(linux.files[0]?.text).toContain('Environment=RELAY_COLLECT=1')
  expect(linux.files[1]?.text).toContain('OnUnitActiveSec=300s')
  expect(linux.files[2]?.text).toContain("CLAUDE='/opt/claude 1/claude'")
  expect(linux.files[2]?.text).toContain('  systemctl --user disable --now plugboard-relay-collect.timer 2>/dev/null\n  rm -f')
  expect(linux.on.at(-1)).toEqual(['systemctl', '--user', 'enable', '--now', 'plugboard-relay-collect.timer'])
  const windows = jobFor({ platform: 'windows', claude: 'C:/Users/me/claude.cmd', home: HOME, dir: 'C:/Users/me/.claude/plugboard/relay', minutes: 5, path: '' })
  const cmd = windows.files[1]?.text ?? ''
  expect(cmd).toContain('set RELAY_COLLECT=1\r\n')
  expect(cmd).toContain('call "C:\\Users\\me\\claude.cmd" plugin list --json > "%OUT%" 2>nul || (call :fail "claude plugin list did not run" & goto :end)\r\npowershell -NoProfile -NonInteractive -Command')
  expect(cmd).toContain("$_.id -like 'relay@*' -and $_.enabled -and $_.scope -ne 'project'")
  expect(cmd).toContain('if errorlevel 1 (call :remove "relay is not installed and enabled" & goto :end)')
  expect(cmd).toContain('call "C:\\Users\\me\\claude.cmd" "-p" "--no-session-persistence" "--max-budget-usd" "0.05" "--output-format" "json" "/relay collect"')
  expect(cmd).toContain('if ($j -and ($j.num_turns -gt 0 -or $j.total_cost_usd -gt 0)) { exit 2 } elseif ($j -and $j.local_command) { exit 0 } else { exit 1 }')
  expect(cmd).toContain('if errorlevel 2 (call :remove "the run reached the model or cost money" & goto :end)\r\nif errorlevel 1 (call :fail "the run gave no result from relay" & goto :end)')
  expect(cmd).toContain('schtasks /Delete /F /TN plugboard-relay-collect >nul 2>&1')
  // Started hidden: Task Scheduler runs wscript (no console window) on a .vbs that runs the .cmd with window style 0.
  expect(windows.files[0]?.path).toBe('C:/Users/me/.claude/plugboard/relay/plugboard-relay-collect.vbs')
  expect(windows.files[0]?.text).toContain('CreateObject("WScript.Shell").Run """C:\\Users\\me\\.claude\\plugboard\\relay\\plugboard-relay-collect.cmd""", 0, True')
  expect(windows.on[0]).toEqual(['schtasks', '/Create', '/F', '/TN', 'plugboard-relay-collect', '/SC', 'MINUTE', '/MO', '5', '/TR', 'wscript.exe //B //Nologo "C:\\Users\\me\\.claude\\plugboard\\relay\\plugboard-relay-collect.vbs"'])
})

// Guards: on Windows, where HOME is usually unset, relay's files land in "/.claude/…" or nowhere, so nothing is collected.
test('the home folder is HOME, else USERPROFILE, else HOMEDRIVE and HOMEPATH: a collect run on Windows saves under the profile', { plugins, options: ONE }, async ($, on) => {
  expect(homeOf({ HOME: '/home/dana/', USERPROFILE: 'C:\\Users\\x' })).toBe('/home/dana')
  expect(homeOf({ HOME: '', USERPROFILE: 'C:\\Users\\dana' })).toBe('C:/Users/dana')
  expect(homeOf({ HOMEDRIVE: 'D:', HOMEPATH: '\\Users\\dana' })).toBe('D:/Users/dana')
  expect(homeOf({})).toBe('')
  // The fakes find a file whichever way the engine resolved its path (Windows: a drive, or the working folder in front).
  expect(['/home/me/.claude/x', 'D:\\home\\me\\.claude\\x', 'D:\\a\\plugboard\\home\\me\\.claude\\x', '/repo/mods/relay/C:/Users/dana/x'].map(norm)).toEqual(['/home/me/.claude/x', '/home/me/.claude/x', '/home/me/.claude/x', '/repo/mods/relay/C:/Users/dana/x'])
  // A project bot for a Windows folder: \\ or /, any case of the drive path, matches the session's folder.
  const pairs: string[] = []
  const windowsBot = readBot({ telegramToken: 'd', telegramProjectTokens: 'C:\\Work\\Shop=p1, D:/blog=p2, shop=p3' }, 'telegram', pairs)
  expect(pairs).toEqual(['telegramProjectTokens: pair 3 needs a full folder path (skipped)'])
  expect(tokenFor(windowsBot, 'c:\\work\\shop\\src', '')).toEqual({ token: 'p1', folder: 'C:/Work/Shop' })
  expect(tokenFor(windowsBot, 'C:\\work\\shopping', '').token).toBe('d')
  const seen = world(on, { env: { HOME: '', USERPROFILE: 'C:\\Users\\dana', RELAY_COLLECT: '1' }, platform: 'windows' })
  fakeHub(on)
  await collectRun($)
  share(seen, { text: 'sent from a Windows machine' })
  expect(await relay($, 'collect')).toBe('relay collect:\n  @default_bot: collected, 1 saved')
  const item = [...seen.files.keys()].find(path => path.endsWith('/item.json'))
  // The engine resolves the path: on Windows to C:\\Users\\dana\\…, which the fake keys as /Users/dana/…; on macOS and
  // Linux "C:/…" is relative, so the test folder comes first. What counts is the folder under the profile.
  expect(item).toContain(`/Users/dana/.claude/plugboard/relay/items/${BOT}/`)
  expect([...seen.files.keys()].filter(path => !path.includes('/Users/dana/.claude/plugboard/relay/'))).toEqual([])
})

// ── Fixes from the review ────────────────────────────────────────────────────────────────────────────

const STATE = `${DIR}/items-${BOT}.json`

// Guards: with no owner id, an inbox bot is read and every message dropped and confirmed (lost), or polled in a tight loop.
test('an inbox bot with no owner id is not read at all (no lease, no poll for a minute); /relay setup still finds who wrote', { plugins, options: { ...ON, telegramOwnerId: '', inboxRoutes: '@default_bot=second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  say(seen, { from: STRANGER, text: 'hi bot', name: 'Alex' })
  await start($)
  await pass(seen, 60_000, 1_000)
  expect(updatesCalls(seen)).toEqual([])
  expect(seen.files.has(LEASE)).toBe(false)
  expect(await relay($, 'status')).toContain(`@default_bot (${BOT}) → second-nature: waits for your Telegram id (run /relay inbox)`)
  expect(await relay($, 'setup')).toContain('555 — Alex')
  // setup's own look: no offset, no wait, so it confirms nothing.
  expect(updatesCalls(seen).map(call => [call.body.offset, call.body.timeout])).toEqual([[undefined, 0]])
  expect(itemsOf(seen)).toEqual([])
})

// Guards: a reader file that cannot be read is taken as empty and overwritten, losing what relay knew, or a message is passed.
test('a reader file that cannot be read stops the bot until it can, is never overwritten, and no message is lost', { plugins, options: ONE }, async ($, on) => {
  const kept = JSON.stringify({ entries: [], note: 'keep me' })
  const seen = world(on, { files: { [STATE]: kept } })
  fakeHub(on)
  seen.unreadable.add(STATE)
  await lead($, seen)
  share(seen, { text: 'waits for the disk' })
  await pass(seen, 5_000)
  expect(itemsOf(seen)).toEqual([])
  expect(seen.files.get(STATE)).toBe(kept)
  seen.unreadable.delete(STATE)
  await pass(seen, 120_000, 1_000)
  expect(itemsOf(seen).map(item => item.text)).toEqual(['waits for the disk'])
})

// Guards: one damaged reader file (a cut-off write) stops the bot being read for good, or is thrown away unseen.
test('a damaged reader file is kept aside as .damaged-<time>, shown in /relay status, and the bot goes on from empty', { plugins, options: ONE }, async ($, on) => {
  const damaged = '{"entries": ['
  const seen = world(on, { files: { [STATE]: damaged } })
  fakeHub(on)
  await lead($, seen)
  share(seen, { text: 'after the damage' })
  await pass(seen, 3_000)
  expect(itemsOf(seen).map(item => item.text)).toEqual(['after the damage'])
  const aside = [...seen.files.keys()].filter(path => path.startsWith(`${STATE}.damaged-`))
  expect(aside).toHaveLength(1)
  expect(seen.files.get(aside[0] ?? '')).toBe(damaged)
  expect((JSON.parse(seen.files.get(STATE) ?? '{}') as { entries: unknown[] }).entries).toHaveLength(1)
  expect(await relay($, 'status')).toContain(`Damaged files kept aside (relay went on from empty): items-${BOT}.json.damaged-`)
  expect(seen.logs.some(line => line.to === 'debug' && line.text.includes('was not readable JSON'))).toBe(true)
})

// Guards: an item one mailbox missed is marked done (👍) by the others, never reaches that plugin, or reaches one twice.
test('a mailbox write fails: the others get theirs, no 👍; the next beat writes the missing line once, then 👍 when it is done', { plugins, options: { ...ON, inboxRoutes: '@default_bot=research,second-nature' } }, async ($, on) => {
  const seen = world(on)
  fakeHub(on)
  await lead($, seen)
  const box = `${DIR}/mail/research.jsonl`
  seen.unwritable.add(box)
  const both = share(seen, { text: '#research #second-nature for you both' })
  await pass(seen, 2_000)
  const [item] = itemsOf(seen)
  const done = (plugin: string) => seen.files.set(`${DIR}/done/${plugin}.jsonl`, `${JSON.stringify({ key: item?.key })}\n`)
  expect(mailOf(seen, 'second-nature')).toEqual([item?.key])
  expect(seen.files.has(box)).toBe(false)
  expect(await relay($, 'status')).toContain('1 with a mailbox line to write again')
  done('second-nature')
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[both.message, '🤝']])
  seen.unwritable.delete(box)
  await pass(seen, 11_000)
  expect(mailOf(seen, 'research')).toEqual([item?.key])
  expect(reactions(seen)).toEqual([[both.message, '🤝']])
  done('research')
  await pass(seen, 11_000)
  expect(reactions(seen)).toEqual([[both.message, '🤝'], [both.message, '👍']])
  await pass(seen, 22_000)
  expect([mailOf(seen, 'research'), mailOf(seen, 'second-nature')]).toEqual([[item?.key], [item?.key]])
})

// Guards: tags are read from the middle of a text, or "/" tags and asked tags written with "#" stop working.
test('tags: "#sn /research look" goes to both, "look #sn" has none, and an asked tag written "#sn" works as sn', { plugins, options: { ...ON, inboxRoutes: '@default_bot=research,second-nature,ci-watch*' } }, async ($, on) => {
  const seen = world(on, { files: { [`${DIR}/asks/second-nature.json`]: JSON.stringify({ plugin: 'second-nature', why: '', tag: '#sn' }) } })
  fakeHub(on)
  await lead($, seen)
  share(seen, { text: '#sn /research look at this' })
  share(seen, { text: 'look #sn' })
  share(seen, { text: '/SN by the slash' })
  await pass(seen, 2_000)
  const keys = itemsOf(seen).map(item => item.key)
  expect(mailOf(seen, 'second-nature')).toEqual([keys[0], keys[2]])
  expect(mailOf(seen, 'research')).toEqual([keys[0]])
  expect(mailOf(seen, 'ci-watch')).toEqual([keys[1]])
})

// ── The rules and the adapter on their own ───────────────────────────────────────────────────────────

// Guards: the sorter's order changes, a tag is read from the middle of a text, a file name becomes a path, or inboxRoutes is misread.
test('the sorter\'s rules, file names and inboxRoutes, without Telegram', () => {
  const route = { bot: 'b', plugins: ['research', 'second-nature', 'ci'], fallback: 'research' }
  const { tagsOf } = routeTags(route, { 'second-nature': '#sn', ci: '#build' })
  expect(tagsOf('second-nature')).toEqual(['second-nature', 'sn'])
  expect(sortItem({ ...route, plugins: ['only'], fallback: undefined }, '#sn x', [], tagsOf)).toEqual({ to: ['only'], by: 'only' })
  expect(sortItem(route, '#sn x', ['ci'], tagsOf)).toEqual({ to: ['ci'], by: 'reply' })
  expect(sortItem(route, '#SN #build x', [], tagsOf)).toEqual({ to: ['second-nature', 'ci'], by: 'tag' })
  expect(sortItem(route, '#second-nature x', [], tagsOf)).toEqual({ to: ['second-nature'], by: 'tag' })
  expect(sortItem(route, '#elsewhere x', [], tagsOf)).toEqual({ to: ['research'], by: 'default' })
  expect(sortItem(route, 'see #sn later', [], tagsOf)).toEqual({ to: ['research'], by: 'default' })
  expect(sortItem({ ...route, fallback: undefined }, 'x', ['not-linked'], tagsOf)).toEqual({ ask: ['research', 'second-nature', 'ci'] })
  const clash = routeTags(route, { 'second-nature': '#sn', ci: '#SN', research: '#ci' })
  expect(clash.clashes).toEqual([{ tag: 'ci', plugins: ['research'] }, { tag: 'sn', plugins: ['second-nature', 'ci'] }])
  expect([clash.tagsOf('second-nature'), clash.tagsOf('research')]).toEqual([['second-nature'], ['research']])
  expect(leadingTags('  #a #b-c text #d')).toEqual(['a', 'b-c'])
  expect(fileNameOf({ kind: 'audio', fileId: 'f', fileName: 'song' })).toEqual({ name: 'audio.bin', original: 'song' })
  expect(fileNameOf({ kind: 'voice', fileId: 'f' })).toEqual({ name: 'voice.oga', original: null })
  expect(['a.PDF', 'x.tar.gz', 'n.abcdefghijk', 'n.', 'a/b.pdf', 'c:x.exe', 'é.jpg', 'x.jp g'].map(extensionOf)).toEqual(['pdf', 'gz', 'bin', 'bin', 'bin', 'bin', 'jpg', 'bin'])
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
