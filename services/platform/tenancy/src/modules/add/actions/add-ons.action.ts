import { ADD_ONS, type AddOnId } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { envConfig } from "../../../../../service-kit/env-config";
import { startRefusal, startRefusalMessage } from "../../tenancy/actions/add-on-sale-rule";
import { recordSystemAudit } from "../../tenancy/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * The add-ons an academy has (the Apps marketplace's priced add-ons, `ADD_ONS` in the domain's
 * pricing-catalogue.ts; ADR 0047 §5 step 2, "an active purchase"): which are running and since
 * when. Storage: `tenant_add_ons` (migration 48), one row per stretch, RLS per academy.
 *
 *   GET  /tenancy/add-ons                       the caller's academy (staff who can see academy
 *                                               settings or edit the website): every catalogue
 *                                               add-on with `active` and `since`
 *   POST /internal/tenancy/add-ons              the same for one academy, for other services
 *                                               (marketing: the editor's "active since", the
 *                                               branded app's banner)
 *   POST /internal/tenancy/add-ons/start        start one (billing on a purchase, Ops on a grant,
 *                                               the dev seed); audited as the named system; while an
 *                                               end is still scheduled, a start LATER than the
 *                                               stretch's own start cancels that end (audited), a
 *                                               replay of the same start leaves it alone
 *   POST /internal/tenancy/add-ons/end          end the running stretch (now, or on a date up to a
 *                                               year ahead: it runs, and is paid for, until then);
 *                                               audited; `sources` limits it to stretches of those
 *                                               sources (Ops ends only its own grants, ACA-2501)
 *
 * An add-on the catalogue marks Coming (add-on-availability.ts; the Ads connector, CTO 28 Nov) is
 * never started for an academy that does not already hold it, whatever the source, with
 * `tenancy_add_on_not_launched` (add-on-sale-rule.ts); nor is one this environment is not
 * configured to run (`envConfig()`; Own WhatsApp number in production, ACA-2971), with
 * `tenancy_add_on_not_available`. One that holds it keeps its running stretch, and a replay or
 * renewal of it still answers as before. Every entry point that charges first asks the same rule
 * before its charge (`assertAddOnStartable`).
 *
 * The purchase flow itself (pricing decision D28) is the build lane's: it calls `start` / `end`.
 * Tenant ids come from the calling service (its own caller's session or its own rows), never
 * from client input. Ids, a source word and times only.
 */

export type AddOnSource = "purchase" | "operator" | "contract" | "trial";
const SOURCES: readonly AddOnSource[] = ["purchase", "operator", "contract", "trial"];

export interface AcademyAddOnWire {
  id: AddOnId;
  active: boolean;
  /** Start of the running stretch (ISO); null when not running. */
  since: string | null;
  source: AddOnSource | null;
  /**
   * Not running: when its last stretch ended (ISO), so the Website editor can say "Add-on ended";
   * null while it runs or when it never ran.
   */
  endedAt: string | null;
  /**
   * Running with an end already scheduled (ISO): it runs, and is paid for, until then. Null when no
   * end is scheduled or it is not running. A purchase while this is set cancels the end (start does
   * it, audited), so the billing and the console can say so instead of looking like a no-op.
   */
  endsAt: string | null;
}

const ADD_ON_IDS = Object.keys(ADD_ONS) as AddOnId[];
const isAddOn = (v: unknown): v is AddOnId =>
  typeof v === "string" && ADD_ON_IDS.includes(v as AddOnId);

interface Row {
  add_on: string;
  source: AddOnSource;
  active_since: Date;
}

/** The running add-ons of the academy `em` is in, by id. */
export async function runningAddOns(
  em: EntityManager,
  tenantId: string,
): Promise<Map<AddOnId, { since: string; source: AddOnSource; endsAt: string | null }>> {
  const rows = await em.execute<(Row & { ended_at: Date | null })[]>(
    `SELECT add_on, source, active_since, ended_at FROM tenant_add_ons
      WHERE tenant_id = ?::uuid AND (ended_at IS NULL OR ended_at > now()) AND active_since <= now()`,
    [fromPublicId("tenant", tenantId)],
  );
  const out = new Map<AddOnId, { since: string; source: AddOnSource; endsAt: string | null }>();
  for (const r of rows)
    if (isAddOn(r.add_on))
      out.set(r.add_on, {
        since: new Date(r.active_since).toISOString(),
        source: r.source,
        endsAt: r.ended_at ? new Date(r.ended_at).toISOString() : null,
      });
  return out;
}

/** The last stretch of each add-on that has ended, by id (the end of the latest one). */
async function endedAddOns(em: EntityManager, tenantId: string): Promise<Map<AddOnId, string>> {
  const rows = await em.execute<{ add_on: string; ended_at: Date }[]>(
    `SELECT add_on, max(ended_at) AS ended_at FROM tenant_add_ons
      WHERE tenant_id = ?::uuid AND ended_at <= now() GROUP BY add_on`,
    [fromPublicId("tenant", tenantId)],
  );
  const out = new Map<AddOnId, string>();
  for (const r of rows)
    if (isAddOn(r.add_on)) out.set(r.add_on, new Date(r.ended_at).toISOString());
  return out;
}

/** Every catalogue add-on with whether it runs for one academy (catalogue order). */
export async function academyAddOnList(tenantId: string): Promise<AcademyAddOnWire[]> {
  const { running, ended } = await withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => ({
      running: await runningAddOns(em, tenantId),
      ended: await endedAddOns(em, tenantId),
    }),
  );
  return ADD_ON_IDS.map((id) => {
    const r = running.get(id);
    return {
      id,
      active: !!r,
      since: r?.since ?? null,
      source: r?.source ?? null,
      endedAt: r ? null : (ended.get(id) ?? null),
      endsAt: r?.endsAt ?? null,
    };
  });
}

/** Whether one academy has an add-on running now (false on any doubt). */
export async function hasAddOn(tenantId: string, id: AddOnId): Promise<boolean> {
  try {
    return (await academyAddOnList(tenantId)).some((x) => x.id === id && x.active);
  } catch {
    return false;
  }
}

/** `GET /tenancy/add-ons` — the caller's academy's add-ons. */
export const academyAddOns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/add-ons" },
  async (): Promise<{ addOns: AcademyAddOnWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const root = a.grantedPaths[0]?.split(".")[0] ?? null;
      if (!can(a, "settings.tenant.view", root) && !can(a, "site.content.edit", null))
        throw coded.permissionDenied(
          "tenancy_permission_denied",
          "you can't see this academy's add-ons",
        );
      return { addOns: await academyAddOnList(a.tenantID) };
    }),
);

