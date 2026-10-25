import { localDateOf, type IsoDate } from "@academorix/domain";
import { scheduling } from "~encore/clients";
import { getAuthData } from "~encore/auth";

/*
 * The academy's calendar day (CXF-014): "today" for credential validity, medical clearance and
 * document expiry flips at local midnight in the academy's zone (scheduling's calendar setting),
 * not at UTC midnight (04:00 in Dubai). The zone is cached per tenant and refreshed in the
 * background, so `academyToday()` stays synchronous for the many call sites that need it.
 * shortcut: a tenant's first request after a deploy (and crons, which have no caller) use UTC;
 * pass the zone explicitly where a cron decides by date.
 */

const TTL_MS = 5 * 60_000;
const zones = new Map<string, { zone: string; at: number }>();
const refreshing = new Set<string>();

function callerTenant(): string | null {
  try {
    return getAuthData()?.tenantID ?? null;
  } catch {
    return null;
  }
}

function refresh(tenant: string) {
  if (refreshing.has(tenant)) return;
  refreshing.add(tenant);
  scheduling
    .scheduleCalendar()
    .then(({ timeZone }) => zones.set(tenant, { zone: timeZone, at: Date.now() }))
    .catch(() => undefined)
    .finally(() => refreshing.delete(tenant));
}

/** The caller's academy zone (cached; UTC until first known). */
export function academyZone(): string {
  const tenant = callerTenant();
  if (!tenant) return "UTC";
  const hit = zones.get(tenant);
  if (!hit || Date.now() - hit.at > TTL_MS) refresh(tenant);
  return hit?.zone ?? "UTC";
}

/** Today's date in the caller's academy zone. */
export function academyToday(now = new Date()): IsoDate {
  return localDateOf(now, academyZone());
}

/** Test hook: set a tenant's zone. */
export function setAcademyZoneForTest(tenant: string, zone: string): void {
  zones.set(tenant, { zone, at: Date.now() });
}
