/**
 * @file case-routing.action.ts
 * @description Route a safeguarding case to the leads of its node (ACA-3088, CTO rework ruling 2 Dec)
 * and alert Ops when its branch has no lead of its own. SPECIAL CATEGORY. Reads each rota member's
 * grants from iam's own resolve and the academy root from tenancy, then decides with the pure
 * `caseRouting` (the shared lead rule). Used when a concern is raised (coach.action.ts) and when a
 * case is updated (console.action.ts), always after the case committed.
 *
 *   - a concern inside a branch goes to that branch's leads and the root's leads;
 *   - a branch with no lead: the root's leads, plus the Ops alert `safeguarding_case.routed_to_root`
 *     (→ #acx-alerts-prod) with the case id and the count of root leads only;
 *   - if iam or tenancy can't answer, the whole rota is told (a notice carries only a case id and a
 *     severity, never a child), so a concern never reaches nobody because of an outage; logged.
 *
 * Purpose: one routing step for raising and updating a case.
 * Boundary: ids and counts only in logs, alerts and audit; never a name, a case's content or a child.
 * Runtime: Encore (safety service).
 * Governing contract: Linear ACA-3088.
 */
import { error } from "encore.dev/log";
import { iam } from "~encore/clients";

import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import { academyRootPath } from "../../dsl_rota/actions/dsl-rota-check";
import { caseRouting, type CaseRouting } from "../functions/case-routing.function";

/** The audit action (routed to Ops) for a case whose branch has no lead of its own. */
export const BRANCH_WITHOUT_LEAD = "safeguarding_case.routed_to_root";

const SYSTEM = "Safeguarding case routing";

/**
 * Who leads the case at `casePath`, from the rota members' grants now.
 *
 * @param tenantId - the academy.
 * @param rotaUserIds - the rota (`dsl_rota`): every lead of some node of the academy.
 * @param casePath - the case's node (its child's), or null/empty for a case naming no child (root).
 * @param caseId - the case's public id.
 * @returns the routing; on an iam or tenancy failure, the whole rota (never nobody).
 */
export async function routeCase(
  tenantId: string,
  rotaUserIds: readonly string[],
  casePath: string | null,
  caseId: string,
): Promise<CaseRouting> {
  const rota = [...new Set(rotaUserIds)].sort();
  try {
    const root = await academyRootPath(tenantId);
    const grants = new Map(
      await Promise.all(
        rota.map(
          async (userId) =>
            [userId, (await iam.resolve({ userID: userId, tenantID: tenantId })).grants] as const,
        ),
      ),
    );
    return caseRouting(
      grants,
      { scopePath: casePath || root, object: { type: "case", id: caseId, ownerIds: [] } },
      root,
      new Date(),
    );
  } catch (e) {
    error("safety: case routing could not read the leads; the whole rota was told", {
      tenant: tenantId,
      case: caseId,
      rota: rota.length,
      error: e instanceof Error ? e.message : String(e),
    });
    return {
      recipients: rota,
      rootLeads: [],
      branchLeads: [],
      branchWithoutLead: false,
      noLead: rota.length === 0,
    };
  }
}

/** A case and where it was routed (kept by a raise for the alert after its commit). */
export interface RoutedCase {
  /** The case's public id. */
  caseId: string;
  /** Where it went. */
  routing: CaseRouting;
}

/**
 * Alert Ops that a case's branch has no lead of its own (its concern went to the root's leads).
 * The case id and a count only; once per case (dedupe key). Never throws: the case is saved.
 *
 * @param routed - the routed case; null (a replayed request) alerts nothing.
 */
export async function alertBranchWithoutLead(
  tenantId: string,
  routed: RoutedCase | null,
): Promise<void> {
  if (!routed?.routing.branchWithoutLead) return;
  const { caseId, routing: r } = routed;
  try {
    await recordSystemAudit(tenantId, SYSTEM, {
      action: BRANCH_WITHOUT_LEAD,
      scopePath: "",
      target: { type: "safeguarding_case", id: caseId, label: null },
      changes: [{ field: "rootLeads", after: r.rootLeads.length, class: "internal" }],
      reason: "A concern was raised in a branch with no safeguarding lead of its own",
      dedupeKey: `safety.branch-without-lead:${tenantId}:${caseId}`,
    });
  } catch (e) {
    error("safety: the branch-without-lead alert was not recorded", {
      tenant: tenantId,
      case: caseId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