/** `POST /internal/tenancy/add-ons` — one academy's add-ons, for another service. */
export const academyAddOnsInternal = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons" },
  async (req: { tenantId: string }): Promise<{ addOns: AcademyAddOnWire[] }> =>
    guard(async () => ({ addOns: await academyAddOnList(req.tenantId) })),
);

/** How far ahead an add-on's start or end may be set. */
const MAX_END_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

function checked(req: { addOn: string; source?: string }): {
  addOn: AddOnId;
  source: AddOnSource;
} {
  if (!isAddOn(req.addOn))
    throw coded.invalidArgument("tenancy_unknown_add_on", "not an add-on of the catalogue");
  const source = (req.source ?? "purchase") as AddOnSource;
  if (!SOURCES.includes(source))
    throw coded.invalidArgument(
      "tenancy_unknown_add_on",
      "source is purchase, operator, contract or trial",
    );
  return { addOn: req.addOn, source };
}

/** The `sources` an end is limited to (each a known source), or null for any. */
function sourcesOf(raw: unknown): readonly AddOnSource[] | null {
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length === 0)
    throw coded.invalidArgument(
      "tenancy_unknown_add_on",
      "sources is a list of purchase, operator, contract or trial",
    );
  const out: AddOnSource[] = [];
  for (const s of raw) {
    const known = SOURCES.find((x) => x === s);
    if (!known)
      throw coded.invalidArgument(
        "tenancy_unknown_add_on",
        "sources is a list of purchase, operator, contract or trial",
      );
    out.push(known);
  }
  return out;
}

