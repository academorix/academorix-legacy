// Ops > Maintenance, the Worker side (ACA-2928). The switch lives in the KV namespace the edge Worker
// reads (MAINTENANCE: the SAME namespace per environment, workers/platform/edge/wrangler.jsonc and this app's
// wrangler.jsonc); this Worker writes it through its own binding: no Cloudflare API token, no new
// secret. The page talks to `/ops-maintenance` on its own origin (`src/lib/maintenance-switch.ts`).
//
//   GET  /ops-maintenance   the switch as it stands (manual, automatic, entries waiting for the trail);
//                           first hands any waiting journal entries to the API's operator trail.
//   POST /ops-maintenance   turn the manual switch on (with an end time, at most 8 hours away) or off.
//                           The API decides first (`POST /support/operator/maintenance-switch`: Operator
//                           Flag, roster `support`, a fresh second factor, a reason of 10 to 500
//                           characters, the end time) and records it in the operator trail; only its
//                           yes is written. Its refusals (step-up, not found, a bad reason) are passed
//                           on as they came, so the page's step-up flow sends the same request again.
//                           When the API cannot be reached (no answer, 502, 503, 504) nothing is written:
//                           OFF answers `maintenance_off_needs_the_api`, ON `maintenance_api_unreachable`
//                           (the page then sends the same ON to the break-glass path).
//   GET  /ops-maintenance/break-glass   (its own Access application: worker/break-glass.ts) the view and
//                           who the break-glass application let in; the owner's one-time sign-in check.
//   POST /ops-maintenance/break-glass   break-glass ON (CTO rulings 30 Nov, w2a + w2c): only while the API
//                           is not healthy, only ON, with its required end time (at most 8 hours away),
//                           for the person the break-glass application let in. Written unaudited; an
//                           append-only journal entry waits for the trail. OFF always needs the API.
//
// The keys and record shapes are the edge's (workers/platform/edge/src/functions/maintenance.ts); workers/platform/edge/src/__tests__/maintenance.test.ts
// pins this copy. Pure apart from the KV and the injected API call, so worker/maintenance.test.ts runs it.

import type { BreakGlassIdentity } from "./break-glass.ts";

/** The part of a Workers KV namespace used here (a stand-in in tests). */
export interface MaintenanceKv {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expiration?: number; expirationTtl?: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: {
    prefix: string;
    limit?: number;
  }): Promise<{ keys: { name: string }[]; list_complete?: boolean }>;
}

/** The edge's keys (workers/platform/edge/src/functions/maintenance.ts `MAINTENANCE_KEYS`). */
export const MAINTENANCE_KEYS = {
  manual: "maintenance:manual",
  auto: "maintenance:auto",
  journal: "maintenance:journal:",
} as const;

/** The longest a manual switch may stay on. */
export const MAX_MANUAL_MS = 8 * 3600 * 1000;
export const REASON_MIN = 10;
export const REASON_MAX = 500;
/** A journal entry nobody flushed is forgotten after 30 days (the edge uses the same). */
export const JOURNAL_TTL_S = 30 * 24 * 3600;
/** At most this many journal entries go to the trail per read. */
export const FLUSH_BATCH = 50;

export interface ManualRecord {
  on: true;
  until: string;
  reason: string;
  by: string;
  at: string;
  audited: boolean;
}

export interface AutoRecord {
  on: boolean;
  streak: number;
  since: string | null;
  checkedAt: string;
}

export interface JournalEntry {
  kind: "auto" | "manual" | "expired";
  on: boolean;
  at: string;
  by?: string;
  reason?: string;
  until?: string;
  streak?: number;
}

/** What the page reads (`GET /ops-maintenance`). */
export interface MaintenanceView {
  /** The binding exists in this environment. */
  configured: boolean;
  on: boolean;
  mode: "manual" | "auto" | null;
  manual: ManualRecord | null;
  auto: AutoRecord | null;
  /** Switches the operator trail has not taken yet. */
  waiting: number;
}

/** A switch the page asks for. */
export interface SwitchRequest {
  on: boolean;
  /** ISO end time; required to switch on. */
  until?: string | null;
  reason: string;
}

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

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

export function parseAuto(raw: string | null): AutoRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<AutoRecord> | null;
    if (!v || typeof v.on !== "boolean" || !isIso(v.checkedAt)) return null;
    return {
      on: v.on,
      streak: typeof v.streak === "number" && v.streak >= 0 ? Math.floor(v.streak) : 0,
      since: isIso(v.since) ? v.since : null,
      checkedAt: v.checkedAt,
    };
  } catch {
    return null;
  }
}

