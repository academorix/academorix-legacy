import { rollupStale } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { reports } from "~encore/clients";

import { athleteRegistered, enrollmentChanged } from "../../academy/people/events";
import { safetyAlert, type SafetyAlertV1 } from "../../care/safety/events";
import { invoiceChanged } from "../../money/commerce/events";
import { authAs } from "../../lib/synthetic-auth";
import { guard } from "../../lib/errors";
import { AcademyRollupRow, type AcademyRollupRecord, type Tenant } from "./entities";
import { getOrm } from "./orm";

/*
 * The organization home's read model (BL 2.12): `academy_rollups`, one row per academy,
 * tenant-owned (RLS ENABLE + FORCE) — every read and write here runs under THAT academy's
 * tenant context; there is no cross-tenant policy.
 *
 *   fed by     the owners' events — commerce `invoice-changed`, people `athlete-registered` /
 *              `enrollment-changed`, safety `safety-alert` (`concern_raised`) — which mark the
 *              row dirty (and, for a concern, record its id + time in `rollup_concerns`);
 *   computed   from reports' event-fed read models (`reports.academyRollupFigures`, counts and
 *              integer minor units for the academy) plus the 30-day concern count — never by
 *              reading another service's database or the restricted safeguarding table;
 *   refreshed  by the cron (`refreshStaleRollups`, every 10 min: dirty rows, rows older than an
 *              hour) and inline the first time an academy is shown.
 *
 * A dirty mark and the refresh are separate on purpose: reports applies the same event in its
 * own subscription, so the figures are read a few minutes later rather than racing it.
 */

const CONCERN_WINDOW_MS = 30 * 86_400_000;

type Orm = Awaited<ReturnType<typeof getOrm>>;

/** Mark an academy's roll-up dirty (creating the row on first sight). Idempotent. */
export async function markRollupDirty(tenantId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO academy_rollups (tenant_id, currency, dirty, updated_at)
       SELECT t.id, t.reporting_currency, true, now() FROM tenants t
        WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND t.status NOT IN ('erasing', 'erased')
       ON CONFLICT (tenant_id) DO UPDATE SET dirty = true, updated_at = now()`,
    ),
  );
}

/** Record a raised safeguarding concern (ids + time only) and mark the roll-up dirty. */
export async function recordConcern(m: SafetyAlertV1): Promise<void> {
  if (m.version !== 1 || m.kind !== "concern_raised") return;
  await withTenant(await getOrm(), { tenantID: m.tenantId }, (em) =>
    em.execute(
      `INSERT INTO rollup_concerns (tenant_id, alert_key, occurred_at)
       SELECT t.id, ?::text, ?::timestamptz FROM tenants t
        WHERE t.id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND t.status NOT IN ('erasing', 'erased')
       ON CONFLICT (tenant_id, alert_key) DO NOTHING`,
      [m.dedupeKey, new Date(m.occurredAt)],
    ),
  );
  await markRollupDirty(m.tenantId);
}

/** Recompute one academy's figures and store them. */
export async function refreshRollup(
  t: Pick<Tenant, "id" | "reportingCurrency">,
  orm?: Orm,
): Promise<AcademyRollupRecord> {
  const db = orm ?? (await getOrm());
  const tenantId = t.id as string;
  // Server-built AuthData bound to this academy: reports answers for it alone.
  const figures = await reports.academyRollupFigures(
    { currency: t.reportingCurrency },
    { authData: authAs({ tenantID: tenantId, name: "Organization roll-up" }) },
  );
  const now = new Date();
  return withTenant(db, { tenantID: tenantId }, async (em) => {
    const [concerns] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM rollup_concerns WHERE tenant_id = ?::uuid AND occurred_at >= ?`,
      [fromPublicId("tenant", tenantId), new Date(now.getTime() - CONCERN_WINDOW_MS)],
    );
    const values = {
      currency: t.reportingCurrency,
      activeAthletes: figures.activeAthletes,
      overdueInvoices: figures.overdueInvoices,
      overdueMinor: figures.overdueMinor,
      collected30dMinor: figures.collected30dMinor,
      safeguardingConcerns30d: concerns?.n ?? 0,
      dirty: false,
      refreshedAt: now,
      updatedAt: now,
    };
    let row = await em.findOne(AcademyRollupRow, { tenantId: tenantId as never });
    if (row) em.assign(row, values);
    else row = em.create(AcademyRollupRow, { tenantId: tenantId as never, ...values });
    await em.flush();
    return row;
  });
}

