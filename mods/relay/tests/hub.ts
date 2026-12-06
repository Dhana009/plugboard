// A stand-in for mods-hub in relay's tests, with no real hub (docs/MOD_CONTRACT.md section 10).
// Adapted from plugboard's shared/testing/hub.ts and Plagemes' claude-mods telegram-bridge tests/mods-hub.ts (MIT).
// relay is bound to the hub, so it may not vendor the hub's contract (docs/ARCHITECTURE.md section 2): this
// stand-in reads the contract's types through the engine's own `EngineInterface['mods']`.
//
// Two parts: `fakeHub(on)`, the test's own hooks beneath every plugin (they record and answer from memory), and
// `hubRouter`, an inline plugin named mods-hub that does the one thing a test hook may not (call `$`): hand each
// routed notice to its push channel, as the hub's router does. `sender` is a plugin that knows no Telegram.
import type { EngineInterface, On } from 'claude-code'
import type { Plugin } from 'claude-code/testing'

type Mods = EngineInterface['mods']
type Mode = Awaited<ReturnType<Mods['mode']>>

export type FakeHub = {
  mode: Mode
  published: { topic: string; data: unknown }[]
  notified: Parameters<Mods['notify']>[0][]
  channels: Parameters<Mods['registerChannel']>[0][]
  statuses: { id: string; status: string; detail?: string }[]
}

const METHODS = ['publish', 'recent', 'latest', 'notify', 'mode', 'setMode', 'setPresence', 'registerTab', 'showTab', 'registerChannel', 'channelStatus', 'deliver', 'drain', 'stop', 'hello', 'installed', 'share', 'read']

/** The hub's answers, from memory; `presence` is where the owner is (`/hub away` sets it in the real hub). */
export function fakeHub(on: On, presence: 'here' | 'idle' | 'away' = 'here'): FakeHub {
  const hub: FakeHub = {
    mode: { presence, isSilent: false, silentUntil: null, isNight: false, quietHours: '22:00-07:00', interaction: 'auto', canAsk: presence === 'away' },
    published: [],
    notified: [],
    channels: [],
    statuses: [],
  }
  const bottom = Object.fromEntries(METHODS.map(method => [method, async () => undefined])) as unknown as Mods
  on('engine.create', async (_$, e, next) => ({ ...(await next(e)), mods: bottom }))
  on('mods.publish', (_$, e) => {
    hub.published.push({ topic: e.topic, data: e.data })
    return { value: { id: `p${hub.published.length}` } }
  })
  on('mods.notify', (_$, e) => {
    hub.notified.push(e)
    return { value: { id: `n${hub.notified.length}`, targets: ['toast', 'telegram'], held: false } }
  })
  on('mods.mode', () => ({ value: hub.mode }))
  on('mods.hello', () => ({ value: { installed: { hello: [], plugins: [], listedAt: null } } }))
  on('mods.registerChannel', (_$, e) => {
    hub.channels.push(e)
    return { value: { channels: [] } }
  })
  on('mods.channelStatus', (_$, e) => {
    hub.statuses.push(e)
    return { value: { channels: [] } }
  })
  on('mods.deliver', () => ({ value: { isDelivered: false, reason: 'no mod delivers to this channel' } }))
  return hub
}

/**
 * The hub's router: each notice the hub routes to a channel is handed to that channel's owner (`mods.deliver`). Its
 * source is `sender`, or the test's `from` (a second plugin speaking in the same chat).
 */
export const hubRouter: Plugin = {
  name: 'mods-hub',
  register(on) {
    on('mods.notify', async ($, e, next) => {
      const answer = await next(e)
      const routed = 'value' in answer ? answer.value : undefined
      for (const channel of routed?.targets.filter(target => target !== 'toast') ?? []) {
        await $.mods.deliver({ channel, notice: { ...e, id: routed?.id ?? '', source: (e as { from?: string }).from ?? 'sender', at: 0, targets: routed?.targets ?? [], held: false } })
      }
      return answer
    })
  },
}

/** A plugin of some project that reaches the owner through the hub's door alone: no address, no token (R3). */
export const sender: Plugin = {
  name: 'sender',
  register(on) {
    on('tool.call', async ($, e, next) => {
      const command = e.tool === 'Bash' ? String(e.command) : ''
      if (!command.startsWith('hub-notify ')) return next(e)
      const result = await $.mods.notify(JSON.parse(command.slice('hub-notify '.length)))
      return { result: JSON.stringify(result) }
    })
  },
}

export const plugins = [hubRouter, sender]

/** The sender plugin calls `hubNotify`; resolves the hub's answer. */
export async function hubNotify($: { tool: { call: (input: { tool: 'Bash'; command: string }) => Promise<{ result?: unknown }> } }, input: Parameters<Mods['notify']>[0]): Promise<string> {
  return String((await $.tool.call({ tool: 'Bash', command: `hub-notify ${JSON.stringify(input)}` })).result)
}
