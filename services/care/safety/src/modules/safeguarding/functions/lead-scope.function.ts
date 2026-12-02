/**
 * @file lead-scope.function.ts
 * @description The remaining safeguarding lead reads, scoped to a node (ACA-3101, CTO ruling 2 Dec).
 * After ACA-3088 a branch `dsl` grant makes its holder a lead for that branch only; these pure rules
 * keep the other "lead" reads to the same scope, with the shared lead rule from @academorix/iam
 * (`isSafeguardingLeadGrant` / `holdsSafeguardingLead`: grants ∩ scope, iam's own evaluator):
 *
 *   - `leadsOfNodes`: who hears of a late pickup or an incident: the leads covering the child's
 *     node (its branch's leads) and the root's leads, never a lead of another branch;
 *   - `leadsNode`: whether one person leads a child's node (athleteBasics, the access log);
 *   - `ownLeadNodes`: the nodes one person leads (what a lead's own case log is about);
 *   - `visibleAccessRows`: the admin access log shows a safeguarding-case read only to a lead of
 *     that child's node;
 *   - `leadsWithin`: the lead names a view shows (`dslNames`, a case's readers) for the nodes it is
 *     asked about: a lead covering one of them, or a lead of a node inside one of them; never a lead
 *     whose reach and the asked nodes don't meet;
 *   - `academyLeadCounts` (go-live, CTO ruling 2 Dec): how many lead the academy root (academy-wide)
 *     and how many lead anywhere in the academy (root or a branch); go-live needs at least one.
 *
 * Every rule fails closed: an empty or unknown node is led by nobody, and a grant out of its window,
 * revoked or narrowed by a condition (no case is named here) leads nothing.
 *
 * Purpose: one place for the node-scoped lead reads so notices, the access log, athlete basics and
 * lead names can't drift from case access and routing.
 * Boundary: pure (no I/O); user ids and paths only, never a name, a case's content or a child.
 * Runtime: any (safety service and vitest).
 * Governing contract: Linear ACA-3101 (CTO ruling 2 Dec); ACA-3088 (the shared lead rule).
 */
import {
  covers,
  holdsSafeguardingLead,
  isSafeguardingLeadGrant,
  type SafeguardingLeadGrant,
} from "@academorix/iam";

/** Each rota member's grants in force (iam's resolve), by user id. */
export type RotaGrants = ReadonlyMap<string, readonly SafeguardingLeadGrant[]>;

/** The access-log resource of a safeguarding case read (who reads cases is itself sensitive). */
export const SAFEGUARDING_CASE_READ = "safeguarding_case";

/**
 * Whether this person leads `scopePath` (a child's node, or the academy root) at `now`, by the
 * shared lead rule. An empty path is led by nobody (fails closed).
 *
 * @param grants - the person's grants (session grants or iam's resolve).
 * @param userId - the person's public user id (the evaluator's subject).
 * @param scopePath - the node asked about.
 * @param now - the moment to decide for.
 */
export function leadsNode(
  grants: readonly SafeguardingLeadGrant[],
  userId: string,
  scopePath: string | null | undefined,
  now: Date,
): boolean {
  if (!scopePath) return false;
  return holdsSafeguardingLead(grants, { scopePath }, now, { id: userId });
}

/**
 * The rota members who lead at least one of these nodes (each a child's node, or the root): the
 * leads covering a child's branch and the root's leads. Sorted user ids, no repeats.
 *
 * @param grantsByUser - each rota member's grants in force, by user id.
 * @param scopePaths - the nodes asked about; empty paths are skipped (led by nobody).
 * @param now - the moment to decide for.
 */
export function leadsOfNodes(
  grantsByUser: RotaGrants,
  scopePaths: readonly (string | null | undefined)[],
  now: Date,
): string[] {
  const nodes = [...new Set(scopePaths.filter((p): p is string => !!p))];
  const out = new Set<string>();
  for (const [userId, grants] of grantsByUser)
    if (nodes.some((p) => leadsNode(grants, userId, p, now))) out.add(userId);
  return [...out].sort();
}

/**
 * The rota members whose lead reach meets one of `reach` (the nodes a view is asked about): a lead
 * grant in force that covers a node of `reach` (a root lead, a lead of that branch), or one in force
 * at its own node inside a node of `reach` (a branch lead seen from the root). A lead of another
 * branch meets neither. Sorted user ids, no repeats.
 *
 * @param grantsByUser - each rota member's grants in force, by user id.
 * @param reach - the nodes asked about (the caller's nodes, a case's node).
 * @param now - the moment to decide for.
 */
