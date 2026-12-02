/**
 * @file case-routing.function.ts
 * @description Who a safeguarding case goes to (ACA-3088, CTO rework ruling 2 Dec). SPECIAL
 * CATEGORY routing, pure. A case sits on a node (its child's node, or the academy root for a case
 * naming no child); a lead reads and hears of it when the shared lead rule (`holdsSafeguardingLead`,
 * @academorix/iam: grants ∩ scope, conditions by iam's own evaluator) says they lead that node:
 *
 *   - a concern inside a branch goes to that branch's leads AND the academy root's leads;
 *   - a concern on the root goes to the root's leads;
 *   - a branch with no lead of its own: its concerns go to the root's leads, and Ops is alerted
 *     (`branchWithoutLead`, ids and counts only);
 *   - no lead for the node at all: nobody is routed (`noLead`), so the owners are told (no-lead.ts).
 *
 * Purpose: one routing rule for raising a concern and for case-updated notices, and the per-case
 * coverage count the daily no-lead reminder asks (`uncoveredCases`).
 * Boundary: pure (no I/O); user ids only, never a name, a case's content or a child.
 * Runtime: any (safety service and vitest).
 * Governing contract: Linear ACA-3088; owner review 2026-11-15 B1 (no lead).
 */
import {
  holdsSafeguardingLead,
  type SafeguardingLeadGrant,
  type SafeguardingScopeNode,
} from "@academorix/iam";

/** Where a case was routed: user ids, sorted, no repeats. */
export interface CaseRouting {
  /** Everyone who leads the case's node: its branch's leads and the root's leads. */
  recipients: string[];
  /** The academy root's leads among them. */
  rootLeads: string[];
  /** The leads of the case's branch who don't lead the whole academy. */
  branchLeads: string[];
  /** The case sits below the root and its branch has no lead of its own: Ops is alerted. */
  branchWithoutLead: boolean;
  /** Nobody leads the case's node: the owners are told. */
  noLead: boolean;
}

/**
 * Route a case at `node` to the rota members who lead it.
 *
 * @param grantsByUser - each rota member's grants in force (iam's resolve), by user id.
 * @param node - the case's node, with the case for conditions.
 * @param rootPath - the academy root's path (tenancy's root node).
 * @param now - the moment to decide for.
 * @returns who hears of the case and whether its branch has a lead.
 */
export function caseRouting(
  grantsByUser: ReadonlyMap<string, readonly SafeguardingLeadGrant[]>,
  node: SafeguardingScopeNode,
  rootPath: string,
  now: Date,
): CaseRouting {
  const rootNode: SafeguardingScopeNode = { scopePath: rootPath };
  const recipients: string[] = [];
  const rootLeads: string[] = [];
  const branchLeads: string[] = [];
  for (const [userId, grants] of grantsByUser) {
    const who = { id: userId };
    if (!holdsSafeguardingLead(grants, node, now, who)) continue;
    recipients.push(userId);
    if (rootPath && holdsSafeguardingLead(grants, rootNode, now, who)) rootLeads.push(userId);
    else branchLeads.push(userId);
  }
  const onRoot = !rootPath || node.scopePath === rootPath;
  return {
    recipients: [...new Set(recipients)].sort(),
    rootLeads: [...new Set(rootLeads)].sort(),
    branchLeads: [...new Set(branchLeads)].sort(),
    branchWithoutLead: !onRoot && branchLeads.length === 0,
    noLead: recipients.length === 0,
  };
}

/**
 * How many of these open cases no lead covers (ACA-3088 s4, the daily no-lead reminder): a case is
 * covered when at least one rota member leads its node by the shared lead rule (a root case needs
 * a root lead; a branch case its branch's lead or a root lead). A count only, never which case.
 *
 * @param grantsByUser - each rota member's grants in force (iam's resolve), by user id.
 * @param nodes - each open case's node (the child's, or the academy root for a case naming none).
 * @param now - the moment to decide for.
 * @returns the number of open cases nobody leads.
 */
export function uncoveredCases(
  grantsByUser: ReadonlyMap<string, readonly SafeguardingLeadGrant[]>,
  nodes: readonly SafeguardingScopeNode[],
  now: Date,
): number {
  let uncovered = 0;
  for (const node of nodes) {
    let covered = false;
    for (const [userId, grants] of grantsByUser)
      if (holdsSafeguardingLead(grants, node, now, { id: userId })) {
        covered = true;
        break;
      }
    if (!covered) uncovered += 1;
  }
  return uncovered;
}
