import { toPublicId, tryFromPublicId } from "@academorix/db";
import { tenancy } from "~encore/clients";

import type { AuthorityPrincipal } from "../../../../../../lib/auth-data";
import { db } from "../../../infra/database";

/*
 * The authority principal's lookup (sign-in by realm, step c): read by the authHandler (auth.ts)
 * and the realm-host allow-list on every request of an authority-bound session. No authz imports
 * here (auth.ts loads this; authority-members.ts holds the endpoints).
 */

interface MemberRow {
  authority_id: string;
  user_id: string;
  role: string;
  is_admin: boolean;
  all_reach: boolean;
  office_ids: string[];
  area_ids: string[];
  sports: string[] | null;
  status: "active" | "suspended";
}

/* ------------------------------------------------------------------------- the authority */

interface AuthorityFacts {
  status: string;
  shortName: string;
  name: string;
  logoUrl: string | null;
}

/** An authority's public facts (status for the principal), cached for 30 seconds. */
const factsCache = new Map<string, { at: number; facts: AuthorityFacts | null }>();
export async function authorityFacts(authorityId: string): Promise<AuthorityFacts | null> {
  const hit = factsCache.get(authorityId);
  if (hit && Date.now() - hit.at < 30_000) return hit.facts;
  let facts: AuthorityFacts | null = null;
  let failed = false;
  try {
    const a = await tenancy.getAuthority({ id: authorityId });
    facts = {
      status: a.status,
      shortName: a.shortName,
      name: a.name["en"] ?? Object.values(a.name)[0] ?? a.shortName,
      logoUrl: a.brand.logoUrl,
    };
  } catch (e) {
    // not_found = no such authority (cached); anything else is a blip (not cached).
    failed = (e as { code?: string }).code !== "not_found";
    facts = null;
  }
  if (factsCache.size > 1000) factsCache.clear();
  if (!failed) factsCache.set(authorityId, { at: Date.now(), facts });
  return facts;
}

/* ------------------------------------------------------------------------- the principal */

const principalOfRow = (r: MemberRow): AuthorityPrincipal => ({
  authorityID: toPublicId("authority", r.authority_id),
  role: r.role,
  admin: r.is_admin,
  allReach: r.all_reach,
  officeIDs: r.all_reach ? [] : [...r.office_ids],
  areaIDs: r.all_reach ? [] : [...r.area_ids],
  sports: r.sports ? [...r.sports] : null,
});

/**
 * The official's principal in an authority, or null: not a member, suspended, or the authority is
 * not active. Read on every request of an authority-bound session (auth.ts), so a removal or a
 * suspension applies to the very next call (the authority's status within 30 s).
 */
export async function authorityPrincipalOf(
  userId: string,
  authorityId: string,
): Promise<AuthorityPrincipal | null> {
  const uuid = tryFromPublicId("authority", authorityId);
  if (!uuid) return null;
  const row = await db.queryRow<MemberRow>`
    SELECT authority_id, user_id, role, is_admin, all_reach, office_ids, area_ids, sports, status
    FROM authority_members WHERE authority_id = ${uuid} AND user_id = ${userId} AND status = 'active'`;
  if (!row) return null;
  const facts = await authorityFacts(authorityId);
  if (facts?.status !== "active") return null;
  return principalOfRow(row);
}
