/**
 * @file lead-scope.action.ts
 * @description Reads the rota members' grants from iam (and the academy root from tenancy) for the
 * node-scoped lead reads of ACA-3101 (CTO ruling 2 Dec), then decides with the pure rules in
 * lead-scope.function.ts (the shared lead rule from @academorix/iam):
 *
 *   - `noticeLeads`: who of the rota hears of a late pickup, an incident or (s7) a blocked pickup at
 *     the gate: the leads covering the child's node and the root's leads. If iam or tenancy can't
 *     answer, the whole rota is told, as before ACA-3101 (never a wider audience; the notices carry
 *     a count or a kind only, never a child's name), so a waiting child, an incident or a stopped
 *     pickup never reaches nobody because of an outage; logged with counts only, and (ACA-3101 s6)
 *     Ops is alerted: `safeguarding_notice.sent_to_whole_rota` (the rota count only; target
 *     `safety-late-pickups` / `safety-incident-notice` / `safety-pickup-blocked-notice`; once per
 *     academy, notice type and hour; #acx-alerts-prod).
 *   - `leadNamesWithin` (`dslNames`, a case's readers), `rootLeadCount` and (go-live, CTO ruling
 *     2 Dec) `academyLeadCountsOf` (requirement facts: root leads and leads anywhere in the
 *     academy): fail closed: no names and counts of 0 when iam or tenancy can't answer; logged.
 *
 * Purpose: the I/O half of the node-scoped lead reads, shared by late pickups, incidents, blocked
 * pickups, the case log, the safety settings and the requirements page.
 * Boundary: ids and counts only in logs; never a name, a case's content or a child. Grants are read
 * from iam's own resolve (never from the request).
 * Runtime: Encore (safety service).
 * Governing contract: Linear ACA-3101; ACA-3088 (the shared lead rule).
 */
import { error } from "encore.dev/log";
import { iam } from "~encore/clients";

import { academyRootPath } from "../../dsl_rota/actions/dsl-rota-check";
import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import {
  WHOLE_ROTA_NOTICE_CHECK,
  academyLeadCounts,
  leadsOfNodes,
  leadsWithin,
  wholeRotaDedupeKey,
  type AcademyLeadCounts,
  type NoticePurpose,
  type RotaGrants,
} from "../functions/lead-scope.function";

/** The Ops alert (an audit action routed to #acx-alerts-prod): a notice went to the whole rota. */
export const SENT_TO_WHOLE_ROTA = "safeguarding_notice.sent_to_whole_rota";

/**
 * Alert Ops that a notice fell back to the whole lead rota (ACA-3101 s6): the rota count only; at
 * most once per academy, notice type and hour (dedupe key). Never throws: the notice still goes.
 */
