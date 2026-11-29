import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { coded, guard } from "../../../../../../lib/errors";
import { db } from "../../../infra/database";
import { MembershipRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  isVerifiedLevel,
  UAE_PASS_PROVIDER_ID,
  uaePassLevel,
  verifiedNames,
  type UaePassProfile,
} from "../services/uae-pass";

/**
 * Verified identity from UAE PASS (ADR 0011, backlog 16.6). One row per UAE PASS uuid; a user is
 * verified when the uuid on their linked `account` (providerId `uaepass`) reached SOP2/3. The
 * Emirates ID number is never read here.
 */

/**
 * Records the level and verified names from a UAE PASS login. Only SOP2/3 logins get here (the
 * provider refuses SOP1 first, row 16.4); a lower level never lowers a recorded one anyway.
 */
export async function recordUaePassProfile(p: UaePassProfile): Promise<void> {
  const uuid = p.uuid ?? p.sub;
  if (!uuid) return;
  const names = verifiedNames(p);
  try {
    // 'sop1' < 'sop2' < 'sop3' as text, so GREATEST keeps the highest level ever confirmed.
    await db.exec`
      INSERT INTO uae_pass_links (uuid, level, verified_name_en, verified_name_ar, confirmed_at)
      VALUES (${uuid}, ${uaePassLevel(p.userType)}, ${names.en}, ${names.ar}, now())
      ON CONFLICT (uuid) DO UPDATE SET
        level = GREATEST(uae_pass_links.level, EXCLUDED.level),
        verified_name_en = COALESCE(EXCLUDED.verified_name_en, uae_pass_links.verified_name_en),
        verified_name_ar = COALESCE(EXCLUDED.verified_name_ar, uae_pass_links.verified_name_ar),
        confirmed_at = now()`;
  } catch (e) {
    // Sign-in still works; the badge catches up on the next UAE PASS login.
    warn("uae pass: verification not recorded", { error: String(e) });
  }
}

export interface VerifiedIdentity {
  /** true only for SOP2/3; SOP1 (mobile + email) is sign-in only. */
  verified: boolean;
  nameEn: string | null;
  nameAr: string | null;
}

/** The verified identity of each user (internal user ids) that linked UAE PASS. */
export async function verifiedIdentitiesOf(
  userIds: readonly string[],
): Promise<Map<string, VerifiedIdentity>> {
  const out = new Map<string, VerifiedIdentity>();
  if (!userIds.length) return out;
  const rows = db.query<{
    userId: string;
    level: string;
    nameEn: string | null;
    nameAr: string | null;
  }>`
    SELECT a."userId" AS "userId", l.level, l.verified_name_en AS "nameEn", l.verified_name_ar AS "nameAr"
    FROM "account" a JOIN uae_pass_links l ON l.uuid = a."accountId"
    WHERE a."providerId" = ${UAE_PASS_PROVIDER_ID} AND a."userId" = ANY(${[...userIds]})`;
  for await (const r of rows)
    out.set(r.userId, { verified: isVerifiedLevel(r.level), nameEn: r.nameEn, nameAr: r.nameAr });
  return out;
}

interface VerifiedUsersRequest {
  /** Public user ids (usr_…). */
  userIds: string[];
  /** The caller's academy (ten_…, from its AuthData): only its active members are answered. */
  tenantId: string;
}
interface VerifiedUsersResponse {
  /** The subset of the requested users whose identity is verified with UAE PASS. */
  verifiedUserIds: string[];
}

/**
 * Internal: which of these users have a verified identity. Answers ids only (never names or the
 * `idn`), for badges on guardian / staff profiles, staff onboarding and safeguarding checks.
 */
export const verifiedUsers = api(
  { expose: false, method: "POST", path: "/internal/identity/verified-users" },
  async ({ userIds, tenantId }: VerifiedUsersRequest): Promise<VerifiedUsersResponse> =>
    guard(async () => {
      if (userIds.length > 500)
        throw coded.invalidArgument(
          "identity_at_most_500_user_ids_per",
          "at most 500 user ids per call",
        );
      fromPublicId("tenant", tenantId);
      // A member's badge only: no probing whether an outsider linked UAE PASS.
      const members = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.find(MembershipRow, {
          tenantId: tenantId as never,
          userId: { $in: [...new Set(userIds)] as never[] },
          status: "active",
        }),
      );
      const found = await verifiedIdentitiesOf(
        members.map((m) => fromPublicId("user", m.userId as string)),
      );
      return {
        verifiedUserIds: [...found]
          .filter(([, v]) => v.verified)
          .map(([id]) => toPublicId("user", id)),
      };
    }),
);
