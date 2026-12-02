/**
 * @file safeguarding-lead.ts
 * @description The one rule for who is a safeguarding lead, and for which cases (ACA-3088). Safety
 * (`holdsDslNow`, the rota check, case access, case routing and notices) and iam (`isDslHolderGrant`,
 * so `dslHolders`, `safeguardingLeadHolders`, the drawer and the accept path) all decide with these
 * functions, so the services can never answer differently for the same grants. Neither keeps a rule
 * of its own.
 *
 * The rule follows iam's effective-permission model (grants ∩ scope, CTO rework ruling 2 Dec): a
 * `dsl` grant in force makes its holder a lead for every node INSIDE its scope subtree. A grant on the
 * academy root leads the whole academy; a grant on a branch leads that branch's cases only (it is a
 * real lead there). The subtree test is iam's own `covers` (@academorix/iam-core), never a copy. A
 * grant narrowed by conditions (`own-records` …) counts only while its conditions hold for the case,
 * as iam's own evaluator (`academorixIam.check`) answers; with no case (an academy-wide question, or
 * the rota itself) a condition can't hold, so a conditioned grant is not a lead there. The grant's
 * window (starts, ends) is applied by the same evaluator; a revoked grant or an unreadable date is
 * never a lead (fails closed).
 *
 * Which node to pass: a case's node (its child's node, or the academy root for a case naming no
 * child); the academy root for an academy-wide question (the drawer, the accept path, "has the
 * academy a lead"). The rota lists the leads of any node in the academy, each decided at its own
 * grant's node (`holdsSafeguardingLeadSomewhere`).
 *
 * Purpose: one source of truth for the safeguarding lead, shared by the services that store and
 * read it.
 * Boundary: pure (no I/O, no Encore import); user ids only, never a name, a case's content or a child.
 * Runtime: any (care/safety and platform/iam services, vitest).
 * Governing contract: Linear ACA-3088 (CTO ruling and rework ruling, 2 Dec); ACA-2910; skill
 * security-iam-model (grants ∩ scope).
 */
import { covers } from "@academorix/iam-core";

import { academorixIam } from "../permissions/bound";
import type { AcademorixSubject } from "../permissions/conditions";

/** The restricted iam role whose holders make up the safeguarding lead rota. */
export const SAFEGUARDING_LEAD_ROLE = "dsl";

/** The permission a lead's grant is checked for: reading safeguarding cases. */
export const SAFEGUARDING_LEAD_PERMISSION = "safeguarding.cases.read";

/** A point in time as either side stores it: a Date (iam's rows) or an ISO string (AuthData). */
type Instant = Date | string | null | undefined;

/**
 * A grant as the lead rule reads it. Both iam's stored grant facts (Dates, `revokedAt`) and the
 * `GrantData` iam's resolve and AuthData carry (ISO strings, revoked grants already left out) fit.
 */
export interface SafeguardingLeadGrant {
  /** The grant's role, or null/absent for a single-permission grant. */
  role?: string | null;
  /** The node the grant sits on (ltree path); it covers that node and every node under it. */
  scopePath: string;
  /** The grant's own conditions; each must hold for the case (iam's evaluator) or it is no lead. */
  conditions?: readonly string[] | null;
  /** When it starts; absent or null = already started. */
  startsAt?: Instant;
  /** When it ends (exclusive); absent or null = open-ended. */
  expiresAt?: Instant;
  /** When it was taken back; absent or null = not revoked. */
  revokedAt?: Instant;
}

/** A lead-rule grant with its holder's public user id (`usr_…`). */
export interface HeldSafeguardingLeadGrant extends SafeguardingLeadGrant {
  userId: string;
}

/**
 * The node a lead question is asked about: a case's node, or the academy root for an academy-wide
 * question. `object` names the case for iam's condition evaluator; absent, the node itself is asked
 * about and no condition can hold.
 */
export interface SafeguardingScopeNode {
  /** The node's ltree path (a case's: its child's node, or the academy root). */
  scopePath: string;
  /** The case asked about (ids only): what a grant's conditions are tested against. */
  object?: {
    /** `case` for a safeguarding case. */
    type: string;
    /** The case's public id. */
    id: string;
    /** Who the case belongs to, for conditions (ids only); none = no condition can match. */
    ownerIds?: readonly string[];
  } | null;
}

/** The grant holder as iam's condition evaluator reads them (relationship sets resolved server-side). */
export type SafeguardingLeadSubject = AcademorixSubject;

/** Stand-in subject id when the caller asks about a grant without naming its holder. */
const HOLDER = "safeguarding-lead-holder";

