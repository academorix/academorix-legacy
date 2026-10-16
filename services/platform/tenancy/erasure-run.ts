import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { settings } from "~encore/clients";

import { guard } from "../../lib/errors";
import {
  keptForFinancial,
  tenantErasureHandler,
  type ErasurePlan,
  type ErasureClearance,
  type ErasureStepReport,
} from "../../lib/tenant-erasure";
import { auditRecorded } from "../audit/events";
import { systemAuditMessage } from "../../lib/system-audit";
import { TenantRow } from "./entities";
import { academyRootPath } from "./erasure";
import {
  tenantErasureRequested,
  type ErasureRetentionV1,
  type TenantErasureRequestedV1,
} from "./events";
import { getOrm } from "./orm";
import { RETENTION_DEFAULTS } from "./settings";

/*
 * Tenant erasure after the closing grace period (docs/policies/tenant-erasure.md, ADR 0011).
 *
 * The hourly `tenancy-erasure-sweep`:
 *   1. starts erasure for every academy whose `erase_after` passed: snapshots its retention
 *      settings (Settings → Data & privacy, never below the platform floors), sets `erasing`
 *      (nobody enters it any more: planState → `closed`) and publishes `due`;
 *   2. re-sends `due` once a day while a service has not reported;
 *   3. publishes `purge` to a service whose kept rows reached the date it reported;
 *   4. marks the academy `erased` once every service reported (and none is blocked): the
 *      tombstone keeps its id, account, country and closure facts; name, slug, logo and theme go.
 *
 * Every service reports through `recordErasureStep` (ids, counts, table names, dates only) and
 * re-checks `erasureClearance` before deleting anything.
 */

/** Every service with a database: each subscribes in its own `tenant-erasure.ts`. */
export const ERASURE_SERVICES = [
  "activity",
  "ai",
  "assistant",
  "attendance",
  "audit",
  "calendar-sync",
  "commerce",
  "competition",
  "config",
  "development",
  "documents",
  "facilities",
  "files",
  "finance",
  "frontdesk",
  "iam",
  "identity",
  "marketing",
  "medical",
  "messaging",
  "notifications",
  "onboarding",
  "people",
  "person-registry",
  "reports",
  "safety",
  "scheduling",
  "settings",
  "structure",
  "studio",
  "support",
  "tenancy",
  "wearables",
] as const;

const DAY_MS = 86_400_000;
const RESEND_MS = DAY_MS;

const RETENTION_KEYS = {
  financialYears: "privacy.retention.financialYears",
  safeguardingAge: "privacy.retention.safeguardingAge",
  safeguardingYearsAfterClose: "privacy.retention.safeguardingYearsAfterClose",
  auditYears: "privacy.retention.auditYears",
} as const;

/** An academy's values, never below the platform floors (the owner-approved defaults). */
export function retentionFrom(values: Record<string, unknown>): ErasureRetentionV1 {
  const pick = (k: keyof typeof RETENTION_KEYS) => {
    const v = values[RETENTION_KEYS[k]];
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : RETENTION_DEFAULTS[k];
    return Math.max(n, RETENTION_DEFAULTS[k]);
  };
  return {
    financialYears: pick("financialYears"),
    safeguardingAge: pick("safeguardingAge"),
    safeguardingYearsAfterClose: pick("safeguardingYearsAfterClose"),
    auditYears: pick("auditYears"),
  };
}

async function readRetention(tenantId: string): Promise<ErasureRetentionV1> {
  const r = await settings.tenantValues({
    tenantIds: [tenantId],
    keys: Object.values(RETENTION_KEYS),
  });
  return retentionFrom(r.tenants[0]?.values ?? {});
}

function message(
  tenantId: string,
  kind: TenantErasureRequestedV1["kind"],
  t: { closingAt?: Date | null; eraseAfter?: Date | null },
  retention: ErasureRetentionV1,
  extra: { service?: string; attempt: string },
): TenantErasureRequestedV1 {
  return {
    version: 1,
    dedupeKey: `erasure:${tenantId}:${t.closingAt?.toISOString() ?? "-"}:${kind}:${extra.service ?? "*"}:${extra.attempt}`,
    tenantId,
    kind,
    source: "system",
    eraseAfter: t.eraseAfter?.toISOString() ?? null,
    retention,
    service: extra.service ?? null,
    occurredAt: new Date().toISOString(),
  };
}

