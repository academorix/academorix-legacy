// Maintenance mode at the edge (ACA-2928): while it is on, the console's hosts (console., auth., go.,
// `<slug>.academorix.com` academy hosts, custom hostnames that reach the console), Ops and Oversight
// answer the approved outage page (src/outage.ts) instead of their app. The landing, help, status,
// the API, assets, downloads and the academy websites (which have their own outage page) never switch.
//
// The switch is one KV namespace, bound as MAINTENANCE to this Worker and to the Ops Worker (the SAME
// namespace per environment; workers/platform/edge/wrangler.jsonc, apps/academorix/ops/wrangler.jsonc). Two keys, each
// written by one writer only, so the writers never race:
//   - `maintenance:manual`  the Ops switch (apps/academorix/ops/src/worker/maintenance.ts): on, until an end time
//     (at most 8 hours later; KV forgets the key after it, and the cron below clears it too);
//   - `maintenance:auto`    this Worker's cron (every minute): on after 3 failed health checks in a row,
//     off at the first healthy one.
// Effective state: manual on (and not past its end) wins; otherwise the cron's answer. A manual "off"
// is no key at all, so it never fights a real outage the cron has seen.
// `maintenance:journal:<time>:<id>` keys are the append-only record of each switch the backend audit
// trail could not take at once (the cron's switches, and an Ops switch made while the API was down);
// the Ops Worker hands them to the API's operator trail when it answers again, then deletes them.
//
// Reading: one in-isolate copy for READ_CACHE_MS, so KV is read at most once per 15 s per isolate,
// never per request. A KV failure keeps the last answer, or "off" when there is none: an unreadable
// switch never takes the console down. Runbook: apps/academorix/docs/src/internal/runbooks/incident.md, "Maintenance mode".

import type { AppKey, Resolution } from "./table.function.ts";

/** The part of a Workers KV namespace this module uses (a stand-in in tests). */
export interface MaintenanceKv {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expiration?: number; expirationTtl?: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

/** The KV keys. The Ops Worker keeps a copy (apps/academorix/ops/src/worker/maintenance.ts); a test pins both. */
export const MAINTENANCE_KEYS = {
  manual: "maintenance:manual",
  auto: "maintenance:auto",
  journal: "maintenance:journal:",
} as const;

/** An Ops switch that is on: who, why, since when and until when (ISO times). */
export interface ManualRecord {
  readonly on: true;
  readonly until: string;
  readonly reason: string;
  readonly by: string;
  readonly at: string;
  /** False while the backend audit trail has not taken it yet (written while the API was down). */
  readonly audited: boolean;
}

/** The cron's view: the run of failed checks and whether it switched maintenance on. */
export interface AutoRecord {
  readonly on: boolean;
  readonly streak: number;
  readonly since: string | null;
  readonly checkedAt: string;
}

export interface MaintenanceState {
  readonly manual: ManualRecord | null;
  readonly auto: AutoRecord | null;
}

/** One journal entry (append-only; the Ops Worker flushes it to the operator trail). */
export interface JournalEntry {
  readonly kind: "auto" | "manual" | "expired";
  readonly on: boolean;
  readonly at: string;
  readonly by?: string;
  readonly reason?: string;
  readonly until?: string;
  readonly streak?: number;
}

/** Failed health checks in a row (one a minute) before the cron switches maintenance on. */
export const FAIL_STREAK_ON = 3;
/** How long an isolate keeps its copy of the switch. */
export const READ_CACHE_MS = 15_000;
/** How long the cron waits for `/health`. */
export const HEALTH_TIMEOUT_MS = 5_000;
/** A journal entry nobody flushed is forgotten after 30 days. */
export const JOURNAL_TTL_S = 30 * 24 * 3600;

export const OFF: MaintenanceState = { manual: null, auto: null };

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** The manual record in KV, or null when absent or not a record this code wrote. */
export function parseManual(raw: string | null): ManualRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<ManualRecord> | null;
    if (!v || v.on !== true || !isIso(v.until) || !isIso(v.at)) return null;
    return {
      on: true,
      until: v.until,
      at: v.at,
      reason: typeof v.reason === "string" ? v.reason : "",
      by: typeof v.by === "string" ? v.by : "",
      audited: v.audited === true,
    };
  } catch {
    return null;
  }
}

