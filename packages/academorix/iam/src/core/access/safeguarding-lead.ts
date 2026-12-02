/**
 * @file safeguarding-lead.ts
 * @description The one rule for who is an academy's safeguarding lead (ACA-3088). Safety's rota
 * (`holdsDslNow` in services/care/safety, the `dsl_rota` table safeguarding case access follows) and
 * iam (`isDslHolderGrant`, so `dslHolders`, `safeguardingLeadHolders`, the drawer and the accept
 * path) both decide with these functions, so the two can never answer differently for the same
 * grants. Neither service keeps a list or a rule of its own.
 *
 * The rule (ACA-2910): a lead or deputy holds the `dsl` role on the academy root itself (in reach of
 * the whole academy), in force now (started, not ended, not revoked), with no conditions. A `dsl`
 * grant on a branch, or one narrowed by a condition (`own-records` …), never makes its holder a lead:
 * they are not on the rota and iam does not list them.
 *
 * Purpose: one source of truth for the safeguarding lead, shared by the services that store and
 * read it.
 * Boundary: pure (no I/O, no Encore import); user ids only, never a name, a case or a child.
 * Runtime: any (care/safety and platform/iam services, vitest).
 * Governing contract: Linear ACA-3088 (CTO ruling, 2 Dec: the rota is the only authority; iam calls
 * the same function); ACA-2910 (academy-wide, unconditioned holders).
 */

/** The restricted iam role whose holders make up the safeguarding lead rota. */
export const SAFEGUARDING_LEAD_ROLE = "dsl";

/** A point in time as either side stores it: a Date (iam's rows) or an ISO string (AuthData). */
type Instant = Date | string | null | undefined;

/**
 * A grant as the lead rule reads it. Both iam's stored grant facts (Dates, `revokedAt`) and the
 * `GrantData` iam's resolve answers (ISO strings, revoked grants already left out) fit.
 */
export interface SafeguardingLeadGrant {
  /** The grant's role, or null/absent for a single-permission grant. */
  role?: string | null;
  /** The node the grant sits on (ltree path). */
  scopePath: string;
  /** The grant's own conditions; any condition at all means it is not the lead's grant. */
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

/** Milliseconds since the epoch, or null when the instant is absent or unreadable. */
function ms(t: Instant): number | null {
  if (t === null || t === undefined) return null;
  const n = typeof t === "string" ? Date.parse(t) : t.getTime();
  return Number.isNaN(n) ? null : n;
}

/**
 * Whether this grant makes its holder the academy's safeguarding lead (or deputy) at `now`: the
 * `dsl` role, on the academy root itself, with no conditions, started, not ended and not revoked.
 * An unreadable start or end date fails closed (not a lead).
 *
 * @param g - the grant.
 * @param rootPath - the academy root's ltree path (tenancy's root node).
 * @param now - the moment to decide for.
 * @returns true only for a lead's grant.
 */
export function isSafeguardingLeadGrant(
  g: SafeguardingLeadGrant,
  rootPath: string,
  now: Date,
): boolean {
  if (g.role !== SAFEGUARDING_LEAD_ROLE) return false;
  if (!rootPath || g.scopePath !== rootPath) return false;
  if ((g.conditions ?? []).length > 0) return false;
  if (g.revokedAt !== null && g.revokedAt !== undefined) return false;
  const t = now.getTime();
  if (g.startsAt !== null && g.startsAt !== undefined) {
    const start = ms(g.startsAt);
    if (start === null || start > t) return false;
  }
  if (g.expiresAt !== null && g.expiresAt !== undefined) {
    const end = ms(g.expiresAt);
    if (end === null || end <= t) return false;
  }
  return true;
}

/**
 * Whether one person's grants make them the academy's safeguarding lead (or deputy) at `now`.
 *
 * @param grants - the person's grants in the academy.
 * @param rootPath - the academy root's ltree path.
 * @param now - the moment to decide for.
 */
export function holdsSafeguardingLead(
  grants: readonly SafeguardingLeadGrant[],
  rootPath: string,
  now: Date,
): boolean {
  return grants.some((g) => isSafeguardingLeadGrant(g, rootPath, now));
}

/**
 * The academy's safeguarding leads at `now`, from every holder's grants: user ids, sorted, no
 * repeats.
 *
 * @param grants - grants with their holders (any roles; only the lead's grants count).
 * @param rootPath - the academy root's ltree path.
 * @param now - the moment to decide for.
 */
export function safeguardingLeadIds(
  grants: readonly HeldSafeguardingLeadGrant[],
  rootPath: string,
  now: Date,
): string[] {
  const ids = new Set<string>();
  for (const g of grants) if (isSafeguardingLeadGrant(g, rootPath, now)) ids.add(g.userId);
  return [...ids].sort();
}