/**
 * One academy's stored figures for the home. Never computed before → computed now (once).
 * A failed refresh falls back to the stored (or zero) figures with `refreshedAt` telling how old.
 */
export async function readRollup(
  t: Pick<Tenant, "id" | "reportingCurrency">,
): Promise<AcademyRollupRecord> {
  const orm = await getOrm();
  const row = await withTenant(orm, { tenantID: t.id as string }, (em) =>
    em.findOne(AcademyRollupRow, { tenantId: t.id as never }),
  );
  if (row?.refreshedAt) return row;
  try {
    return await refreshRollup(t, orm);
  } catch (e) {
    error("organization roll-up refresh failed", {
      tenant: t.id,
      error: e instanceof Error ? e.message : "unknown",
    });
    return (
      row ?? {
        tenantId: t.id,
        currency: t.reportingCurrency,
        activeAthletes: 0,
        overdueInvoices: 0,
        overdueMinor: 0,
        collected30dMinor: 0,
        safeguardingConcerns30d: 0,
        dirty: true,
        refreshedAt: null,
        updatedAt: new Date(),
      }
    );
  }
}

/** Per run, so one slow pass never overlaps the next. */
const REFRESH_BATCH = 200;

/**
 * Refresh the roll-ups that are dirty, never computed or older than an hour — every academy
 * of an organization that has members (the only ones anyone can open a home for).
 */
export const refreshStaleRollups = api(
  { expose: false, method: "POST", path: "/internal/tenancy/rollups/refresh" },
  async (): Promise<{ refreshed: number; failed: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const tenants = await withGlobal(orm, (em) =>
        em.execute<{ id: string; reporting_currency: string }[]>(
          `SELECT t.id::text AS id, t.reporting_currency FROM tenants t
            WHERE EXISTS (SELECT 1 FROM account_members m WHERE m.account_id = t.account_id)
              AND t.status NOT IN ('erasing', 'erased')
            ORDER BY t.created_at`,
        ),
      );
      const now = new Date();
      let refreshed = 0;
      let failed = 0;
      for (const raw of tenants) {
        if (refreshed + failed >= REFRESH_BATCH) break;
        const id = toPublicId("tenant", raw.id);
        const row = await withTenant(orm, { tenantID: id }, (em) =>
          em.findOne(AcademyRollupRow, { tenantId: id as never }),
        );
        if (row && !rollupStale({ dirty: row.dirty, refreshedAt: row.refreshedAt ?? null }, now))
          continue;
        try {
          await refreshRollup({ id, reportingCurrency: raw.reporting_currency }, orm);
          refreshed++;
        } catch (e) {
          failed++;
          error("organization roll-up refresh failed", {
            tenant: id,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
      return { refreshed, failed };
    }),
);

// --- the events that mark a roll-up dirty --------------------------------------------------------

export const _rollupInvoices = new Subscription(invoiceChanged, "tenancy-rollup-invoices", {
  handler: async (m) => markRollupDirty(m.tenantId),
});

export const _rollupAthletes = new Subscription(athleteRegistered, "tenancy-rollup-athletes", {
  handler: async (m) => markRollupDirty(m.tenantId),
});

export const _rollupEnrollments = new Subscription(
  enrollmentChanged,
  "tenancy-rollup-enrollments",
  { handler: async (m) => markRollupDirty(m.tenantId) },
);

export const _rollupConcerns = new Subscription(safetyAlert, "tenancy-rollup-concerns", {
  handler: recordConcern,
});
