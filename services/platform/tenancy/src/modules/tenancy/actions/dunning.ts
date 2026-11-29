import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";
import { iam, settings } from "~encore/clients";

import type { AuditInput } from "../../../../../../lib/audit";
import { coded, guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { systemAuditMessage } from "../../../../../../lib/system-audit";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { dunningStage, dunningThresholds, DUNNING_DEFAULTS } from "../functions/dunning-rules";
import { TenantRow } from "../../../database/entities/entities";
import { dunningStageReached } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { subscriptionRow } from "../functions/subscription-row";

/*
 * Automatic suspension stages (row 2.71, owner decision D-10, builds on 2.41). The Stripe billing
 * webhook keeps `unpaid_since` (first failed renewal still unpaid) and clears everything on a paid
 * invoice; this hourly sweep turns the unpaid days into a stage (dunning-rules.ts):
 *
 *   read_only  staff view / export only; families unaffected (identity's authHandler applies it
 *              to staff grants only)
 *   suspended  every call into the academy refused (lib/read-only.ts), data kept
 *
 * The thresholds are the platform settings `billing.dunning.readOnlyDays` / `suspendDays`
 * (14 / 30), which an operator may override per academy. Each stage change is audited and
 * published as `tenancy.dunning-stage` for the academy's `settings.billing.manage` holders. An
 * operator hold (`opsDunningHold`, the ops console through the Support Service) lifts the stage
 * until a date. The billing portal and choose-plan stay open throughout (READ_ONLY_EXEMPT).
 */

async function thresholdsOf(tenantId: string) {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "billing." });
    return dunningThresholds(new Map(entries.map((e) => [e.key, e.value])));
  } catch {
    return DUNNING_DEFAULTS; // the Settings Service is down: the decided defaults
  }
}

async function rootPath(em: EntityManager): Promise<string> {
  const rows = await em.execute<{ path: string }[]>(
    `SELECT path::text AS path FROM scopes WHERE nlevel(path) = 1 LIMIT 1`,
  );
  return rows[0]?.path ?? "root";
}

async function writeStage(em: EntityManager, stage: string | null): Promise<void> {
  await em.execute(
    `UPDATE tenant_subscriptions SET dunning_stage = ?, updated_at = now()
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [stage],
  );
}

function stageAudit(
  root: string,
  tenantId: string,
  before: string | null,
  after: string | null,
  reason: string,
  dedupeKey: string,
): AuditInput {
  return {
    action: "plan.changed",
    scopePath: root,
    target: { type: "settings", id: `${tenantId}:dunning`, label: "Unpaid subscription" },
    changes: [
      { field: "dunning_stage", before: before ?? "none", after: after ?? "none", class: "public" },
    ],
    reason,
    dedupeKey,
  };
}

/** The hourly sweep: apply the stage each unpaid academy has reached; notify on every change. */
export const dunningSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/dunning-sweep" },
  async (): Promise<{ readOnly: number; suspended: number; lifted: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const now = new Date();
      const tenantIds = await withGlobal(orm, async (em) =>
        (await em.find(TenantRow, { isDemo: false }, { fields: ["id"] })).map(
          (t) => t.id as string,
        ),
      );
      const out = { readOnly: 0, suspended: 0, lifted: 0 };
      for (const tenantId of tenantIds) {
        // Cheap first look: most academies are paid up and have no stage.
        const sub = await withTenant(orm, { tenantID: tenantId }, subscriptionRow);
        if (!sub || (!sub.unpaid_since && !sub.dunning_stage)) continue;
        const t = await thresholdsOf(tenantId);
        // Raw SQL hands timestamptz back as text here; the rules want Dates.
        const since = sub.unpaid_since ? new Date(sub.unpaid_since) : null;
        const hold = sub.dunning_hold_until ? new Date(sub.dunning_hold_until) : null;
        const next = dunningStage(since, now, t, hold);
        if (next === sub.dunning_stage) continue;
        const root = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          await writeStage(em, next);
          return rootPath(em);
        });
        const unpaidSince = (since ?? now).toISOString();
        await auditRecorded.publish(
          systemAuditMessage(
            tenantId,
            "Billing",
            stageAudit(
              root,
              tenantId,
              sub.dunning_stage,
              next,
              next ? `Subscription unpaid since ${unpaidSince.slice(0, 10)}` : "Operator hold",
              `dunning:${tenantId}:${next ?? "none"}:${unpaidSince}`,
            ),
          ),
        );
        if (!next) {
          out.lifted += 1;
          continue;
        }
        out[next === "read_only" ? "readOnly" : "suspended"] += 1;
        const { holders } = await iam.permissionHolders(
          { permission: "settings.billing.manage" },
          { authData: authAs({ tenantID: tenantId, name: "Billing reminders" }) },
        );
        await dunningStageReached.publish({
          version: 1,
          tenantId,
          stage: next,
          unpaidSince,
          suspendsAfterDays: next === "read_only" ? t.suspendDays : null,
          recipientUserIds: holders.map((h) => h.userId),
          occurredAt: now.toISOString(),
        });
      }
      return out;
    }),
);

/**
 * Operator override (ops console → Support Service, which checks the Operator Flag and audits
 * the operator's reason). `until` in the future lifts any automatic stage now and keeps the
 * academy open until then; `null` ends the hold, and the next sweep re-applies the stage.
 */
export const opsDunningHold = api(
  { expose: false, method: "PUT", path: "/internal/ops/tenancy/:id/dunning-hold" },
  async (req: {
    id: string;
    until: string | null;
    reason: string;
  }): Promise<{ holdUntil: string | null; stage: string | null }> =>
    guard(async () => {
      if (!req.reason?.trim())
        throw coded.invalidArgument("tenancy_reason_is_required", "a reason is required");
      const until = req.until ? new Date(req.until) : null;
      if (until && (Number.isNaN(until.getTime()) || until.getTime() <= Date.now()))
        throw coded.invalidArgument(
          "tenancy_until_must_be_future_time",
          "until must be a future time",
        );
      const orm = await getOrm();
      const exists = await withGlobal(orm, (em) => em.count(TenantRow, { id: req.id as never }));
      if (!exists) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      return withTenant(orm, { tenantID: req.id }, async (em) => {
        const sub = await subscriptionRow(em);
        if (!sub)
          throw coded.failedPrecondition(
            "tenancy_this_academy_has_no_subscription",
            "this academy has no subscription",
          );
        await em.execute(
          `UPDATE tenant_subscriptions
              SET dunning_hold_until = ?, dunning_stage = CASE WHEN ? THEN NULL ELSE dunning_stage END,
                  updated_at = now()
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
          [until?.toISOString() ?? null, !!until],
        );
        return { holdUntil: until?.toISOString() ?? null, stage: until ? null : sub.dunning_stage };
      });
    }),
);
