/** The bot-token file (docs/design/relay-token-file-v1.md): one plain file, one line per bot, `@bot_name=token`. */

/** The file's name, inside relay's own folder (~/.claude/plugboard/relay/). */
export const TOKEN_FILE = 'bots.env'

/** What `/relay inbox new` writes when the file is missing: comments only, no token. */
export const TOKEN_FILE_TEMPLATE = ['# One line per bot:  @bot_name=token', '# Several bots? End the line of the one that sends notices with:  # notices', ''].join('\n')

/** The trailing comment that marks the bot notices go out through (v1.1): a space, #, then the word. */
const NOTICES_MARK = /^notices\b/i

/** Telegram's token shape: digits, a colon, then letters, digits, _ and -. */
const TOKEN = /^\d{5,}:[\w-]{20,}$/

/**
 * The tokens in the file, and what was wrong, in words that never quote a token (a line is named by its number).
 * A bare token on its own line is accepted too; a label before = is only for the person's eyes (the bot's own name
 * comes from Telegram).
 */
export function parseTokenFile(text: string): { tokens: string[]; problems: string[]; notices: string } {
  const tokens: string[] = []
  const problems: string[] = []
  const marked: string[] = []
  text.split(/\r?\n/).forEach((raw, index) => {
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) return
    // A token holds no space or #, so " #" starts the line's comment (v1.1: "# notices" marks the sending bot).
    const hash = trimmed.search(/\s#/)
    const line = hash < 0 ? trimmed : trimmed.slice(0, hash).trim()
    const comment = hash < 0 ? '' : trimmed.slice(hash).trim().replace(/^#+/, '').trim()
    const cut = line.indexOf('=')
    const token = (cut >= 0 ? line.slice(cut + 1) : line).trim()
    if (!TOKEN.test(token)) return void problems.push(`bots.env line ${index + 1} is not @bot_name=token (skipped)`)
    if (!tokens.includes(token)) tokens.push(token)
    if (!NOTICES_MARK.test(comment)) return
    if (marked.length > 0 && !marked.includes(token)) problems.push(`bots.env line ${index + 1} is marked # notices too (the first mark counts)`)
    marked.push(token)
  })
  return { tokens, problems, notices: marked[0] ?? tokens[0] ?? '' }
}

/** `telegramInboxTokens` (comma-separated) with the file's tokens added once. */
export const withTokens = (existing: unknown, add: readonly string[]): string => {
  const have = (typeof existing === 'string' ? existing : '').split(/[\s,]+/).filter(one => one !== '')
  return [...new Set([...have, ...add])].join(',')
}