/**
 * Refuse (`failed_precondition`) to start `addOn` for an academy in THIS environment: the one check
 * (`startRefusal`, the domain's `addOnStartBlock`) that `startAddOn` makes before it writes and
 * that every entry point which charges makes before its charge (ACA-2971).
 *
 * @param addOn - The price book id, already checked against the catalogue.
 * @param holding - The academy has a running stretch of it (it keeps it: replay or renewal).
 * @throws ApiError `failed_precondition`, `tenancy_add_on_not_launched` (Coming) or
 *   `tenancy_add_on_not_available` ("This add-on isn't available yet.").
 */
export function assertAddOnStartable(addOn: AddOnId, holding: boolean): void {
  const refusal = startRefusal({ addOn, holding, config: envConfig() });
  if (refusal) throw coded.failedPrecondition(refusal, startRefusalMessage(addOn, refusal));
}

/**
 * `POST /internal/tenancy/add-ons/start` — start an add-on for one academy (a no-op while it
 * already runs: the running stretch keeps its date). `at` defaults to now. While an end is still
 * scheduled the stretch runs: a start whose `at` is LATER than the stretch's own start (or has
 * none) is a renewal and cancels that end, audited with the end it cancelled; a start whose `at`
 * is the stretch's start (or earlier) is a replay of the call that began it and leaves the
 * scheduled end alone. A billing caller therefore sends the purchase's own time as `at`.
 */
