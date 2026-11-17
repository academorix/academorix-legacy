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
 *   POST /internal/tenancy/add-ons/end          end the running stretch; audited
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
      WHERE tenant_id = ?::uuid AND ended_at IS NULL AND active_since <= now()`,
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
      WHERE tenant_id = ?::uuid AND ended_at IS NOT NULL GROUP BY add_on`,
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
      const started = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.execute<{ add_on: string }[]>(
          `INSERT INTO tenant_add_ons (tenant_id, add_on, source, active_since, created_by)
           VALUES (?::uuid, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, add_on) WHERE ended_at IS NULL DO NOTHING
           RETURNING add_on`,
          [fromPublicId("tenant", req.tenantId), addOn, source, at, req.by ?? null],
        );
        return rows.length > 0;
      });
      if (started)
        await recordSystemAudit(req.tenantId, "Apps", {
          action: "add_on.started",
          scopePath: "root",
          target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
          changes: [{ field: "source", before: null, after: source, class: "public" }],
        });
      const now = (await academyAddOnList(req.tenantId)).find((x) => x.id === addOn)!;
      return { addOn: now };
    }),
);

/** `POST /internal/tenancy/add-ons/end` — end the running stretch of an add-on (no-op if none). */
export const endAddOn = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/end" },
  async (req: { tenantId: string; addOn: string; at?: string }): Promise<{ ended: boolean }> =>
    guard(async () => {
      const { addOn } = checked(req);
      const at = req.at ? new Date(req.at) : new Date();
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<{ add_on: string }[]>(
          `UPDATE tenant_add_ons SET ended_at = GREATEST(?::timestamptz, active_since)
            WHERE tenant_id = ?::uuid AND add_on = ? AND ended_at IS NULL
            RETURNING add_on`,
          [at, fromPublicId("tenant", req.tenantId), addOn],
        ),
      );
      if (rows.length)
        await recordSystemAudit(req.tenantId, "Apps", {
          action: "add_on.ended",
          scopePath: "root",
          target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
        });
      return { ended: rows.length > 0 };
    }),
);
