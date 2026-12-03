// The only file that knows Telegram: its Bot API address, its methods and its reply shapes.
// Adapted from Plagemes, claude-mods telegram-bridge (MIT), hooks/api.ts (parseReply, parseUpdates, scrub):
// relay keeps plain text (no HTML), private chats only, and the core's own Update shape.
import type { RelayAdapter, RelayButton, RelayNet, RelayUpdate } from '../../types'
import { CALL_TIMEOUT_MS, POLL_TIMEOUT_MS } from '../constants'

/** Telegram's Bot API, as of 2026: change it here and nowhere else (R20). */
export const TELEGRAM_API = 'https://api.telegram.org'
/** Telegram's longest message, in characters. */
const MAX_TEXT = 4096
/** What the poll asks for: messages, button taps and emoji reactions (a reaction is sent only when asked for). */
const ALLOWED_UPDATES = ['message', 'callback_query', 'message_reaction']

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '')

/** Hides the token wherever an error text carries it (the request address does). */
export const scrub = (text: string, token: string): string => (token === '' ? text : text.split(token).join('[token]'))

type Reply = { ok: boolean; result: unknown; reason: string; isUnreachable?: boolean }

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** A Bot API answer as `ok`, `result` and a readable reason that never holds the token. */
const parseReply = (status: number, text: string, token: string): Reply => {
  const body = parseJson(text)
  const json = isRecord(body) ? body : {}
  const ok = status >= 200 && status < 300 && json.ok === true
  if (ok) return { ok, result: json.result, reason: '' }
  const said = str(json.description)
  const reason = status === 401 ? 'Telegram rejected the token (401)' : `Telegram said ${status}${said === '' ? '' : `: ${said}`}`
  return { ok, result: json.result, reason: scrub(reason, token) }
}

const nameOf = (from: Record<string, unknown>): string => {
  const first = str(from.first_name)
  const username = str(from.username)
  return first !== '' ? first : username !== '' ? `@${username}` : str(from.id)
}

/** `getUpdates` result → the core's updates (messages and taps) and the next offset. */
const parseUpdates = (result: unknown, after: string): { items: RelayUpdate[]; next: string } => {
  const items: RelayUpdate[] = []
  let last = Number(after) - 1
  if (!Array.isArray(result)) return { items, next: after }
  for (const raw of result as unknown[]) {
    if (!isRecord(raw) || typeof raw.update_id !== 'number') continue
    last = Math.max(last, raw.update_id)
    const reacted = isRecord(raw.message_reaction) ? raw.message_reaction : undefined
    if (reacted !== undefined) {
      const rchat = isRecord(reacted.chat) ? reacted.chat : undefined
      const user = isRecord(reacted.user) ? reacted.user : undefined
      if (rchat === undefined || user === undefined) continue
      const emojis = (Array.isArray(reacted.new_reaction) ? reacted.new_reaction : []).flatMap(one => (isRecord(one) && typeof one.emoji === 'string' ? [one.emoji] : []))
      items.push({ key: `u:${raw.update_id}`, from: str(user.id), fromName: nameOf(user), chat: str(rchat.id), isPrivate: rchat.type === 'private', messageId: str(reacted.message_id), text: '', reaction: emojis })
      continue
    }
    const callback = isRecord(raw.callback_query) ? raw.callback_query : undefined
    const message = isRecord(raw.message) ? raw.message : isRecord(callback?.message) ? (callback.message as Record<string, unknown>) : undefined
    const chat = isRecord(message?.chat) ? (message.chat as Record<string, unknown>) : undefined
    const from = isRecord(callback?.from) ? (callback.from as Record<string, unknown>) : isRecord(message?.from) ? (message.from as Record<string, unknown>) : undefined
    if (message === undefined || chat === undefined || from === undefined) continue
    const replied = isRecord(message.reply_to_message) ? message.reply_to_message : undefined
    items.push({
      key: `u:${raw.update_id}`,
      from: str(from.id),
      fromName: nameOf(from),
      chat: str(chat.id),
      isPrivate: chat.type === 'private',
      messageId: str(message.message_id),
      text: callback !== undefined ? '' : str(message.text) || str(message.caption),
      ...(callback === undefined && replied !== undefined ? { replyTo: str(replied.message_id) } : {}),
      ...(callback !== undefined ? { tap: { tapId: str(callback.id), data: str(callback.data) } } : {}),
      ...(callback !== undefined && str(message.text) !== '' ? { about: str(message.text) } : {}),
      ...(callback === undefined && replied !== undefined && str(replied.text) !== '' ? { about: str(replied.text) } : {}),
    })
  }
  return { items, next: last >= 0 ? String(last + 1) : after }
}