export function leadsWithin(
  grantsByUser: RotaGrants,
  reach: readonly (string | null | undefined)[],
  now: Date,
): string[] {
  const nodes = [...new Set(reach.filter((p): p is string => !!p))];
  const out = new Set<string>();
  for (const [userId, grants] of grantsByUser) {
    const who = { id: userId };
    const meets = grants.some((g) =>
      nodes.some(
        (p) =>
          isSafeguardingLeadGrant(g, { scopePath: p }, now, who) ||
          (!!g.scopePath &&
            covers(p, g.scopePath) &&
            isSafeguardingLeadGrant(g, { scopePath: g.scopePath }, now, who)),
      ),
    );
    if (meets) out.add(userId);
  }
  return [...out].sort();
}

/** The academy's safeguarding lead counts (counts only, never who). */
export interface AcademyLeadCounts {
  /** Rota members who lead the academy root: they cover every case, including one naming no child. */
  root: number;
  /** Rota members who lead the root or a node inside it (a branch lead counts); always >= `root`. */
  any: number;
}

/**
 * The academy's lead counts for the requirements page (ACA-3101 go-live, CTO ruling 2 Dec): go-live
 * needs at least one lead, branch or root (`any`); an academy-wide lead (`root`) is a to-do, not a
 * blocker. A lead grant out of its window, revoked, conditioned or not a `dsl` grant counts nowhere
 * (the shared lead rule). No root path asks about nothing: both counts are 0 (fails closed).
 *
 * @param grantsByUser - each rota member's grants in force, by user id.
 * @param root - the academy root's path.
 * @param now - the moment to decide for.
 */
export function academyLeadCounts(
  grantsByUser: RotaGrants,
  root: string | null | undefined,
  now: Date,
): AcademyLeadCounts {
  if (!root) return { root: 0, any: 0 };
  return {
    root: leadsOfNodes(grantsByUser, [root], now).length,
    any: leadsWithin(grantsByUser, [root], now).length,
  };
}

/**
 * The nodes this person leads at `now`: each lead grant in force at its own node (a conditioned
 * grant, asked about no case, leads none). The nodes a lead's own view is about.
 *
 * @param grants - the person's grants (session grants or iam's resolve).
 * @param userId - the person's public user id.
 * @param now - the moment to decide for.
 */
export function ownLeadNodes(
  grants: readonly SafeguardingLeadGrant[],
  userId: string,
  now: Date,
): string[] {
  const nodes = grants
    .filter((g) => isSafeguardingLeadGrant(g, { scopePath: g.scopePath }, now, { id: userId }))
    .map((g) => g.scopePath);
  return [...new Set(nodes)].sort();
}

/**
 * The access-log rows a viewer may see: every row except a safeguarding-case read, which shows only
 * when the viewer leads that child's node (`leadsChild`). A branch lead sees their branch's case
 * reads; a root lead sees all; anyone else none.
 *
 * @param rows - the access-log rows (any resource).
 * @param leadsChild - whether the viewer leads the node of the child the row is about.
 */
export function visibleAccessRows<T extends { resource: string; athleteId: string }>(
  rows: readonly T[],
  leadsChild: (athleteId: string) => boolean,
): T[] {
  return rows.filter((r) => r.resource !== SAFEGUARDING_CASE_READ || leadsChild(r.athleteId));
}

/**
 * What a node-scoped notice is (a fixed word for the log and the Ops alert's target). ACA-3101 s7:
 * a blocked pickup at the gate is one too.
 */
export type NoticePurpose = "late_pickup" | "incident" | "pickup_blocked";

/**
 * The check the Ops alert `safeguarding_notice.sent_to_whole_rota` names as its target, per notice
 * (ACA-3101 s6): the late-pickup cron, the incident notice, or (s7) the pickup gate's blocked
 * notice. Not a case, not a person.
 */
export const WHOLE_ROTA_NOTICE_CHECK: Readonly<Record<NoticePurpose, string>> = {
  late_pickup: "safety-late-pickups",
  incident: "safety-incident-notice",
  pickup_blocked: "safety-pickup-blocked-notice",
};

/**
 * The whole-rota alert's dedupe key (ACA-3101 s6): at most once per academy, notice type and UTC
 * hour.
 *
 * @param tenantId - the academy.
 * @param purpose - the notice.
 * @param now - the moment the notice fell back.
 */
export function wholeRotaDedupeKey(tenantId: string, purpose: NoticePurpose, now: Date): string {
  return `safety.notice-whole-rota:${tenantId}:${purpose}:${now.toISOString().slice(0, 13)}`;
}