async function alertWholeRota(
  tenantId: string,
  purpose: NoticePurpose,
  rota: number,
  now: Date,
): Promise<void> {
  try {
    await recordSystemAudit(tenantId, "Safeguarding notice routing", {
      action: SENT_TO_WHOLE_ROTA,
      scopePath: "",
      target: { type: "consistency_check", id: WHOLE_ROTA_NOTICE_CHECK[purpose], label: null },
      changes: [{ field: "rota", after: rota, class: "internal" }],
      reason: "The child's safeguarding leads could not be read, so the whole lead rota was told",
      dedupeKey: wholeRotaDedupeKey(tenantId, purpose, now),
    });
  } catch (e) {
    error("safety: the whole-rota Ops alert was not recorded", {
      tenant: tenantId,
      purpose,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * Each rota member's grants in force, from iam's own resolve. Throws when iam can't answer.
 *
 * @param tenantId - the academy.
 * @param userIds - the rota members asked about.
 */
export async function rotaGrants(
  tenantId: string,
  userIds: readonly string[],
): Promise<RotaGrants> {
  return new Map(
    await Promise.all(
      [...new Set(userIds)]
        .sort()
        .map(
          async (userId) =>
            [userId, (await iam.resolve({ userID: userId, tenantID: tenantId })).grants] as const,
        ),
    ),
  );
}

/**
 * Who of the rota leads the children's nodes: a function of the children's paths, built once per
 * academy (one iam resolve per rota member, one tenancy call). A child with no node counts as the
 * academy root (the root's leads); no child at all asks about the root. On an iam or tenancy
 * failure every answer is the whole rota (the audience before ACA-3101, never wider); logged.
 *
 * @param tenantId - the academy.
 * @param rota - the rota's user ids (`dsl_rota`).
 * @param purpose - what the notice is (a fixed word for the log: "late_pickup", "incident").
 * @returns a function from the children's node paths to the leads to tell (sorted user ids).
 */
export async function noticeLeads(
  tenantId: string,
  rota: readonly string[],
  purpose: NoticePurpose,
): Promise<(childPaths: readonly (string | null | undefined)[]) => string[]> {
  const everyone = [...new Set(rota)].sort();
  if (everyone.length === 0) return () => [];
  try {
    const root = await academyRootPath(tenantId);
    const grants = await rotaGrants(tenantId, everyone);
    const now = new Date();
    return (childPaths) =>
      leadsOfNodes(grants, childPaths.length ? childPaths.map((p) => p || root) : [root], now);
  } catch (e) {
    error("safety: notice leads could not be read; the whole rota is told", {
      tenant: tenantId,
      purpose,
      rota: everyone.length,
      error: e instanceof Error ? e.message : String(e),
    });
    await alertWholeRota(tenantId, purpose, everyone.length, new Date());
    return () => everyone;
  }
}

/**
 * The names of the rota members whose lead reach meets `reach` (the nodes a view is asked about),
 * in the rota's order. Fails closed: no names when iam can't answer; logged.
 *
 * @param tenantId - the academy.
 * @param rota - the rota (`dslRota`): user ids and names.
 * @param reach - the nodes asked about.
 */
export async function leadNamesWithin(
  tenantId: string,
  rota: readonly { userId: string; name: string }[],
  reach: readonly (string | null | undefined)[],
): Promise<string[]> {
  if (rota.length === 0 || !reach.some((p) => !!p)) return [];
  try {
    const leads = new Set(
      leadsWithin(
        await rotaGrants(
          tenantId,
          rota.map((r) => r.userId),
        ),
        reach,
        new Date(),
      ),
    );
    return rota.filter((r) => leads.has(r.userId)).map((r) => r.name);
  } catch (e) {
    error("safety: lead names could not be read; none are shown", {
      tenant: tenantId,
      rota: rota.length,
      error: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

/**
 * The rota members (user id and name) who lead `scopePath` (a case's node): the people a case's
 * readers list names as leads. Fails closed: nobody when iam can't answer; logged.
 *
 * @param tenantId - the academy.
 * @param rota - the rota (`dslRota`).
 * @param scopePath - the case's node (its child's, or the academy root).
 */
export async function rotaLeadsOf(
  tenantId: string,
  rota: readonly { userId: string; name: string }[],
  scopePath: string,
): Promise<{ userId: string; name: string }[]> {
  if (!scopePath || rota.length === 0) return [];
  try {
    const leads = new Set(
      leadsOfNodes(
        await rotaGrants(
          tenantId,
          rota.map((r) => r.userId),
        ),
        [scopePath],
        new Date(),
      ),
    );
    return rota.filter((r) => leads.has(r.userId));
  } catch (e) {
    error("safety: case leads could not be read; no lead is listed", {
      tenant: tenantId,
      rota: rota.length,
      error: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

/**
 * How many rota members lead the academy root (the academy-wide question the requirements page
 * asks: someone who leads every case, including a case naming no child). Fails closed: 0 when iam
 * or tenancy can't answer; logged.
 *
 * @param tenantId - the academy.
 * @param rota - the rota's user ids.
 * @param root - the academy root's path when the caller's session already names it.
 */
export async function rootLeadCount(
  tenantId: string,
  rota: readonly string[],
  root?: string | null,
): Promise<number> {
  if (rota.length === 0) return 0;
  try {
    const at = root || (await academyRootPath(tenantId));
    return leadsOfNodes(await rotaGrants(tenantId, rota), [at], new Date()).length;
  } catch (e) {
    error("safety: root leads could not be counted; none counted", {
      tenant: tenantId,
      rota: rota.length,
      error: e instanceof Error ? e.message : String(e),
    });
    return 0;
  }
}

/**
 * The academy's lead counts (ACA-3101 go-live, CTO ruling 2 Dec): how many rota members lead the
 * academy root, and how many lead the root or a branch inside it. One iam resolve per rota member.
 * Fails closed: both 0 when iam or tenancy can't answer (go-live stays blocked); logged with counts
 * only.
 *
 * @param tenantId - the academy (from the caller's AuthData, never the request).
 * @param rota - the rota's user ids.
 * @param root - the academy root's path when the caller's session already names it.
 */
export async function academyLeadCountsOf(
  tenantId: string,
  rota: readonly string[],
  root?: string | null,
): Promise<AcademyLeadCounts> {
  if (rota.length === 0) return { root: 0, any: 0 };
  try {
    const at = root || (await academyRootPath(tenantId));
    return academyLeadCounts(await rotaGrants(tenantId, rota), at, new Date());
  } catch (e) {
    error("safety: academy leads could not be counted; none counted", {
      tenant: tenantId,
      rota: rota.length,
      error: e instanceof Error ? e.message : String(e),
    });
    return { root: 0, any: 0 };
  }
}
