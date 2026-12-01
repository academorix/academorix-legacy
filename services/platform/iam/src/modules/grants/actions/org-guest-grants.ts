import { toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../../../../service-kit/errors";
import {
  LOCKOUT_ACADEMIES_MAX,
  SIGN_IN_ACADEMIES_MAX,
  withinCap,
} from "../../../../../service-kit/id-batches";
import {
  customRoleIdOf,
  isCustomRole,
} from "../../custom_roles/functions/custom-roles-core.function";
import {
  academyGrantWord,
  customRoleForbiddenToGuests,
  guestAcademyRoleRefusal,
  guestCustomRoleEditRefusal,
  guestForbiddenAcademyGrant,
  type AcademyGrantShape,
} from "./org-guest-grant-rule";
import { getOrm } from "../../../database/orm";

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
 *   role edit    `assertCustomRoleEditKeepsGuestsOut` (custom-roles.ts updateCustomRole, auth realm
 *                r3): an edit that makes a custom role forbidden to guests is refused while any of
 *                its holders is a guest of the academy's strict organization (tenancy
 *                `academyGuests`), counted, never named.
 *   lockout      POST /internal/iam/academy-privileged-holders (auth realm r3): who holds such a
 *                grant in these academies, for tenancy's owner-lockout checks (requiring single
 *                sign-on, a domain change, the daily DNS re-check) and an academy's move into a
 *                strict organization. Ids, role words and the grant's organization only.
 *
 * Neither read slices its academies (auth realm r4): a lockout or sign-in check over the first few
 * would pass the holders in the rest. More academies than a read takes (lib/id-batches.ts) is
 * refused (`resource_exhausted`, `iam_guest_check_too_many_academies`); its callers (tenancy
 * org-lockout.ts, identity org-sso-sign-in.ts) read in chunks, so this only catches one that forgets.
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

/**
 * Refuse a custom role edit that makes the role forbidden to guests (`permissions`, the role's new
 * permissions) while any of `holderUserIds` is a guest of the academy's strict organization
 * (`failed_precondition`, `iam_guest_cannot_hold_role`, counted). A role that stays allowed, or an
 * academy outside such an organization, passes without asking tenancy who is a guest.
 */
export async function assertCustomRoleEditKeepsGuestsOut(
  tenantId: string,
  holderUserIds: readonly string[],
  permissions: readonly string[],
): Promise<void> {
  if (holderUserIds.length === 0 || !customRoleForbiddenToGuests(permissions)) return;
  const { organization, guests } = await tenancy.academyGuests({
    tenantId,
    userIds: [...new Set(holderUserIds)],
  });
  if (guests.length > 0)
    throw coded.failedPrecondition(
      "iam_guest_cannot_hold_role",
      guestCustomRoleEditRefusal(organization, guests.length),
    );
}

/** A grant a guest may not hold, in one academy: who, the role word, and the organization behind it. */
export interface PrivilegedHolderWire {
  /** ten_… */
  tenantId: string;
  /** usr_… */
  userId: string;
  /** The role key or `permission:<key>` (academyGrantWord). */
  role: string;
  /** acc_… of the organization role the grant was materialised from; null = given in the academy. */
  originAccountId: string | null;
}

/** The refusal for a read over more academies than it takes (fail closed, never a slice). */
const tooManyAcademies = (cap: number) =>
  coded.resourceExhausted(
    "iam_guest_check_too_many_academies",
    `The guest check reads at most ${cap} academies at once, so nothing was changed. Contact Academorix support.`,
  );

/**
 * Who holds a grant a guest may not hold in these academies (`ten_…`): every grant not revoked and
 * not expired (one starting later counts: it would bind them once it starts). Internal, for
 * tenancy's lockout and move checks; ids and role words only.
 */
export const academyPrivilegedHolders = api(
  { expose: false, method: "POST", path: "/internal/iam/academy-privileged-holders" },
  async (req: { tenantIds: string[] }): Promise<{ holders: PrivilegedHolderWire[] }> =>
    guard(async () => {
      const out: PrivilegedHolderWire[] = [];
      const orm = await getOrm();
      const tenantIds = withinCap(req.tenantIds, LOCKOUT_ACADEMIES_MAX, () =>
        tooManyAcademies(LOCKOUT_ACADEMIES_MAX),
      );
      for (const tenantId of tenantIds) {
        const tenantUuid = tryFromPublicId("tenant", tenantId);
        if (!tenantUuid) continue;
        const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.execute<
            {
              subject_user_id: string;
              role: string | null;
              permission: string | null;
              origin_account_id: string | null;
            }[]
          >(
            `SELECT subject_user_id::text AS subject_user_id, role, permission,
                    origin_account_id::text AS origin_account_id
               FROM grants
              WHERE tenant_id = ?::uuid AND subject_user_id IS NOT NULL AND revoked_at IS NULL
                AND (expires_at IS NULL OR expires_at > now())`,
            [tenantUuid],
          ),
        );
        const customs = new Map<string, Promise<AcademyGrantShape>>();
        for (const r of rows) {
          const key = `${r.role ?? ""}|${r.permission ?? ""}`;
          let shape = customs.get(key);
          if (!shape) {
            shape = academyGrantShape(tenantId, r);
            customs.set(key, shape);
          }
          const resolved = await shape;
          if (!guestForbiddenAcademyGrant(resolved)) continue;
          out.push({
            tenantId: toPublicId("tenant", tenantUuid),
            userId: toPublicId("user", r.subject_user_id),
            role: academyGrantWord(resolved),
            originAccountId: r.origin_account_id
              ? toPublicId("account", r.origin_account_id)
              : null,
          });
        }
      }
      return { holders: out };
    }),
);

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
      const tenantIds = withinCap(req.tenantIds, SIGN_IN_ACADEMIES_MAX, () =>
        tooManyAcademies(SIGN_IN_ACADEMIES_MAX),
      );
      const out: { tenantId: string; role: string }[] = [];
      const orm = await getOrm();
      for (const tenantId of tenantIds) {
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
