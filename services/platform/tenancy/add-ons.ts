import { ADD_ONS, type AddOnId } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { recordSystemAudit } from "./audit-publish";
import { getOrm } from "./orm";

/*
 * The add-ons an academy has (the Apps marketplace's priced add-ons, `ADD_ONS` in the domain's
 * pricing-catalogue.ts; ADR 0047 §5 step 2, "an active purchase"): which are running and since
 * when. Storage: `tenant_add_ons` (migration 47), one row per stretch, RLS per academy.
 *
 *   GET  /tenancy/add-ons                       the caller's academy (staff who can see academy
 *                                               settings or edit the website): every catalogue
 *                                               add-on with `active` and `since`
 *   POST /internal/tenancy/add-ons              the same for one academy, for other services
 *                                               (marketing: the editor's "active since", the
 *                                               branded app's banner)
 *   POST /internal/tenancy/add-ons/start        start one (billing on a purchase, Ops on a grant,
 *                                               the dev seed); audited as the named system
 *   POST /internal/tenancy/add-ons/end          end the running stretch (now, or on a date up to a
 *                                               year ahead: it runs, and is paid for, until then);
 *                                               audited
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
): Promise<Map<AddOnId, { since: string; source: AddOnSource }>> {
  const rows = await em.execute<Row[]>(
    `SELECT add_on, source, active_since FROM tenant_add_ons
      WHERE tenant_id = ?::uuid AND (ended_at IS NULL OR ended_at > now()) AND active_since <= now()`,
    [fromPublicId("tenant", tenantId)],
  );
  const out = new Map<AddOnId, { since: string; source: AddOnSource }>();
  for (const r of rows)
    if (isAddOn(r.add_on))
      out.set(r.add_on, { since: new Date(r.active_since).toISOString(), source: r.source });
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
  { expose: true, auth: true, method: "GET", path: "/tenancy/add-ons" },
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

/**
 * `POST /internal/tenancy/add-ons/start` — start an add-on for one academy (a no-op while it
 * already runs: the running stretch keeps its date). `at` defaults to now.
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
        // A stretch with an end date still ahead is running: it keeps its start, and a start now
        // CANCELS that scheduled end (a renewal or a new grant while the end waits: the add-on goes on).
        // It is no longer a silent no-op that leaves the end in place (follow-ups 59 and 62).
        const scheduled = await em.execute<{ active_since: Date }[]>(
          `UPDATE tenant_add_ons SET ended_at = NULL
            WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at > now()
            RETURNING active_since`,
          [tenant, addOn],
        );
        if (scheduled.length > 0) return new Date(scheduled[0]!.active_since);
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
 * keeps it running until then. A date before the stretch's start is refused. The audit line has a
 * stable key from (academy, add-on, the stretch's start), so a retry after a failed publish
 * neither skips nor repeats it, whatever `at` the retry passes.
 */
export const endAddOn = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/end" },
  async (req: { tenantId: string; addOn: string; at?: string }): Promise<{ ended: boolean }> =>
    guard(async () => {
      const { addOn } = checked(req);
      const now = Date.now();
      const at = req.at === undefined ? new Date(now) : new Date(req.at);
      if ((req.at !== undefined && typeof req.at !== "string") || Number.isNaN(at.getTime()))
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is not a date");
      if (at.getTime() > now + MAX_END_AHEAD_MS)
        throw coded.invalidArgument("tenancy_unknown_add_on", "at is more than a year ahead");
      const tenant = fromPublicId("tenant", req.tenantId);
      const { ended, since } = await withTenant(
        await getOrm(),
        { tenantID: req.tenantId },
        async (em) => {
          // The stretch that runs now (or whose end is still ahead): the only one that can end.
          const live = await em.execute<{ active_since: Date }[]>(
            `SELECT active_since FROM tenant_add_ons
              WHERE tenant_id = ?::uuid AND add_on = ? AND (ended_at IS NULL OR ended_at > now())
              FOR UPDATE`,
            [tenant, addOn],
          );
          if (!live.length) {
            // Ended in the last week: a retry of a call whose audit may not have gone out. The line's
            // key is the stretch's start, so whatever time the retry passes finds the same line.
            const last = await em.execute<{ active_since: Date }[]>(
              `SELECT active_since FROM tenant_add_ons
                WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at <= now()
                  AND ended_at > now() - interval '7 days'
                ORDER BY active_since DESC LIMIT 1`,
              [tenant, addOn],
            );
            return { ended: false, since: last[0] ? new Date(last[0].active_since) : null };
          }
          if (at.getTime() < new Date(live[0]!.active_since).getTime())
            throw coded.invalidArgument(
              "tenancy_unknown_add_on",
              "at is before the add-on started",
            );
          await em.execute(
            `UPDATE tenant_add_ons SET ended_at = ?::timestamptz
              WHERE tenant_id = ?::uuid AND add_on = ? AND (ended_at IS NULL OR ended_at > now())`,
            [at, tenant, addOn],
          );
          return { ended: true, since: new Date(live[0]!.active_since) };
        },
      );
      if (since)
        await recordSystemAudit(req.tenantId, "Apps", {
          action: "add_on.ended",
          scopePath: "root",
          target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
          changes: [{ field: "endsAt", before: null, after: at.toISOString(), class: "public" }],
          // Stable per stretch: a retry with another (or no) time neither skips nor repeats the line.
          dedupeKey: `add_on.ended:${req.tenantId}:${addOn}:${since.toISOString()}`,
        });
      return { ended };
    }),
);
