// The Telegram adapter through its own door, with its address moved: when Telegram changes, this file and
// hooks/adapters/telegram.ts change; the plugin-side tests (relay.test.ts, contract.test.ts) do not (R20).
import { expect, test } from 'claude-code/testing'

import type { RelayNet } from '../types'
import { telegram } from '../hooks/adapters/telegram'

const TOKEN = '333333:CCEmovedTokenForTests0123456789abcde'

// Guards: Telegram moves or changes its API and every plugin that sends must be changed too.
test('R20: the adapter alone holds Telegram\'s address and formats; the core gets its own shapes back', async () => {
  const calls: { url: string; body: Record<string, unknown>; timeoutMs: number }[] = []
  const answers: Record<string, unknown> = {
    getMe: { ok: true, result: { id: 333333, username: 'moved_bot' } },
    sendMessage: { ok: true, result: { message_id: 42 } },
    getUpdates: {
      ok: true,
      result: [
        { update_id: 7, message: { message_id: 9, from: { id: 4242, first_name: 'Owner' }, chat: { id: 4242, type: 'private' }, text: 'yes', reply_to_message: { message_id: 42 } } },
        { update_id: 8, callback_query: { id: 'cb8', from: { id: 4242, first_name: 'Owner' }, data: 'r:abc:allow', message: { message_id: 42, chat: { id: 4242, type: 'private' } } } },
      ],
    },
    answerCallbackQuery: { ok: true, result: true },
    editMessageReplyMarkup: { ok: true, result: true },
  }
  const net: RelayNet = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown>, timeoutMs: init.timeoutMs })
    return { status: 200, text: JSON.stringify(answers[url.split('/').at(-1) ?? '']) }
  }
  const adapter = telegram('https://tg.example')
  expect(await adapter.check(net, TOKEN)).toEqual({ ok: true, name: '@moved_bot', botId: '333333' })
  expect(await adapter.send(net, TOKEN, '4242', 'hello', [{ label: 'Allow', data: 'r:abc:allow' }])).toEqual({ ok: true, messageId: '42' })
  const updates = await adapter.updates(net, TOKEN, '', 25)
  expect(updates.next).toBe('9')
  expect(updates.items).toEqual([
    { key: 'u:7', from: '4242', fromName: 'Owner', chat: '4242', isPrivate: true, messageId: '9', text: 'yes', replyTo: '42' },
    { key: 'u:8', from: '4242', fromName: 'Owner', chat: '4242', isPrivate: true, messageId: '42', text: '', tap: { tapId: 'cb8', data: 'r:abc:allow' } },
  ])
  await adapter.answerTap(net, TOKEN, 'cb8', 'Allowed.')
  await adapter.clearButtons(net, TOKEN, '4242', '42')
  expect(calls.map(call => call.url)).toEqual(['getMe', 'sendMessage', 'getUpdates', 'answerCallbackQuery', 'editMessageReplyMarkup'].map(method => `https://tg.example/bot${TOKEN}/${method}`))
  expect(calls[1]?.body.reply_markup).toEqual({ inline_keyboard: [[{ text: 'Allow', callback_data: 'r:abc:allow' }]] })

  // A failure's reason never carries the token, even when the error text holds the address.
  const down: RelayNet = async url => {
    throw new Error(`connect ECONNREFUSED ${url}`)
  }
  const failed = await adapter.send(down, TOKEN, '4242', 'hello')
  expect(failed.ok).toBe(false)
  expect(failed.reason).toContain('https://tg.example/bot[token]/sendMessage')
})