export const startAddOn = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/start" },
  async (req: {
    tenantId: string;
    addOn: string;
    source?: string;
    at?: string;
    /** usr_… of the member or operator; omitted for the billing system. */
    by?: string;
  }): Promise<{ addOn: AcademyAddOnWire }> =>
    guard(async () => {
      const { addOn, source } = checked(req);
      const at = req.at ? new Date(req.at) : new Date();
      if (Number.isNaN(at.getTime()))
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is not a date");
      // Bounded like an end: at most a year ahead and five years back (a stretch is never backdated for good).
      const nowMs = Date.now();
      if (at.getTime() > nowMs + MAX_END_AHEAD_MS)
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is more than a year ahead");
      if (at.getTime() < nowMs - 5 * MAX_END_AHEAD_MS)
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is more than five years back");
      // A grant by an operator or under a contract says who made it (the audit and the bill need it).
      if ((source === "operator" || source === "contract") && req.by === undefined)
        throw coded.invalidArgument(
          "tenancy_unknown_add_on",
          "an operator or contract grant names who made it",
        );
      // The operator id is stored and audited, so it must be a well-formed user id (never a name).
      if (req.by !== undefined) fromPublicId("user", req.by);
      // The stretch this call started or found running: its start is the audit line's stable key, so a
      // retry after a failed publish repairs the line and never repeats it (Y12).
      const since = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const tenant = fromPublicId("tenant", req.tenantId);
        // A stretch with an end date still ahead is running and keeps its start.
        const scheduled = await em.execute<
          { active_since: Date; ended_at: Date; version: string }[]
        >(
          `SELECT active_since, ended_at, xmin::text AS version FROM tenant_add_ons
            WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at > now()
            FOR UPDATE`,
          [tenant, addOn],
        );
        if (scheduled[0]) {
          const start = new Date(scheduled[0].active_since);
          // A replay of the start that began this stretch (the same `at`, or an earlier one) is
          // idempotent: it must not undo an end that was scheduled since.
          if (req.at !== undefined && at.getTime() <= start.getTime()) return start;
          // A renewal or a new grant while the end waits: the add-on goes on, and the end that was
          // paid for until then is cancelled on the record, with the date it had.
          const [cancelled] = await em.execute<{ ended_at: Date }[]>(
            `UPDATE tenant_add_ons SET ended_at = NULL
              WHERE tenant_id = ?::uuid AND add_on = ? AND active_since = ?::timestamptz
                AND ended_at > now()
              RETURNING ended_at`,
            [tenant, addOn, start],
          );
          if (cancelled) {
            const was = new Date(scheduled[0].ended_at).toISOString();
            // Sent before the commit under a key of the stretch, the end it cancelled and that end's row
            // version (`xmin`, new on every write of the row): a failed publish rolls the cancel back, so
            // the retry sees the same end and sends the same key (no lost line, no repeat), while the same
            // end date set again after this cancel is another version and so another line.
            await recordSystemAudit(req.tenantId, "Apps", {
              action: "add_on.ended",
              scopePath: "root",
              target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
              changes: [
                { field: "endsAt", before: was, after: null, class: "public" },
                ...(req.by
                  ? [{ field: "operator", before: null, after: req.by, class: "internal" }]
                  : []),
              ],
              reason: "scheduled end cancelled",
              dedupeKey: `add_on.end_cancelled:${req.tenantId}:${addOn}:${start.toISOString()}:${was}:${scheduled[0].version}`,
            });
          }
          return start;
        }
        // Off sale (Coming) or not configured in this environment (ACA-2971): no new stretch for an
        // academy that does not already hold one, before anything is written. A running stretch (the
        // insert below would be a no-op) is the academy's own and goes on.
        if (startRefusal({ addOn, holding: false, config: envConfig() })) {
          const held = await em.execute<{ add_on: string }[]>(
            `SELECT add_on FROM tenant_add_ons
              WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at IS NULL LIMIT 1`,
            [tenant, addOn],
          );
          assertAddOnStartable(addOn, held.length > 0);
        }
        const rows = await em.execute<{ add_on: string }[]>(
          `INSERT INTO tenant_add_ons (tenant_id, add_on, source, active_since, created_by)
           VALUES (?::uuid, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, add_on) WHERE ended_at IS NULL DO NOTHING
           RETURNING add_on`,
          [tenant, addOn, source, at, req.by ?? null],
        );
        if (rows.length > 0) return at;
        const running = await em.execute<{ active_since: Date }[]>(
          `SELECT active_since FROM tenant_add_ons
            WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at IS NULL`,
          [tenant, addOn],
        );
        return running[0] ? new Date(running[0].active_since) : null;
      });
      if (since)
        await recordSystemAudit(req.tenantId, "Apps", {
          action: "add_on.started",
          scopePath: "root",
          target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
          changes: [
            { field: "source", before: null, after: source, class: "public" },
            // Who granted it: an id, never a name.
            ...(req.by
              ? [{ field: "operator", before: null, after: req.by, class: "internal" }]
              : []),
          ],
          dedupeKey: `add_on.started:${req.tenantId}:${addOn}:${since.toISOString()}`,
        });
      const now = (await academyAddOnList(req.tenantId)).find((x) => x.id === addOn)!;
      return { addOn: now };
    }),
);

/**
 * `POST /internal/tenancy/add-ons/end` — end the running stretch of an add-on (no-op if none).
 * `at` omitted = now; a past or present date ends it now; a future date (at most a year ahead)
 * keeps it running until then. A date before the stretch's start is refused. The audit line
 * states the end time STORED on the row (never the request's), and its key is (academy, add-on,
 * the stretch's start, that stored end, the row's version `xmin`): a retry after a failed publish,
 * whatever `at` it passes, finds the same stored end and version and so neither skips nor repeats
 * the line, while a call that moves the end to another time, or sets the same time again after a
 * cancel, is a new line (naming the end it replaced).
 *
 * `sources` (ACA-2501): end the running stretch only when its source is one of these, checked
 * under the row lock. Ops ends only what Ops granted (`operator`, `contract`): a purchase that
 * started in between is refused (`tenancy_add_on_source_mismatch`) and nothing is written.
 */
