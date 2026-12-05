/** The bot-token file (docs/design/relay-token-file-v1.md): one plain file, one line per bot, `@bot_name=token`. */

/** The file's name, inside relay's own folder (~/.claude/plugboard/relay/). */
export const TOKEN_FILE = 'bots.env'

/** What `/relay inbox new` writes when the file is missing: comments only, no token. */
export const TOKEN_FILE_TEMPLATE = ['# One line per bot:  @bot_name=token', ''].join('\n')

/** Telegram's token shape: digits, a colon, then letters, digits, _ and -. */
const TOKEN = /^\d{5,}:[\w-]{20,}$/

/**
 * The tokens in the file, and what was wrong, in words that never quote a token (a line is named by its number).
 * A bare token on its own line is accepted too; a label before = is only for the person's eyes (the bot's own name
 * comes from Telegram).
 */
export function parseTokenFile(text: string): { tokens: string[]; problems: string[] } {
  const tokens: string[] = []
  const problems: string[] = []
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) return
    const cut = line.indexOf('=')
    const token = (cut >= 0 ? line.slice(cut + 1) : line).trim()
    if (!TOKEN.test(token)) return void problems.push(`bots.env line ${index + 1} is not @bot_name=token (skipped)`)
    if (!tokens.includes(token)) tokens.push(token)
  })
  return { tokens, problems }
}

/** `telegramInboxTokens` (comma-separated) with the file's tokens added once. */
export const withTokens = (existing: unknown, add: readonly string[]): string => {
  const have = (typeof existing === 'string' ? existing : '').split(/[\s,]+/).filter(one => one !== '')
  return [...new Set([...have, ...add])].join(',')
}