/** Why a switch request is refused here (the API checks the same again), or null when it is fine. */
export function switchProblem(req: unknown, now: number): string | null {
  const r = req as Partial<SwitchRequest> | null;
  if (!r || typeof r.on !== "boolean") return "maintenance_on_must_be_true_or_false";
  const reason = typeof r.reason === "string" ? r.reason.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX)
    return "maintenance_reason_must_be_10_to_500_characters";
  if (!r.on) return null;
  if (!isIso(r.until)) return "maintenance_end_time_required";
  const until = Date.parse(r.until);
  if (until <= now) return "maintenance_end_time_must_be_in_the_future";
  if (until - now > MAX_MANUAL_MS) return "maintenance_end_time_at_most_8_hours";
  return null;
}

/** The manual record for a switch-on (the API's decided values when it answered). */
export const manualRecord = (
  req: SwitchRequest & { until: string },
  by: string,
  at: string,
  audited: boolean,
): ManualRecord => ({ on: true, until: req.until, reason: req.reason.trim(), by, at, audited });

/** Write the manual switch: on = the record, kept by KV until a minute after its end; off = no key. */
export async function writeManual(kv: MaintenanceKv, record: ManualRecord | null): Promise<void> {
  if (!record) return kv.delete(MAINTENANCE_KEYS.manual);
  const expiration = Math.ceil(Date.parse(record.until) / 1000) + 60;
  await kv.put(MAINTENANCE_KEYS.manual, JSON.stringify(record), { expiration });
}

export const journalKey = (at: string): string =>
  `${MAINTENANCE_KEYS.journal}${at}:${crypto.randomUUID().slice(0, 8)}`;

export async function appendJournal(kv: MaintenanceKv, entry: JournalEntry): Promise<void> {
  await kv.put(journalKey(entry.at), JSON.stringify(entry), { expirationTtl: JOURNAL_TTL_S });
}

/** The journal entries waiting, oldest first (the key starts with the time). */
export async function readJournal(
  kv: MaintenanceKv,
): Promise<{ key: string; entry: JournalEntry }[]> {
  const { keys } = await kv.list({ prefix: MAINTENANCE_KEYS.journal, limit: 1000 });
  const out: { key: string; entry: JournalEntry }[] = [];
  for (const { name } of keys.sort((a, b) => a.name.localeCompare(b.name))) {
    const raw = await kv.get(name);
    if (!raw) continue;
    try {
      const e = JSON.parse(raw) as JournalEntry;
      if (e && typeof e.on === "boolean" && isIso(e.at)) out.push({ key: name, entry: e });
    } catch {
      // An unreadable entry is left for its TTL; it is never sent.
    }
  }
  return out;
}

/** The view of the switch now (manual past its end counts as off: auto-expiry). */
export async function readView(
  kv: MaintenanceKv | undefined,
  now: number,
): Promise<MaintenanceView> {
  if (!kv)
    return { configured: false, on: false, mode: null, manual: null, auto: null, waiting: 0 };
  const [rawManual, rawAuto, journal] = await Promise.all([
    kv.get(MAINTENANCE_KEYS.manual),
    kv.get(MAINTENANCE_KEYS.auto),
    kv.list({ prefix: MAINTENANCE_KEYS.journal, limit: 1000 }),
  ]);
  const m = parseManual(rawManual);
  const manual = m && Date.parse(m.until) > now ? m : null;
  const auto = parseAuto(rawAuto);
  const mode = manual ? "manual" : auto?.on ? "auto" : null;
  return { configured: true, on: mode !== null, mode, manual, auto, waiting: journal.keys.length };
}

/** An answer the API gave, or none at all (no connection, a timeout). */
export type ApiCall = (path: string, init: RequestInit) => Promise<Response>;

/** The API could not be reached: no answer, or a gateway answer (502, 503, 504). Not a refusal. */
export const unreachable = (res: Response | null): boolean =>
  res === null || res.status === 502 || res.status === 503 || res.status === 504;

const json = (body: unknown, status = 200, extra?: Headers): Response => {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
};

/** The cookies an API answer set (already renamed by the proxy), to pass on with our own body. */
const cookiesOf = (res: Response): Headers => {
  const h = new Headers();
  for (const c of res.headers.getSetCookie()) h.append("set-cookie", c);
  return h;
};

/** A refusal with its stable code as the message (the page shows the code). */
export const refusal = (code: string, status = 400): Response =>
  json(
    {
      code:
        status === 503
          ? "unavailable"
          : status === 403
            ? "permission_denied"
            : status === 409
              ? "failed_precondition"
              : "invalid_argument",
      message: code,
      details: { code },
    },
    status,
  );

/**
 * Hand waiting journal entries to the API's operator trail (`POST
 * /support/operator/maintenance-switch/journal`); on its yes, delete them. Best effort: any failure
 * leaves them for the next read.
 */
