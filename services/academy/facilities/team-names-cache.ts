/*
 * A small expiring memory of team names, per academy: the live Venue page asks for the names of the teams on now
 * every few seconds, and scheduling answers with whole rosters. A group's name changes rarely, so a name is kept
 * for a minute (a rename shows within it). Names only: nothing about a person is kept here. Bounded: when full, the
 * oldest entries go first. The clock is passed in so a test needs no timers.
 */

export interface NameCache {
  get(tenantId: string, teamId: string): string | undefined;
  set(tenantId: string, teamId: string, name: string): void;
  size(): number;
}

export const TEAM_NAME_TTL_MS = 60_000;
export const TEAM_NAME_MAX = 2_000;

export function createNameCache(
  ttlMs: number = TEAM_NAME_TTL_MS,
  max: number = TEAM_NAME_MAX,
  now: () => number = Date.now,
): NameCache {
  const entries = new Map<string, { name: string; until: number }>();
  const keyOf = (tenantId: string, teamId: string) => `${tenantId}\u0000${teamId}`;
  return {
    get(tenantId, teamId) {
      const k = keyOf(tenantId, teamId);
      const e = entries.get(k);
      if (!e) return undefined;
      if (e.until <= now()) {
        entries.delete(k);
        return undefined;
      }
      return e.name;
    },
    set(tenantId, teamId, name) {
      const k = keyOf(tenantId, teamId);
      entries.delete(k); // a re-set moves to the newest end
      entries.set(k, { name, until: now() + ttlMs });
      while (entries.size > max) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    size: () => entries.size,
  };
}