export const endAddOn = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/end" },
  async (req: {
    tenantId: string;
    addOn: string;
    at?: string;
    sources?: string[];
  }): Promise<{ ended: boolean }> =>
    guard(async () => {
      const { addOn } = checked(req);
      const only = sourcesOf(req.sources);
      const now = Date.now();
      const at = req.at === undefined ? new Date(now) : new Date(req.at);
      if ((req.at !== undefined && typeof req.at !== "string") || Number.isNaN(at.getTime()))
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is not a date");
      if (at.getTime() > now + MAX_END_AHEAD_MS)
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is more than a year ahead");
      const tenant = fromPublicId("tenant", req.tenantId);
      const { ended, since, endsAt, before, version } = await withTenant(
        await getOrm(),
        { tenantID: req.tenantId },
        async (em) => {
          // The stretch that runs now (or whose end is still ahead): the only one that can end.
          const live = await em.execute<
            { active_since: Date; ended_at: Date | null; version: string; source: string }[]
          >(
            `SELECT active_since, ended_at, xmin::text AS version, source FROM tenant_add_ons
              WHERE tenant_id = ?::uuid AND add_on = ? AND (ended_at IS NULL OR ended_at > now())
              FOR UPDATE`,
            [tenant, addOn],
          );
          const running = live[0];
          if (running && only && !only.some((s) => s === running.source))
            throw coded.failedPrecondition(
              "tenancy_add_on_source_mismatch",
              "the running add-on was not started by one of the given sources",
            );
          if (!live.length) {
            // Ended in the last week: a retry of a call whose audit may not have gone out. The line
            // carries the end the row holds, so whatever time the retry passes finds the same line.
            const last = await em.execute<
              { active_since: Date; ended_at: Date; version: string }[]
            >(
              `SELECT active_since, ended_at, xmin::text AS version FROM tenant_add_ons
                WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at <= now()
                  AND ended_at > now() - interval '7 days'
                ORDER BY active_since DESC LIMIT 1`,
              [tenant, addOn],
            );
            return {
              ended: false,
              since: last[0] ? new Date(last[0].active_since) : null,
              endsAt: last[0] ? new Date(last[0].ended_at) : null,
              before: null as Date | null,
              version: last[0]?.version ?? "",
            };
          }
          if (at.getTime() < new Date(live[0]!.active_since).getTime())
            throw coded.invalidArgument(
              "tenancy_unknown_add_on",
              "at is before the add-on started",
            );
          const stretch = new Date(live[0]!.active_since);
          // The same end date again (a retry of a scheduled end) writes nothing: the row keeps its
          // version, so the retry's audit line carries the first line's key. Its `before` is null, as
          // on the retry of a past end: the call it repeats is the one that set this date.
          if (live[0]!.ended_at && new Date(live[0]!.ended_at).getTime() === at.getTime())
            return {
              ended: true,
              since: stretch,
              endsAt: new Date(live[0]!.ended_at),
              before: null as Date | null,
              version: live[0]!.version,
            };
          const stored = await em.execute<{ ended_at: Date; version: string }[]>(
            `UPDATE tenant_add_ons SET ended_at = ?::timestamptz
              WHERE tenant_id = ?::uuid AND add_on = ? AND (ended_at IS NULL OR ended_at > now())
              RETURNING ended_at, xmin::text AS version`,
            [at, tenant, addOn],
          );
          return {
            ended: true,
            since: stretch,
            endsAt: stored[0] ? new Date(stored[0].ended_at) : at,
            before: live[0]!.ended_at ? new Date(live[0]!.ended_at) : null,
            version: stored[0]?.version ?? live[0]!.version,
          };
        },
      );
      if (since && endsAt)
        await recordSystemAudit(req.tenantId, "Apps", {
          action: "add_on.ended",
          scopePath: "root",
          target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
          changes: [
            {
              field: "endsAt",
              before: before ? before.toISOString() : null,
              after: endsAt.toISOString(),
              class: "public",
            },
          ],
          // Per stretch, stored end and row version: the same end sent again is one line, another end
          // is its own, and so is the same date set again after a cancel (the cancel was a write).
          dedupeKey: `add_on.ended:${req.tenantId}:${addOn}:${since.toISOString()}:${endsAt.toISOString()}:${version}`,
        });
      return { ended };
    }),
);