export async function flushJournal(kv: MaintenanceKv, call: ApiCall): Promise<number> {
  const waiting = (await readJournal(kv)).slice(0, FLUSH_BATCH);
  if (waiting.length === 0) return 0;
  let res: Response | null = null;
  try {
    res = await call("/support/operator/maintenance-switch/journal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entries: waiting.map((w) => w.entry) }),
    });
  } catch {
    return 0;
  }
  await res.body?.cancel().catch(() => undefined);
  if (!res.ok) return 0;
  await Promise.all(waiting.map((w) => kv.delete(w.key)));
  return waiting.length;
}

/** The API's decision on a switch (`POST /support/operator/maintenance-switch`). */
interface Decision {
  on: boolean;
  until: string | null;
  reason: string;
  byName: string;
  at: string;
}

/**
 * `/ops-maintenance`. `call` reaches the API with this request's session and Ops claim; every switch
 * needs the API's yes (break-glass is its own path: `handleBreakGlass`).
 */
export async function handleMaintenance(
  req: Request,
  kv: MaintenanceKv | undefined,
  call: ApiCall,
  now: number = Date.now(),
): Promise<Response> {
  if (req.method === "GET") {
    if (kv) await flushJournal(kv, call).catch(() => 0);
    return json(await readView(kv, now));
  }
  if (req.method !== "POST") return json({ code: "not_found", message: "not found" }, 404);
  if (!kv) return refusal("maintenance_switch_not_configured", 503);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return refusal("maintenance_body_must_be_json");
  }
  const problem = switchProblem(body, now);
  if (problem) return refusal(problem);
  const ask = body as SwitchRequest;
  const sent = {
    on: ask.on,
    until: ask.on ? ask.until : null,
    reason: ask.reason.trim(),
  };
  let res: Response | null = null;
  try {
    const headers = new Headers({ "content-type": "application/json" });
    const key = req.headers.get("idempotency-key");
    if (key) headers.set("idempotency-key", key);
    res = await call("/support/operator/maintenance-switch", {
      method: "POST",
      headers,
      body: JSON.stringify(sent),
    });
  } catch {
    res = null;
  }
  if (res && !unreachable(res)) {
    // A refusal (step-up, roster, reason) goes back as it came: the page's transport handles it.
    if (!res.ok) return res;
    const d = (await res.json().catch(() => null)) as Decision | null;
    if (!d || typeof d.on !== "boolean") return refusal("maintenance_api_answer_unreadable", 503);
    await writeManual(
      kv,
      d.on && d.until
        ? manualRecord({ ...sent, until: d.until, reason: d.reason }, d.byName, d.at, true)
        : null,
    );
    return json(await readView(kv, now), 200, cookiesOf(res));
  }
  // The API is away. OFF always needs the API (roster, step-up, reason, the trail); ON goes through
  // break-glass, its own path and Access application (the page retries there).
  await res?.body?.cancel().catch(() => undefined);
  if (!sent.on) return refusal("maintenance_off_needs_the_api", 503);
  return refusal("maintenance_api_unreachable", 503);
}

/**
 * `/ops-maintenance/break-glass` (ACA-2928 w2c). `who` is the person the break-glass Access application
 * let in (worker/break-glass.ts verified the token and its AUD before this runs); `apiHealthy` probes the
 * API. GET: the view and who signed in. POST: ON only, end time required and at most 8 hours away, only
 * while the API is not healthy; written unaudited with an append-only journal entry for the trail.
 */
export async function handleBreakGlass(
  req: Request,
  kv: MaintenanceKv | undefined,
  who: BreakGlassIdentity,
  apiHealthy: () => Promise<boolean>,
  now: number = Date.now(),
): Promise<Response> {
  if (req.method === "GET")
    return json({ ...(await readView(kv, now)), breakGlass: { email: who.email } });
  if (req.method !== "POST") return json({ code: "not_found", message: "not found" }, 404);
  if (!kv) return refusal("maintenance_switch_not_configured", 503);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return refusal("maintenance_body_must_be_json");
  }
  const problem = switchProblem(body, now);
  if (problem) return refusal(problem);
  const ask = body as SwitchRequest;
  // OFF always needs the API: break-glass never turns maintenance off.
  if (!ask.on || !isIso(ask.until)) return refusal("maintenance_off_needs_the_api", 503);
  // Only while the API is away: with it healthy, the normal switch (roster, step-up, trail) is the way.
  if (await apiHealthy().catch(() => false))
    return refusal("maintenance_break_glass_api_reachable", 409);
  const at = new Date(now).toISOString();
  const sent = { on: true as const, until: ask.until, reason: ask.reason.trim() };
  await writeManual(kv, manualRecord(sent, who.email, at, false));
  await appendJournal(kv, {
    kind: "manual",
    on: true,
    at,
    by: who.email,
    reason: sent.reason,
    until: sent.until,
  });
  return json(await readView(kv, now));
}
