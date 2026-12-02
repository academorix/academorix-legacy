/**
 * @file staff-limits.action.ts
 * @description Staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec): iam keeps
 * a member's standing with their grants version and strips medical, safeguarding and payroll
 * permissions from their grants on every request (`resolveGrants`, `#lib/staff-limits`).
 *
 * Purpose: the one write of that standing on iam's side. care/safety calls it when `safety.manage`
 * records a staff member as a volunteer or under 18 (`PUT /safety/staff/:staffId/standing`); the
 * standing itself is safety's (`staff_standing`). `createGrant` also refuses to give such a member a
 * grant that confers one of those permissions unconditionally (`limitedGrantRefusal`).
 * Boundary: internal (expose: false). The academy comes from the caller's AuthData, never the
 * request; the person is a user id. Bumps the version, so a cached grants entry stops matching.
 * Ids, a yes / no and a day only: never a date of birth, a name or a role.
 * Governing contract: Linear ACA-1372.
 */
import { academorixIam } from "@academorix/iam";
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import {
  isLimitedPermission,
  limitedAt,
  type StaffLimits,
} from "../../../../../service-kit/staff-limits";
import { isCustomRole } from "../../custom_roles/functions/custom-roles-core.function";
import { GrantVersion } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { asIamGrant, type GrantWire } from "../services/grants.service";

export interface SetStaffLimitsRequest {
  /** The member (`usr_…`). */
  userId: string;
  volunteer: boolean;
  /** The day they turn 18 while that is ahead (`YYYY-MM-DD`); null for an adult. */
  adultOn: string | null;
}

export interface SetStaffLimitsResponse {
  /** Their grants version after the change. */
  version: number;
  /** Whether the limits apply today. */
  limited: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `POST /internal/iam/staff-limits`: record a member's standing in the caller's academy. */
export const setStaffLimits = api(
  { expose: false, auth: true, method: "POST", path: "/internal/iam/staff-limits" },
  async (req: SetStaffLimitsRequest): Promise<SetStaffLimitsResponse> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.userId);
      if (typeof req.volunteer !== "boolean" || (req.adultOn !== null && !DAY.test(req.adultOn)))
        throw coded.invalidArgument(
          "iam_staff_limits_invalid",
          "volunteer and adultOn are required",
        );
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const userUuid = fromPublicId("user", req.userId);
      const version = await withTenant(await getOrm(), a, async (em) => {
        const [row] = await em.execute<{ version: string }[]>(
          `INSERT INTO grant_versions (tenant_id, user_id, version, volunteer, adult_on)
           VALUES (?, ?, 1, ?, ?)
           ON CONFLICT (tenant_id, user_id) DO UPDATE
             SET version = grant_versions.version + 1,
                 volunteer = EXCLUDED.volunteer,
                 adult_on = EXCLUDED.adult_on
           RETURNING version`,
          [tenantUuid, userUuid, req.volunteer, req.adultOn],
        );
        return Number(row!.version);
      });
      return {
        version,
        limited: limitedAt({ volunteer: req.volunteer, adultOn: req.adultOn }, new Date()),
      };
    }),
);

/** The member's standing in the academy of the open transaction (none = no limits). */
export async function staffLimitsOf(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  userId: string,
): Promise<StaffLimits | null> {
  const v = await em.findOne(GrantVersion, { userId: userId as never });
  return v ? { volunteer: v.volunteer, adultOn: v.adultOn ?? null } : null;
}

/**
 * The limited permissions a grant would confer unconditionally (its own conditions set aside, as
 * `restrictedConferred`): what `createGrant` refuses to give a limited member. A role whose limited
 * permission is narrowed by the role itself (a coach's on-duty medical card) is not refused: the
 * resolve path drops that permission instead, so a youth coach can still be a coach.
 */
export function limitedConferred(
  g: GrantWire,
  customPermissions: readonly string[] | null,
): string[] {
  if (isCustomRole(g.role)) return (customPermissions ?? []).filter(isLimitedPermission);
  const perms = academorixIam.permissionsOf(asIamGrant({ ...g, conditions: [] }));
  return [...perms.entries()]
    .filter(([p, alts]) => isLimitedPermission(p) && alts.some((x) => x.length === 0))
    .map(([p]) => p);
}

/** `createGrant`'s refusal for a limited member, or null. */
export function limitedGrantRefusal(
  limits: StaffLimits | null,
  conferred: readonly string[],
  now: Date,
): Error | null {
  if (!conferred.length || !limitedAt(limits, now)) return null;
  return coded.failedPrecondition(
    "iam_grant_refused_staff_limits",
    "Staff under 18 and volunteers can't be given medical, safeguarding or payroll access",
  );
}