/** The cron's record in KV, or null when absent or unreadable. */
export function parseAuto(raw: string | null): AutoRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<AutoRecord> | null;
    if (!v || typeof v.on !== "boolean" || !isIso(v.checkedAt)) return null;
    const streak = typeof v.streak === "number" && v.streak >= 0 ? Math.floor(v.streak) : 0;
    return { on: v.on, streak, since: isIso(v.since) ? v.since : null, checkedAt: v.checkedAt };
  } catch {
    return null;
  }
}

/** A manual record still counts until its end time (auto-expiry). */
export const manualActive = (m: ManualRecord | null, now: number): boolean =>
  m !== null && Date.parse(m.until) > now;

/** Whether maintenance is on now, and which switch holds it (manual wins). */
export function effective(
  s: MaintenanceState,
  now: number,
): { on: boolean; mode: "manual" | "auto" | null } {
  if (manualActive(s.manual, now)) return { on: true, mode: "manual" };
  if (s.auto?.on) return { on: true, mode: "auto" };
  return { on: false, mode: null };
}

/**
 * The cron's next record (pure): a healthy check resets everything and switches off; a failed one
 * adds to the run, and the third in a row switches on (it stays on until a healthy check).
 */
export function nextAuto(prev: AutoRecord | null, healthy: boolean, now: number): AutoRecord {
  const checkedAt = new Date(now).toISOString();
  if (healthy) return { on: false, streak: 0, since: null, checkedAt };
  const streak = (prev?.streak ?? 0) + 1;
  const on = prev?.on === true || streak >= FAIL_STREAK_ON;
  return {
    on,
    streak,
    since: on ? (prev?.on ? (prev.since ?? checkedAt) : checkedAt) : null,
    checkedAt,
  };
}

/**
 * Whether the record must be written: only a change of switch or of the run counts. A healthy
 * minute after a healthy minute writes nothing (KV writes are counted; one a minute is not needed).
 */
export const autoChanged = (prev: AutoRecord | null, next: AutoRecord): boolean =>
  prev === null ? next.on || next.streak > 0 : prev.on !== next.on || prev.streak !== next.streak;

/** The apps whose hosts switch to the outage page. */
const SWITCHED_APPS: ReadonlySet<AppKey> = new Set<AppKey>(["console", "ops", "oversight"]);

/**
 * Hosts that never switch even if a request for one ever reached the edge: the status page (a
 * DNS-only record to Better Stack, so it never should; the table would read it as an academy slug).
 */
export const NEVER_SWITCHED: ReadonlySet<string> = new Set([
  "status.academorix.com",
  "staging.status.academorix.com",
]);

/**
 * Whether a resolved host switches to the outage page while maintenance is on. Only a host the
 * table hands to an app (an exact host, an academy `<slug>` host or a custom hostname), and only
 * when that app is the console, Ops or Oversight. Never the landing (`web`: apex, www, apps.), help
 * (`docs`), the pitch deck, the academy websites (`sites`, their own outage page), a redirect, or a
 * host that stays out of the edge (api., assets., downloads.) or nobody serves (status. is not here).
 */
export function switchedHost(host: string, r: Resolution, key: AppKey): boolean {
  if (NEVER_SWITCHED.has(host)) return false;
  if (r.kind !== "app" && r.kind !== "slug" && r.kind !== "custom") return false;
  return SWITCHED_APPS.has(key);
}

/**
 * The Ops paths that keep working while maintenance is on, so an operator can still sign in and
 * turn it off: the switch screen (`/maintenance`), its Worker endpoint (`/ops-maintenance`), the
 * API proxy (`/api/*`: session, sign-in, step-up), the sign-in pages and the built files. Every
 * other Ops page answers the outage page like the rest.
 */
