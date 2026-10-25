import { localDateOf, type IsoDate } from "@academorix/domain";
import { getAuthData } from "~encore/auth";

/*
 * The academy's calendar day (CXF-014): "today" for credential validity, medical clearance and
 * document expiry flips at local midnight in the academy's zone (scheduling's calendar setting),
 * not at UTC midnight (04:00 in Dubai). The zone is cached per tenant and refreshed in the
 * background, so `academyToday()` stays synchronous for the many call sites that need it.
 * Each service passes its own scheduling call (Encore resolves calls inside a service only).
 * shortcut: a tenant's first request after a deploy (and crons, which have no caller) use UTC;
 * pass the zone explicitly where a cron decides by date.
 */

const TTL_MS = 5 * 60_000;

export function academyClock(fetchZone: () => Promise<{ timeZone: string }>) {
  const zones = new Map<string, { zone: string; at: number }>();
  const refreshing = new Set<string>();

  const callerTenant = (): string | null => {
    try {
      return getAuthData()?.tenantID ?? null;
    } catch {
      return null;
    }
  };

  const refresh = (tenant: string) => {
    if (refreshing.has(tenant)) return;
    refreshing.add(tenant);
    fetchZone()
      .then(({ timeZone }) => zones.set(tenant, { zone: timeZone, at: Date.now() }))
      .catch(() => undefined)
      .finally(() => refreshing.delete(tenant));
  };

  /** The caller's academy zone (cached; UTC until first known). */
  const academyZone = (): string => {
    const tenant = callerTenant();
    if (!tenant) return "UTC";
    const hit = zones.get(tenant);
    if (!hit || Date.now() - hit.at > TTL_MS) refresh(tenant);
    return hit?.zone ?? "UTC";
  };

  /** Today's date in the caller's academy zone. */
  const academyToday = (now = new Date()): IsoDate => localDateOf(now, academyZone());

  return { academyZone, academyToday };
}