interface StepRow {
  tenant_id: string;
  service: string;
  status: string;
  kept_until: Date | null;
}

/** Start erasure for one academy whose grace period ended. Returns whether it started now. */
async function startErasure(tenantId: string, now: Date): Promise<boolean> {
  const retention = await readRetention(tenantId);
  const t = await withGlobal(await getOrm(), async (em) => {
    const row = await em.findOne(TenantRow, { id: tenantId as never });
    if (!row || row.status !== "closing" || !row.eraseAfter || row.eraseAfter > now) return null;
    row.status = "erasing";
    row.erasingAt = now;
    row.erasureRetention = retention as unknown as Record<string, unknown>;
    row.erasurePublishedAt = now;
    await em.flush();
    return row;
  });
  if (!t) return false;
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Academy erasure", {
      action: "tenant.erasure_started",
      scopePath: await academyRootPath(tenantId).catch(() => "root"),
      target: { type: "settings", id: `${tenantId}:closure`, label: "Academy closure" },
      changes: [{ field: "status", before: "closing", after: "erasing", class: "public" }],
      reason: `Grace period ended (${t.closureSource ?? "owner"} closure)`,
      dedupeKey: `tenant.erasure_started:${tenantId}`,
    }),
  );
  await tenantErasureRequested.publish(
    message(tenantId, "due", t, retention, { attempt: now.toISOString() }),
  );
  info("tenant erasure started", { tenantId, services: ERASURE_SERVICES.length });
  return true;
}

async function stepsOf(tenantUuid: string): Promise<StepRow[]> {
  return withGlobal(await getOrm(), (em) =>
    em.execute<StepRow[]>(
      `SELECT tenant_id::text, service, status, kept_until FROM tenant_erasure_steps WHERE tenant_id = ?::uuid`,
      [tenantUuid],
    ),
  );
}

/** Anonymise the registry row once every service reported. */
async function finishIfComplete(tenantId: string, now: Date): Promise<boolean> {
  const uuid = fromPublicId("tenant", tenantId);
  const steps = await stepsOf(uuid);
  const reported = new Set(steps.filter((s) => s.status !== "blocked").map((s) => s.service));
  if (!ERASURE_SERVICES.every((s) => reported.has(s))) return false;
  return withGlobal(await getOrm(), async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t || t.status !== "erasing") return false;
    t.status = "erased";
    t.erasedAt = now;
    t.name = "Erased academy";
    t.slug = `erased-${uuid.slice(0, 8)}-${uuid.slice(-12)}`;
    t.logoUrl = null;
    t.theme = null;
    t.flags = {};
    t.sports = [];
    await em.flush();
    info("tenant erased", { tenantId });
    return true;
  });
}

export interface ErasureSweepResult {
  started: number;
  resent: number;
  purges: number;
  erased: number;
}

