import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { commerce, iam, people } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { readStoredTheme } from "../../theme/services/theme-store.service";
import { planOf } from "./plans.action";
import { releaseHeldInvitesOnLive } from "../services/release-held-invites.service";
import { loadRequirementsInputAdopted } from "./requirements-adopt";
import { requirementRowsOf } from "../../requirements/functions/requirements-view.function";
import {
  computeSteps,
  goLiveBlocker,
  type PayFacts,
  type ReadinessFacts,
  type ReadinessStep,
} from "../functions/readiness-rules.function";

/*
 * Go-live readiness (feedback #37 / #49 / #53). One endpoint computes every setup step with a
 * state, a reason and a deep link; the console renders it (the overview checklist, the setup
 * banner, /setup/go-live and Academorix Pay). Until the owner presses Go live an academy is in
 * setup mode: nothing reaches families (notifications to non-staff are held — notifications/core.ts)
 * and card payments only ever reach Stripe once the connected account is active (commerce).
 *
 *   GET  /tenancy/readiness  `settings.tenant.edit`: steps + live state + why Go live is disabled
 *   POST /tenancy/go-live    `settings.tenant.edit`: flips setup mode off when every required step is done
 *
 * Tenant, scope and user come from AuthData. Sample data never ticks a step (its records are
 * subtracted from team / athlete counts).
 */

export interface ReadinessWire {
  /** False while in setup mode. Sandboxes and academies provisioned by us are always live. */
  live: boolean;
  liveAt: string | null;
  steps: ReadinessStep[];
  doneCount: number;
  total: number;
  /** Go live is allowed now. */
  canGoLive: boolean;
  /** Why not (names the first missing required step); null when it can. */
  blockedReason: string | null;
}

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? null;

const ok = <T>(r: PromiseSettledResult<T>): T | null => (r.status === "fulfilled" ? r.value : null);

async function gather(a: ReturnType<typeof tenantCaller>): Promise<{
  liveAt: Date | null;
  setup: boolean;
  facts: ReadinessFacts;
}> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const t = await withGlobal(orm, async (em) => {
    const row = await em.findOne(TenantRow, { id: a.tenantID as never });
    if (!row) throw coded.notFound("tenancy_academy_not_found", "academy not found");
    return row;
  });
  const local = await withTenant(orm, a, async (em) => {
    const one = async (sql: string) =>
      (await em.execute<{ n: number }[]>(sql, [tenantUuid]))[0]?.n ?? 0;
    const entity = await em.execute<
      { legal_name: string; vat: string | null; cr: string | null; address: string }[]
    >(
      `SELECT legal_name, vat_number AS vat, cr_number AS cr, address FROM business_entities
        WHERE status = 'active' ORDER BY created_at LIMIT 1`,
    );
    return {
      plan: await planOf(em),
      entity: entity[0] ?? null,
      teams: await one(
        `SELECT count(*)::int AS n FROM scopes WHERE tenant_id = ?::uuid AND type = 'team' AND status = 'active'`,
      ),
      sampleTeams: await one(
        `SELECT count(*)::int AS n FROM sample_records WHERE tenant_id = ?::uuid AND kind = 'team'`,
      ),
      sampleAthletes: await one(
        `SELECT count(*)::int AS n FROM sample_records WHERE tenant_id = ?::uuid AND kind = 'athlete'`,
      ),
      sampleAll: await one(
        `SELECT count(*)::int AS n FROM sample_records WHERE tenant_id = ?::uuid`,
      ),
      domain: await one(
        `SELECT count(*)::int AS n FROM custom_domains WHERE tenant_id = ?::uuid AND status = 'verified'`,
      ),
    };
  });
  // Other services answer as the caller (their own checks apply); one that is down leaves its step unknown.
  const [pay, coach, logins, families, athletes] = await Promise.allSettled([
    commerce.connectStatus(),
    iam.coachInviteCounts(),
    iam.staffLoginUsage(),
    people.familyInviteCounts(),
    people.athleteUsage(),
  ]);
  const p = ok(pay);
  const payFacts: PayFacts | null = p
    ? { state: p.state, payoutsEnabled: p.payoutsEnabled, dueCount: p.currentlyDue.length }
    : null;
  const e = local.entity;
  // ACA-2165: the requirements gate (the same rows the Requirements page lists). Gathered as the caller;
  // one that cannot be read leaves the three requirement steps blocked, never assumed done.
  const requirements = await loadRequirementsInputAdopted(a, payFacts)
    .then((input) => ({ rows: requirementRowsOf(input) }))
    .catch(() => null);
  return {
    liveAt: t.liveAt ?? null,
    setup: t.sandboxOf == null && t.liveAt == null,
    facts: {
      company: {
        hasEntity: !!e,
        complete: !!e && !!e.legal_name.trim() && !!e.address.trim() && !!(e.vat || e.cr),
      },
      profile: {
        logo: !!t.logoUrl || (await readStoredTheme(t.id, t.theme)) != null,
        sports: (t.sports ?? []).filter((s) => s.enabled).length,
      },
      plan: { status: local.plan?.status ?? null },
      teams: Math.max(0, local.teams - local.sampleTeams),
      coach: {
        pending: ok(coach)?.pending ?? 0,
        accepted: ok(coach)?.accepted ?? 0,
        staffLogins: ok(logins)?.staffLogins ?? null,
      },
      athletes: Math.max(0, (ok(athletes)?.athletes ?? 0) - local.sampleAthletes),
      families: ok(families),
      pay: payFacts,
      sampleRecords: local.sampleAll,
      domainVerified: local.domain > 0,
      // Only an explicit false (set when an academy is founded) switches the Stripe steps off.
      onlinePayments: t.flags?.onlinePayments !== false,
      requirements,
    },
  };
}

async function readiness(a: ReturnType<typeof tenantCaller>): Promise<ReadinessWire> {
  const g = await gather(a);
  const steps = computeSteps(g.facts);
  const blockedReason = g.setup ? goLiveBlocker(steps) : null;
  return {
    live: !g.setup,
    liveAt: g.liveAt?.toISOString() ?? null,
    steps,
    doneCount: steps.filter((s) => s.state === "done").length,
    total: steps.length,
    canGoLive: g.setup && blockedReason === null,
    blockedReason,
  };
}

/** `GET /tenancy/readiness` — every setup step with its state, reason and deep link. */
export const getReadiness = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/readiness" },
  async (): Promise<ReadinessWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      return readiness(a);
    }),
);

/** `POST /tenancy/go-live` — leave setup mode: families and athletes start receiving things. */
export const goLive = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/go-live" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<ReadinessWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "goLive", key: req.idempotencyKey },
        async () => {
          const before = await readiness(a);
          if (before.live) return before;
          if (!before.canGoLive)
            throw coded.failedPrecondition(
              "tenancy_failed_precondition",
              before.blockedReason ?? "Finish the required setup steps first.",
            );
          const now = new Date();
          await withGlobal(await getOrm(), async (em) => {
            const row = await em.findOne(TenantRow, { id: a.tenantID as never });
            if (row && !row.liveAt) row.liveAt = now;
            await em.flush();
          });
          await recordAudit(a, a.tenantID, {
            action: "academy.went_live",
            scopePath: rootOf(a) ?? "root",
            target: { type: "settings", id: a.tenantID, label: "Go live" },
            changes: [{ field: "live", before: false, after: true, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          // V6: family invites held while in setup mode go out now (a failure never fails Go live).
          await releaseHeldInvitesOnLive(a.tenantID);
          return readiness(a);
        },
      );
    }),
);
