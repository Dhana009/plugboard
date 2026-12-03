// Who reads updates for a bot: one session per bot (the app allows one reader at a time).
// Adapted from Plagemes, claude-mods telegram-bridge (MIT), hooks/lease.ts: the lease, its takeover and the
// remembered keys are theirs; the per-bot lease file and the backoff numbers are relay's.
import { LEASE_STALE_MS, POLL_BACKOFF_FIRST_MS, POLL_BACKOFF_MAX_MS, SEEN_KEEP } from './constants'

/** `lease-<bot>.json`: the session that polls, its last renewal, and since when it leads. */
export type Lease = { sessionId: string; heartbeatAt: number; since: number }

/** What a session does with the lease on a beat: renew its own, take a missing or stale one, or follow. */
export const leaseAction = (lease: Lease | null, me: string, now: number): 'renew' | 'take' | 'follow' => {
  if (lease === null || lease.sessionId === '' || now - lease.heartbeatAt > LEASE_STALE_MS) return 'take'
  return lease.sessionId === me ? 'renew' : 'follow'
}

/** Whether another session holds the lease now: a leader whose beat came late (a suspended process) must stop. */
export const isLeaseTaken = (lease: Lease | null, me: string, now: number): boolean =>
  lease !== null && lease.sessionId !== '' && lease.sessionId !== me && now - lease.heartbeatAt <= LEASE_STALE_MS

export const parseLease = (value: unknown): Lease | null => {
  if (typeof value !== 'object' || value === null) return null
  const lease = value as Partial<Lease>
  return typeof lease.sessionId === 'string' && typeof lease.heartbeatAt === 'number'
    ? { sessionId: lease.sessionId, heartbeatAt: lease.heartbeatAt, since: typeof lease.since === 'number' ? lease.since : lease.heartbeatAt }
    : null
}

/** Remembers `keys` as handled, newest last, keeping the list bounded. */
export const remember = (seen: readonly string[], keys: readonly string[]): string[] => {
  const merged = [...seen.filter(key => !keys.includes(key)), ...keys]
  return merged.length > SEEN_KEEP ? merged.slice(-SEEN_KEEP) : merged
}

/** The wait after a failed poll: doubling from the first, up to the cap. */
export const backoff = (previousMs: number): number => Math.min(POLL_BACKOFF_MAX_MS, previousMs <= 0 ? POLL_BACKOFF_FIRST_MS : previousMs * 2)