/** The sweep body (exported for tests; `now` is injectable). */
export async function runErasureSweep(now = new Date()): Promise<ErasureSweepResult> {
  const out: ErasureSweepResult = { started: 0, resent: 0, purges: 0, erased: 0 };
  const orm = await getOrm();
  const tenants = await withGlobal(orm, (em) =>
    em.find(TenantRow, { status: { $in: ["closing", "erasing"] } }),
  );
  for (const t of tenants) {
    const tenantId = t.id as string;
    try {
      if (t.status === "closing") {
        if (t.eraseAfter && t.eraseAfter <= now && (await startErasure(tenantId, now)))
          out.started++;
        continue;
      }
      if (await finishIfComplete(tenantId, now)) {
        out.erased++;
        continue;
      }
      // Some service has not reported: send `due` again once a day (handlers are idempotent).
      if (
        t.erasurePublishedAt &&
        now.getTime() - t.erasurePublishedAt.getTime() >= RESEND_MS &&
        t.erasureRetention
      ) {
        await withGlobal(orm, async (em) => {
          const row = await em.findOne(TenantRow, { id: tenantId as never });
          if (row) {
            row.erasurePublishedAt = now;
            await em.flush();
          }
        });
        await tenantErasureRequested.publish(
          message(tenantId, "due", t, t.erasureRetention as unknown as ErasureRetentionV1, {
            attempt: now.toISOString(),
          }),
        );
        out.resent++;
      }
    } catch (e) {
      warn("tenant erasure sweep: academy skipped this run", { tenantId, error: String(e) });
    }
  }

  // Kept rows whose date came: ask that one service to purge (again daily until it reports).
  const due = await withGlobal(orm, (em) =>
    em.execute<StepRow[]>(
      `SELECT tenant_id::text, service, status, kept_until FROM tenant_erasure_steps
        WHERE status = 'kept' AND kept_until <= ?
          AND (purge_requested_at IS NULL OR purge_requested_at <= ?)
        ORDER BY kept_until LIMIT 200`,
      [now, new Date(now.getTime() - RESEND_MS)],
    ),
  );
  for (const s of due) {
    const tenantId = toPublicId("tenant", s.tenant_id);
    const t = await withGlobal(orm, (em) => em.findOne(TenantRow, { id: tenantId as never }));
    if (!t?.erasureRetention) continue;
    await withGlobal(orm, (em) =>
      em.execute(
        `UPDATE tenant_erasure_steps SET purge_requested_at = ? WHERE tenant_id = ?::uuid AND service = ?`,
        [now, s.tenant_id, s.service],
      ),
    );
    await tenantErasureRequested.publish(
      message(tenantId, "purge", t, t.erasureRetention as unknown as ErasureRetentionV1, {
        service: s.service,
        attempt: now.toISOString(),
      }),
    );
    out.purges++;
  }
  return out;
}

export const erasureSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/sweep" },
  async (): Promise<ErasureSweepResult> => guard(() => runErasureSweep()),
);

export const _erasureSweep = new CronJob("tenancy-erasure-sweep", {
  title: "Start tenant erasure after the 30-day closing grace period; purge kept records when due",
  every: "1h",
  endpoint: erasureSweep,
});

/**
 * Internal: whether an academy is erasing (or erased) and the retention snapshot — every
 * service's handler asks before deleting anything, so only tenancy's state can start erasure.
 */
export const erasureClearance = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/clearance" },
  async (req: { tenantId: string }): Promise<ErasureClearance> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      const t = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: req.tenantId as never }),
      );
      const erasing = !!t && (t.status === "erasing" || t.status === "erased");
      return {
        erasing,
        erasingAt: erasing ? (t!.erasingAt?.toISOString() ?? null) : null,
        retention: erasing
          ? ((t!.erasureRetention as unknown as ErasureRetentionV1 | null) ?? null)
          : null,
      };
    }),
);

/** Internal: a service's report (counts, table names, the next date — never content). */
export const recordErasureStep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/step" },
  async (req: ErasureStepReport): Promise<void> =>
    guard(async () => {
      const uuid = fromPublicId("tenant", req.tenantId);
      if (!(ERASURE_SERVICES as readonly string[]).includes(req.service))
        throw APIError.invalidArgument(`unknown service ${req.service}`);
      const status = req.retainedTables.length ? "blocked" : req.keptUntil ? "kept" : "done";
      await withGlobal(await getOrm(), (em) =>
        em.execute(
          `INSERT INTO tenant_erasure_steps
             (tenant_id, service, status, deleted, anonymised, kept_tables, retained_tables,
              kept_until, purge_requested_at, reported_at)
           VALUES (?::uuid, ?, ?, ?, ?, ?::text[], ?::text[], ?, NULL, now())
           ON CONFLICT (tenant_id, service) DO UPDATE SET
             status = EXCLUDED.status,
             deleted = tenant_erasure_steps.deleted + EXCLUDED.deleted,
             anonymised = CASE WHEN ? = 'erase' THEN EXCLUDED.anonymised
                               ELSE tenant_erasure_steps.anonymised END,
             kept_tables = EXCLUDED.kept_tables,
             retained_tables = EXCLUDED.retained_tables,
             kept_until = EXCLUDED.kept_until,
             purge_requested_at = NULL,
             reported_at = now()`,
          [
            uuid,
            req.service,
            status,
            req.deleted,
            req.anonymised,
            `{${req.keptTables.join(",")}}`,
            `{${req.retainedTables.join(",")}}`,
            req.keptUntil ? new Date(req.keptUntil) : null,
            req.phase,
          ],
        ),
      );
      if (status === "blocked")
        warn("tenant erasure step blocked", {
          tenantId: req.tenantId,
          service: req.service,
          tables: req.retainedTables.join(","),
        });
    }),
);

