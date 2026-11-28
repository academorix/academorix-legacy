import { toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { customRoleIdOf, isCustomRole } from "./custom-roles-core";
import {
  academyGrantWord,
  guestAcademyRoleRefusal,
  guestForbiddenAcademyGrant,
  type AcademyGrantShape,
} from "./org-guest-grant-rule";
import { getOrm } from "./orm";

/*
 * Guests in academies of organizations that require single sign-on (CTO ruling c, 28 Nov 2026).
 * The rule is org-guest-grant-rule.ts; tenancy says whether the person is a guest of the academy's
 * organization while it requires single sign-on (`academyGuestStatus`).
 *
 *   grant time   `assertGuestMayHoldAcademyGrant`: a direct grant (api.ts createGrant, a role, a
 *                custom role or one permission), a staff invite (invites.ts, by the invitee's
 *                address) and its acceptance (by the person). Refused `failed_precondition`,
 *                `iam_guest_cannot_hold_role`, naming the organization and pointing Academorix
 *                staff to their operator identity.
 *   sign-in      POST /internal/iam/guest-forbidden-academy-grants: identity's session create hook
 *                (org-sso-sign-in.ts) reads a person's grants that a guest may not hold in the
 *                academies of strict organizations, and refuses the sign-in of a guest holding one.
 */

/** The custom role's permissions in this academy, or none (a deleted role grants nothing). */
async function customRolePermissions(tenantId: string, role: string): Promise<string[]> {
  const uuid = tryFromPublicId("customRole", customRoleIdOf(role));
  if (!uuid) return [];
  const [row] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ permissions: string[] }[]>(
      `SELECT permissions FROM custom_roles WHERE id = ?::uuid`,
      [uuid],
    ),
  );
  return row?.permissions ?? [];
}

/** A grant's shape with its custom role's permissions read from this academy. */
export async function academyGrantShape(
  tenantId: string,
  grant: { role: string | null; permission: string | null },
): Promise<AcademyGrantShape> {
  return {
    role: grant.role,
    permission: grant.permission,
    customPermissions:
      grant.role && isCustomRole(grant.role)
        ? await customRolePermissions(tenantId, grant.role)
        : null,
  };
}

/**
 * Refuse giving a guest of the academy's strict organization a grant they may not hold. The person
 * is named by id, or by address for an invite (they may have no account yet). Anything else, and
 * any academy outside such an organization, passes.
 */
export async function assertGuestMayHoldAcademyGrant(
  tenantId: string,
  subject: { userId?: string | null; email?: string | null },
  grant: AcademyGrantShape,
): Promise<void> {
  if (!guestForbiddenAcademyGrant(grant)) return;
  const status = await tenancy.academyGuestStatus({
    tenantId,
    userId: subject.userId ?? null,
    email: subject.email ?? null,
  });
  if (status.guest)
    throw coded.failedPrecondition(
      "iam_guest_cannot_hold_role",
      guestAcademyRoleRefusal(status.organization),
    );
}

/** At most this many academies per call (a person's academies in strict organizations). */
const MAX_ACADEMIES = 200;

/**
 * The person's live grants that a guest may not hold, in these academies (identity's sign-in
 * check; internal). Ids and role words only.
 */
export const guestForbiddenAcademyGrants = api(
  { expose: false, method: "POST", path: "/internal/iam/guest-forbidden-academy-grants" },
  async (req: {
    userId: string;
    tenantIds: string[];
  }): Promise<{ grants: { tenantId: string; role: string }[] }> =>
    guard(async () => {
      const userUuid = tryFromPublicId("user", req.userId);
      if (!userUuid) return { grants: [] };
      const out: { tenantId: string; role: string }[] = [];
      const orm = await getOrm();
      for (const tenantId of [...new Set(req.tenantIds)].slice(0, MAX_ACADEMIES)) {
        const tenantUuid = tryFromPublicId("tenant", tenantId);
        if (!tenantUuid) continue;
        const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.execute<{ role: string | null; permission: string | null }[]>(
            `SELECT role, permission FROM grants
              WHERE tenant_id = ?::uuid AND subject_user_id = ?::uuid AND revoked_at IS NULL
                AND (starts_at IS NULL OR starts_at <= now())
                AND (expires_at IS NULL OR expires_at > now())`,
            [tenantUuid, userUuid],
          ),
        );
        for (const r of rows) {
          const shape = await academyGrantShape(tenantId, r);
          if (guestForbiddenAcademyGrant(shape))
            out.push({ tenantId: toPublicId("tenant", tenantUuid), role: academyGrantWord(shape) });
        }
      }
      return { grants: out };
    }),
);