const capText = (text: string): string => (text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT - 14)} …(truncated)`)

const keyboard = (buttons: readonly RelayButton[]) => ({ inline_keyboard: [buttons.map(button => ({ text: button.label.slice(0, 40), callback_data: button.data.slice(0, 64) }))] })

/** The Telegram adapter, calling the Bot API at `base` (a test points it elsewhere: R20). */
export function telegram(base: string = TELEGRAM_API): RelayAdapter {
  const call = async (net: RelayNet, token: string, method: string, params: Record<string, unknown>, timeoutMs = CALL_TIMEOUT_MS): Promise<Reply> => {
    if (token === '') return { ok: false, result: undefined, reason: 'no token set' }
    try {
      const response = await net(`${base}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params), timeoutMs })
      return parseReply(response.status, response.text, token)
    } catch (error) {
      return { ok: false, result: undefined, isUnreachable: true, reason: scrub(`Telegram unreachable: ${error instanceof Error ? error.message : String(error)}`, token) }
    }
  }
  return {
    id: 'telegram',
    title: 'Telegram',
    async check(net, token) {
      const reply = await call(net, token, 'getMe', {})
      const me = isRecord(reply.result) ? reply.result : {}
      return reply.ok ? { ok: true, name: `@${str(me.username)}`, botId: str(me.id) } : { ok: false, name: '', botId: '', reason: reply.reason, ...(reply.isUnreachable ? { isUnreachable: true } : {}) }
    },
    async send(net, token, chat, text, buttons, replyTo) {
      const reply = await call(net, token, 'sendMessage', {
        chat_id: chat,
        text: capText(text),
        link_preview_options: { is_disabled: true },
        ...(replyTo !== undefined ? { reply_parameters: { message_id: Number(replyTo), allow_sending_without_reply: true } } : {}),
        ...(buttons !== undefined && buttons.length > 0 ? { reply_markup: keyboard(buttons) } : {}),
      })
      const id = isRecord(reply.result) ? str(reply.result.message_id) : ''
      return reply.ok && id !== '' ? { ok: true, messageId: id } : { ok: false, reason: reply.ok ? 'Telegram sent no message id' : reply.reason }
    },
    async updates(net, token, after, waitSeconds) {
      const params = { ...(after === '' ? {} : { offset: Number(after) }), timeout: waitSeconds, allowed_updates: ALLOWED_UPDATES }
      const reply = await call(net, token, 'getUpdates', params, waitSeconds > 0 ? POLL_TIMEOUT_MS : CALL_TIMEOUT_MS)
      if (!reply.ok) return { ok: false, items: [], next: after, reason: reply.reason }
      return { ok: true, ...parseUpdates(reply.result, after) }
    },
    async answerTap(net, token, tapId, text) {
      await call(net, token, 'answerCallbackQuery', { callback_query_id: tapId, text })
    },
    async askNote(net, token, chat, messageId, prompt, placeholder) {
      const reply = await call(net, token, 'sendMessage', {
        chat_id: chat,
        text: capText(prompt),
        reply_parameters: { message_id: Number(messageId), allow_sending_without_reply: true },
        reply_markup: { force_reply: true, input_field_placeholder: placeholder.slice(0, 64) },
      })
      const id = isRecord(reply.result) ? str(reply.result.message_id) : ''
      return reply.ok && id !== '' ? { ok: true, messageId: id } : { ok: false, reason: reply.ok ? 'Telegram sent no message id' : reply.reason }
    },
    async clearButtons(net, token, chat, messageId) {
      await call(net, token, 'editMessageReplyMarkup', { chat_id: chat, message_id: Number(messageId), reply_markup: { inline_keyboard: [] } })
    },
  }
}