export interface ErasureStepWire {
  service: string;
  status: string;
  deleted: number;
  anonymised: number;
  keptTables: string[];
  retainedTables: string[];
  keptUntil: string | null;
  reportedAt: string;
}

export interface ErasureAcademyWire {
  tenantId: string;
  name: string;
  status: string;
  source: string | null;
  closingAt: string | null;
  eraseAfter: string | null;
  erasingAt: string | null;
  erasedAt: string | null;
  steps: ErasureStepWire[];
  /** Services that have not reported yet. */
  waitingFor: string[];
}

/** Internal, for the Operator Console (support checks the roster): closing / erasing / erased academies. */
export const erasureOverview = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/overview" },
  async (): Promise<{ academies: ErasureAcademyWire[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const rows = await withGlobal(orm, (em) =>
        em.find(
          TenantRow,
          { status: { $in: ["closing", "erasing", "erased"] } },
          { orderBy: { closingAt: "desc" }, limit: 200 },
        ),
      );
      const academies: ErasureAcademyWire[] = [];
      for (const t of rows) {
        const uuid = fromPublicId("tenant", t.id as string);
        const steps = await withGlobal(orm, (em) =>
          em.execute<
            {
              service: string;
              status: string;
              deleted: number;
              anonymised: number;
              kept_tables: string[];
              retained_tables: string[];
              kept_until: Date | null;
              reported_at: Date;
            }[]
          >(
            `SELECT service, status, deleted, anonymised, kept_tables, retained_tables, kept_until, reported_at
               FROM tenant_erasure_steps WHERE tenant_id = ?::uuid ORDER BY service`,
            [uuid],
          ),
        );
        const reported = new Set(steps.map((s) => s.service));
        academies.push({
          tenantId: t.id as string,
          name: t.name,
          status: t.status,
          source: t.closureSource ?? null,
          closingAt: t.closingAt?.toISOString() ?? null,
          eraseAfter: t.eraseAfter?.toISOString() ?? null,
          erasingAt: t.erasingAt?.toISOString() ?? null,
          erasedAt: t.erasedAt?.toISOString() ?? null,
          steps: steps.map((s) => ({
            service: s.service,
            status: s.status,
            deleted: s.deleted,
            anonymised: s.anonymised,
            keptTables: s.kept_tables,
            retainedTables: s.retained_tables,
            keptUntil: s.kept_until ? new Date(s.kept_until).toISOString() : null,
            reportedAt: new Date(s.reported_at).toISOString(),
          })),
          waitingFor:
            t.status === "closing" ? [] : ERASURE_SERVICES.filter((s) => !reported.has(s)),
        });
      }
      return { academies };
    }),
);

// --- tenancy's own rows ------------------------------------------------------------------------

/**
 * tenancy erases its tenant-owned tables (scopes, structure, plans, subscriptions, domains)
 * like every service. `business_entities` (the legal entity that issued the academy's invoices:
 * company name, address, VAT / CR numbers) is kept with the financial records it identifies and
 * goes with them. The registry row itself is anonymised by the sweep once everyone reported.
 */
const tenancyPlan: ErasurePlan = {
  service: "tenancy",
  getOrm,
  keep: ["business_entities"],
  keptUntil: keptForFinancial(["business_entities"]),
};

export const _tenancyErasure = new Subscription(tenantErasureRequested, "tenancy-tenant-erasure", {
  handler: tenantErasureHandler(tenancyPlan, {
    clearance: (r) => erasureClearance(r),
    report: (r) => recordErasureStep(r),
  }),
});