export function opsPassThrough(pathname: string): boolean {
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (under("/maintenance") || under("/ops-maintenance") || under("/api") || under("/sign-in"))
    return true;
  return pathname.startsWith("/assets/") || /\/[^/]+\.[a-z0-9]+$/i.test(pathname);
}

let held: { at: number; state: MaintenanceState } | null = null;

/** Test hook: forget the in-isolate copy. */
export function resetMaintenanceCache(): void {
  held = null;
}

/** The switch, read at most once per READ_CACHE_MS per isolate. No binding = off. */
export async function readMaintenance(
  kv: MaintenanceKv | undefined,
  now: number,
): Promise<MaintenanceState> {
  if (!kv) return OFF;
  if (held && now - held.at < READ_CACHE_MS) return held.state;
  let state: MaintenanceState;
  try {
    const [manual, auto] = await Promise.all([
      kv.get(MAINTENANCE_KEYS.manual),
      kv.get(MAINTENANCE_KEYS.auto),
    ]);
    state = { manual: parseManual(manual), auto: parseAuto(auto) };
  } catch {
    state = held?.state ?? OFF;
  }
  held = { at: now, state };
  return state;
}

/** What the cron fetches `/health` with (the global `fetch` by default; a stand-in in tests). */
export type HealthFetch = (url: string, init: RequestInit) => Promise<Response>;

/** `GET <API_ORIGIN>/health` answers 2xx within HEALTH_TIMEOUT_MS. Anything else is a failure. */
export async function apiHealthy(apiOrigin: string, f: HealthFetch = fetch): Promise<boolean> {
  try {
    const res = await f(`${apiOrigin.replace(/\/+$/, "")}/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    } as RequestInit);
    await res.body?.cancel().catch(() => undefined);
    return res.ok;
  } catch {
    return false;
  }
}

/** A journal key: time first, so a listing reads in order; a random tail, so two never collide. */
export const journalKey = (at: string): string =>
  `${MAINTENANCE_KEYS.journal}${at}:${crypto.randomUUID().slice(0, 8)}`;

/** Append one journal entry (its own key: never a read-modify-write of a shared list). */
export async function appendJournal(kv: MaintenanceKv, entry: JournalEntry): Promise<void> {
  await kv.put(journalKey(entry.at), JSON.stringify(entry), { expirationTtl: JOURNAL_TTL_S });
}

/**
 * One cron run: check the API, write the cron's record when it changed (journalling a switch on or
 * off), and clear a manual record past its end (journalled as expired). Returns the new record.
 */
export async function runMaintenanceCron(
  env: { MAINTENANCE?: MaintenanceKv; API_ORIGIN?: string },
  now: number,
  f: HealthFetch = fetch,
): Promise<AutoRecord | null> {
  const kv = env.MAINTENANCE;
  if (!kv || !env.API_ORIGIN) return null;
  const healthy = await apiHealthy(env.API_ORIGIN, f);
  const [rawAuto, rawManual] = await Promise.all([
    kv.get(MAINTENANCE_KEYS.auto),
    kv.get(MAINTENANCE_KEYS.manual),
  ]);
  const prev = parseAuto(rawAuto);
  const next = nextAuto(prev, healthy, now);
  if (autoChanged(prev, next)) {
    await kv.put(MAINTENANCE_KEYS.auto, JSON.stringify(next));
    if ((prev?.on ?? false) !== next.on)
      await appendJournal(kv, {
        kind: "auto",
        on: next.on,
        at: next.checkedAt,
        streak: next.streak,
      });
  }
  const manual = parseManual(rawManual);
  if (manual && !manualActive(manual, now)) {
    await kv.delete(MAINTENANCE_KEYS.manual);
    await appendJournal(kv, {
      kind: "expired",
      on: false,
      at: new Date(now).toISOString(),
      until: manual.until,
      by: manual.by,
    });
  }
  return next;
}
