/** The pure parts of `/relay inbox` (docs/design/relay-inbox-setup-v1.md, step 5): how a plugin is added to inboxRoutes. */

/** `inboxRoutes` without `bot`'s entry (a bot that was deleted); every other entry is kept as it was, in order. */
export function removeBot(routes: string, bot: string): string {
  const name = bot.replace(/^@/, '').toLowerCase()
  return routes
    .split(/[;\n]/)
    .map(entry => entry.trim())
    .filter(entry => entry !== '' && entry.slice(0, Math.max(entry.indexOf('='), 0)).trim().replace(/^@/, '').toLowerCase() !== name)
    .join('; ')
}

/**
 * `inboxRoutes` with `plugin` added to `bot`. A bot with no entry gets `@bot=plugin`; a bot with an entry gets the
 * plugin added once, never starred (a `*` default already there stays; the new plugin never takes over untagged
 * messages); other bots' entries, and entries that do not read, are kept as they were, in order.
 */
export function addRoute(routes: string, bot: string, plugin: string): string {
  const name = bot.replace(/^@/, '')
  const entries = routes.split(/[;\n]/).map(entry => entry.trim()).filter(entry => entry !== '')
  let found = false
  const next = entries.map(entry => {
    const cut = entry.indexOf('=')
    const own = cut > 0 ? entry.slice(0, cut).trim().replace(/^@/, '') : ''
    if (own.toLowerCase() !== name.toLowerCase()) return entry
    found = true
    const names = entry.slice(cut + 1).split(',').map(one => one.trim()).filter(one => one !== '')
    if (names.some(one => one.replace(/\*$/, '').trim() === plugin)) return entry
    return `@${own}=${[...names, plugin].join(',')}`
  })
  return (found ? next : [...next, `@${name}=${plugin}`]).join('; ')
}
