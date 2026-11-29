import { academiesInReach, orgIamRole, type OrgReach, type OrgRole } from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { APIError, ErrCode } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { iam, identity } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs } from "../../../../../../lib/synthetic-auth";
import type { OrganizationSkipWire } from "../../../../../../lib/contracts/tenancy";
import {
  AccountMemberRow,
  ScopeRow,
  TenantRow,
  type AccountMember,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Organization roles LAYERED on per-academy grants (BL 2.12). An organization member reaches
 * the academies `academiesInReach` names; in each, they get the academy membership (identity)
 * and the organization's grant (iam.syncOrganizationGrant: the matching role on the root,
 * tagged with the organization). Out of reach, the organization's grants are revoked. Grants
 * the academy gave directly are never touched, and RLS stays per academy: every call here is
 * bound by AuthData built for ONE academy (the acting user's id), never a cross-tenant query.
 *
 * Applying is best-effort per academy: an academy whose plan has no staff login left is
 * reported back (`skipped`) with the reason, the others still apply.
 */

/** AuthData bound to one academy for the acting user — server-built, never from input. */
export function actingIn(actor: AuthData, tenantId: string): AuthData {
  const a = authAs({ tenantID: tenantId, userID: actor.userID, name: actor.displayName });
  a.personID = actor.personID;
  return a;
}

/** An academy's root path (audit entries of organization changes sit on the academy root). */
export async function rootPathOf(tenantId: string): Promise<string> {
  const root = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(ScopeRow, { parentId: null }, { fields: ["path"] }),
  );
  return root?.path ?? "root";
}

/** The academies (`ten_…`) of an organization, by name. */
export async function organizationAcademyIds(accountId: string): Promise<string[]> {
  return withGlobal(await getOrm(), async (em) =>
    (
      await em.find(
        TenantRow,
        { accountId: accountId as never },
        { orderBy: { name: "asc" }, fields: ["id"] },
      )
    ).map((t) => t.id as string),
  );
}

const SKIPPABLE = new Set<string>([ErrCode.FailedPrecondition, ErrCode.ResourceExhausted]);

/** Give or take the organization's access in one academy. Returns a skip reason, or null. */
async function syncOne(
  actor: AuthData,
  accountId: string,
  userId: string,
  tenantId: string,
  role: OrgRole | null,
): Promise<string | null> {
  const authData = actingIn(actor, tenantId);
  try {
    if (role) await identity.addMembership({ userId, tenantId, personas: [] });
    await iam.syncOrganizationGrant(
      { subjectUserId: userId, accountId, role: role ? orgIamRole(role) : null },
      { authData },
    );
    return null;
  } catch (e) {
    if (role && e instanceof APIError && SKIPPABLE.has(e.code)) return e.message;
    throw e;
  }
}

/**
 * Bring a member's access in line with their organization role across every academy of the
 * organization. `reach` null = the member was removed: their organization grants go everywhere.
 */
export async function applyMemberAccess(
  actor: AuthData,
  accountId: string,
  userId: string,
  reach: OrgReach | null,
): Promise<OrganizationSkipWire[]> {
  const all = await organizationAcademyIds(accountId);
  const inReach = new Set(reach ? academiesInReach(reach, all) : []);
  const skipped: OrganizationSkipWire[] = [];
  for (const tenantId of all) {
    const reason = await syncOne(
      actor,
      accountId,
      userId,
      tenantId,
      reach && inReach.has(tenantId) ? reach.role : null,
    );
    if (reason) skipped.push({ tenantId, reason });
  }
  return skipped;
}

/** The members of an organization. */
export async function organizationMembers(accountId: string): Promise<AccountMember[]> {
  return withGlobal(await getOrm(), (em) =>
    em.find(AccountMemberRow, { accountId: accountId as never }, { orderBy: { createdAt: "asc" } }),
  );
}

/**
 * A new academy of an organization (created in it, or moved into it): every member whose role
 * reaches every academy gets the organization's access there. The creator, when their reach is a
 * chosen list, gets the new academy added to it so they can open what they created.
 */
export async function applyNewAcademyAccess(
  actor: AuthData,
  accountId: string,
  tenantId: string,
  opts: { creator?: boolean } = { creator: true },
): Promise<OrganizationSkipWire[]> {
  const orm = await getOrm();
  if (opts.creator !== false)
    await withGlobal(orm, async (em) => {
      const me = await em.findOne(AccountMemberRow, {
        accountId: accountId as never,
        userId: actor.userID,
      });
      if (me && me.academyIds !== null && me.academyIds !== undefined) {
        me.academyIds = [...new Set([...me.academyIds, tenantId])];
        me.updatedAt = new Date();
        await em.flush();
      }
    });
  const skipped: OrganizationSkipWire[] = [];
  for (const m of await organizationMembers(accountId)) {
    const reach: OrgReach = { role: m.role as OrgRole, academyIds: m.academyIds ?? null };
    if (!academiesInReach(reach, [tenantId]).length) continue;
    const reason = await syncOne(actor, accountId, m.userId, tenantId, reach.role);
    if (reason) {
      warn("organization access skipped on a new academy", { tenantId, reason });
      skipped.push({ tenantId, reason });
    }
  }
  return skipped;
}

/** Take every organization grant of `accountId` away in one academy (it left the organization). */
export async function revokeAcademyAccess(
  actor: AuthData,
  accountId: string,
  tenantId: string,
  members: readonly AccountMember[],
): Promise<void> {
  for (const m of members) await syncOne(actor, accountId, m.userId, tenantId, null);
}
