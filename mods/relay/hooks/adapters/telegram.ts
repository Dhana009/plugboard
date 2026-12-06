// The only file that knows Telegram: its Bot API address, its methods and its reply shapes.
// Adapted from Plagemes, claude-mods telegram-bridge (MIT), hooks/api.ts (parseReply, parseUpdates, scrub):
// relay keeps plain text (no HTML), private chats only, and the core's own Update shape.
// The inbox's reading of a message (its file, its links: mediaOf, linksOf) follows second-nature's shares collector,
// DJ's own plugin (second-nature/plugin/shares/collect.py: _file, _links; telegram.py: download).
import type { RelayAdapter, RelayButton, RelayMedia, RelayNet, RelayUpdate } from '../../types'
import { CALL_TIMEOUT_MS, POLL_TIMEOUT_MS } from '../constants'
import { boldOf, closeCut } from '../format'

/** Telegram's Bot API, as of 2026: change it here and nowhere else (R20). */
export const TELEGRAM_API = 'https://api.telegram.org'
/** Telegram's longest message, in characters. */
const MAX_TEXT = 4096
/** What the poll asks for: messages, button taps and emoji reactions (a reaction is sent only when asked for). */
const ALLOWED_UPDATES = ['message', 'callback_query', 'message_reaction']
/** The message fields that carry a file, in the order collect.py's _file reads them, and the kind each is. */
const FILE_FIELDS: readonly [string, RelayMedia['kind']][] = [['voice', 'voice'], ['audio', 'audio'], ['video_note', 'video'], ['video', 'video'], ['document', 'document']]
const URL_IN_TEXT = /https?:\/\/\S+/g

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

/** The file a message carries: the first of voice, audio, video note, video, document, then the largest photo. */
const mediaOf = (message: Record<string, unknown>): RelayMedia | undefined => {
  const sized = (part: Record<string, unknown>) => (typeof part.file_size === 'number' ? { size: part.file_size } : {})
  for (const [field, kind] of FILE_FIELDS) {
    const part = message[field]
    if (!isRecord(part) || str(part.file_id) === '') continue
    const name = str(part.file_name)
    return { kind, fileId: str(part.file_id), ...(name === '' ? {} : { fileName: name }), ...sized(part) }
  }
  const photos = Array.isArray(message.photo) ? message.photo.filter(isRecord) : []
  const largest = photos.at(-1)
  return largest === undefined || str(largest.file_id) === '' ? undefined : { kind: 'photo', fileId: str(largest.file_id), ...sized(largest) }
}

/** Every link in the text or caption, in order, once each: entities first (offsets count UTF-16 units, as JS strings do), then bare addresses. */
const linksOf = (message: Record<string, unknown>): string[] => {
  const text = str(message.text) || str(message.caption)
  const entities = Array.isArray(message.entities) ? message.entities : Array.isArray(message.caption_entities) ? message.caption_entities : []
  const found: string[] = []
  for (const entity of entities) {
    if (!isRecord(entity)) continue
    if (entity.type === 'text_link') found.push(str(entity.url))
    else if (entity.type === 'url' && typeof entity.offset === 'number' && typeof entity.length === 'number') found.push(text.slice(entity.offset, entity.offset + entity.length))
  }
  found.push(...(text.match(URL_IN_TEXT) ?? []))
  return found.filter((link, index) => link !== '' && found.indexOf(link) === index)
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
    const media = callback === undefined ? mediaOf(message) : undefined
    const links = callback === undefined ? linksOf(message) : []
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
      ...(callback === undefined && typeof message.date === 'number' && message.date > 0 ? { date: message.date * 1000 } : {}),
      ...(media === undefined ? {} : { media }),
      ...(links.length === 0 ? {} : { links }),
    })
  }
  return { items, next: last >= 0 ? String(last + 1) : after }
}

/** Telegram's longest message, never cut inside a bold span (the core's marks are still in the text here). */
const capText = (text: string): string => (text.length <= MAX_TEXT ? text : `${closeCut(text.slice(0, MAX_TEXT - 14))} …(truncated)`)

/**
 * The text Telegram gets and its bold as entities (relay-phone-v1.1, 14): the core's bold marks become
 * `{ type: 'bold', offset, length }` in UTF-16 units, counted after the cut. No `parse_mode`: nothing to escape, so
 * no text can make Telegram refuse the message. A text with no bold sends no `entities` field, as before.
 */
const withBold = (text: string): { text: string; entities?: { type: 'bold'; offset: number; length: number }[] } => {
  const bold = boldOf(capText(text))
  return bold.spans.length === 0 ? { text: bold.text } : { text: bold.text, entities: bold.spans.map(span => ({ type: 'bold', ...span })) }
}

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
        ...withBold(text),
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
        ...withBold(prompt),
        reply_parameters: { message_id: Number(messageId), allow_sending_without_reply: true },
        reply_markup: { force_reply: true, input_field_placeholder: placeholder.slice(0, 64) },
      })
      const id = isRecord(reply.result) ? str(reply.result.message_id) : ''
      return reply.ok && id !== '' ? { ok: true, messageId: id } : { ok: false, reason: reply.ok ? 'Telegram sent no message id' : reply.reason }
    },
    async clearButtons(net, token, chat, messageId) {
      await call(net, token, 'editMessageReplyMarkup', { chat_id: chat, message_id: Number(messageId), reply_markup: { inline_keyboard: [] } })
    },
    // An update's key is `u:<update_id>`; the offset past it is the next id.
    past: key => String(Number(key.slice(2)) + 1),
    async getFile(net, token, fileId) {
      const reply = await call(net, token, 'getFile', { file_id: fileId })
      const file = isRecord(reply.result) ? reply.result : {}
      if (!reply.ok) return { ok: false, reason: reply.reason, ...(/too big/i.test(reply.reason) ? { isTooBig: true } : {}), ...(reply.isUnreachable ? { isUnreachable: true } : {}) }
      if (str(file.file_path) === '') return { ok: false, reason: 'Telegram gave no file path' }
      return { ok: true, path: str(file.file_path), ...(typeof file.file_size === 'number' ? { size: file.file_size } : {}) }
    },
    fileUrl: (token, path) => `${base}/file/bot${token}/${path}`,
    async react(net, token, chat, messageId, emoji) {
      const reply = await call(net, token, 'setMessageReaction', { chat_id: chat, message_id: Number(messageId), reaction: emoji === '' ? [] : [{ type: 'emoji', emoji }] })
      return reply.ok ? { ok: true } : { ok: false, reason: reply.reason }
    },
  }
}