/** The instant as an ISO string; null when absent; undefined when unreadable (fails closed). */
function iso(t: Instant): string | null | undefined {
  if (t === null || t === undefined) return null;
  const n = typeof t === "string" ? Date.parse(t) : t.getTime();
  return Number.isNaN(n) ? undefined : new Date(n).toISOString();
}

/**
 * Whether this grant makes its holder a safeguarding lead (or deputy) for `node` at `now`: the `dsl`
 * role, not revoked, with readable dates, its node covering `node` (iam's scope subtree), and, by
 * iam's own evaluator, in force at `now` with every condition holding for `node`'s case.
 *
 * @param g - the grant.
 * @param node - the case's node, or the academy root for an academy-wide question.
 * @param now - the moment to decide for.
 * @param subject - the grant's holder with their relationship sets, for conditions; absent = none
 *   known, so a relationship condition fails closed.
 * @returns true only for a lead's grant for that node.
 */
export function isSafeguardingLeadGrant(
  g: SafeguardingLeadGrant,
  node: SafeguardingScopeNode,
  now: Date,
  subject?: SafeguardingLeadSubject | null,
): boolean {
  if (g.role !== SAFEGUARDING_LEAD_ROLE) return false;
  if (!g.scopePath || !node.scopePath) return false;
  if (g.revokedAt !== null && g.revokedAt !== undefined) return false;
  const startsAt = iso(g.startsAt);
  const expiresAt = iso(g.expiresAt);
  if (startsAt === undefined || expiresAt === undefined) return false;
  // grants ∩ scope: iam's own subtree helper (a grant covers its node and every node under it).
  if (!covers(g.scopePath, node.scopePath)) return false;
  // The window and the conditions: iam's own evaluator, never a copy of it.
  const who: SafeguardingLeadSubject = subject ?? { id: HOLDER };
  return academorixIam.check(
    [
      {
        id: "safeguarding-lead-rule",
        subjectId: who.id,
        role: SAFEGUARDING_LEAD_ROLE,
        scopePath: g.scopePath,
        conditions: [...(g.conditions ?? [])] as never,
        startsAt,
        expiresAt,
      },
    ],
    who,
    SAFEGUARDING_LEAD_PERMISSION,
    {
      type: node.object?.type ?? "scope",
      id: node.object?.id ?? node.scopePath,
      scopePath: node.scopePath,
      ownerIds: node.object?.ownerIds ?? [],
    },
    { now },
  );
}

/**
 * Whether one person's grants make them a safeguarding lead (or deputy) for `node` at `now`.
 *
 * @param grants - the person's grants in the academy.
 * @param node - the case's node, or the academy root for an academy-wide question.
 * @param now - the moment to decide for.
 * @param subject - the person with their relationship sets, for conditions.
 */
export function holdsSafeguardingLead(
  grants: readonly SafeguardingLeadGrant[],
  node: SafeguardingScopeNode,
  now: Date,
  subject?: SafeguardingLeadSubject | null,
): boolean {
  return grants.some((g) => isSafeguardingLeadGrant(g, node, now, subject));
}

/**
 * Whether one person leads ANY node of the academy at `now` (rota membership): some grant is a
 * lead's grant at its own node. A conditioned grant asked about no case is not.
 *
 * @param grants - the person's grants in the academy.
 * @param now - the moment to decide for.
 * @param subject - the person with their relationship sets, for conditions.
 */
export function holdsSafeguardingLeadSomewhere(
  grants: readonly SafeguardingLeadGrant[],
  now: Date,
  subject?: SafeguardingLeadSubject | null,
): boolean {
  return grants.some((g) => isSafeguardingLeadGrant(g, { scopePath: g.scopePath }, now, subject));
}

/**
 * The safeguarding leads for `node` at `now` (or, with `node` null, the leads of any node: the
 * rota), from every holder's grants: user ids, sorted, no repeats.
 *
 * @param grants - grants with their holders (any roles; only the lead's grants count).
 * @param node - the case's node, the academy root, or null for the rota (each grant at its own node).
 * @param now - the moment to decide for.
 */
export function safeguardingLeadIds(
  grants: readonly HeldSafeguardingLeadGrant[],
  node: SafeguardingScopeNode | null,
  now: Date,
): string[] {
  const ids = new Set<string>();
  for (const g of grants)
    if (isSafeguardingLeadGrant(g, node ?? { scopePath: g.scopePath }, now, { id: g.userId }))
      ids.add(g.userId);
  return [...ids].sort();
}
