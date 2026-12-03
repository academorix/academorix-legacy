import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { createAuthorityInvitation } from "../actions/authority-members.action";
import { db } from "../../../database/database";

/*
 * ACA-4044 (CTO ruling, 3 Dec; found by gatefix g13, ACA-3067): removing an official cancels, in the
 * same transaction, every pending invitation of the authority they SENT and every one ADDRESSED to
 * them. A removed administrator could otherwise rejoin with an invitation they sent to their own
 * address before the removal. Each cancellation is a security event with ids and the reason word
 * only. Re-inviting the removed person needs a current administrator (rank-bounded, ACA-878), and
 * another authority's administrator can't remove (or cancel for) this authority's official.
 */

const password = randomBytes(18).toString("base64url");
const ALL = { allReach: true, officeIds: [], areaIds: [], sports: null };

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | undefined }> {
  let refused: unknown;
  try {
    await p;
  } catch (e) {
    refused = e;
  }
  if (typeof refused !== "object" || refused === null) throw new Error("expected a refusal");
  const code = "code" in refused && typeof refused.code === "string" ? refused.code : "none";
  return { code, stable: stableCodeIn("details" in refused ? refused.details : undefined) };
}

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.gov`;
  const user = await identity.createUser({
    email,
    name: `${tag} Official`,
    password,
    givenName: tag,
    familyName: "Official",
    verified: true,
  });
  return { email, userId: user.userId };
}

describe("removing an official cancels their pending invitations (ACA-4044)", () => {
  let operatorId: string;
  let authorityId: string;
  let otherAuthorityId: string;
  let chair: Awaited<ReturnType<typeof person>>;
  let rogue: Awaited<ReturnType<typeof person>>;
  let outsider: Awaited<ReturnType<typeof person>>;
  let analyst: Awaited<ReturnType<typeof person>>;
  let otherChair: Awaited<ReturnType<typeof person>>;

  /** The AuthData the authHandler builds for an official of `authority` (tests only). */
  const officialAuth = (
    userId: string,
    role: string,
    admin: boolean,
    authority = authorityId,
  ): AuthData => ({
    userID: userId,
    personID: null,
    method: "bearer",
    sessionRef: null,
    tenantID: null,
    activeScopePath: null,
    grants: [],
    grantedPaths: [],
    permissions: [],
    grantsVersion: 0,
    principal: "authority",
    authority: {
      authorityID: authority,
      role,
      admin,
      allReach: true,
      officeIDs: [],
      areaIDs: [],
      sports: null,
    },
    realm: { kind: "authority", id: authority },
    secondFactorAt: null,
  });

  const join = (authority: string, userId: string, role: string, admin: boolean) => db.exec`
      INSERT INTO authority_members (authority_id, user_id, role, is_admin, all_reach, office_ids,
        area_ids, status, source, status_by)
      VALUES (${fromPublicId("authority", authority)}, ${userId}, ${role}, ${admin}, true,
        '{}'::text[], '{}'::text[], 'active', 'invite', 'admin')`;

  const isMember = async (authority: string, userId: string) =>
    (await db.queryRow<{ one: number }>`
      SELECT 1 AS one FROM authority_members
      WHERE authority_id = ${fromPublicId("authority", authority)} AND user_id = ${userId}`) !==
    null;

  const invitationRow = (id: string) =>
    db.queryRow<{
      used_at: Date | null;
      cancelled_at: Date | null;
      cancelled_reason: string | null;
    }>`
      SELECT used_at, cancelled_at, cancelled_reason FROM authority_invitations
      WHERE id = ${fromPublicId("authorityInvitation", id)}`;

  const invite = (
    email: string,
    sender: { userId: string },
    admin = false,
    authority = authorityId,
  ) =>
    createAuthorityInvitation(
      authority,
      { email, role: "analyst", admin, reach: ALL },
      { userId: sender.userId, name: "Sender" },
    );

  const newAuthority = async (tag: string) =>
    (
      await tenancy.createAuthority({
        operatorId,
        slug: testSlug(tag),
        shortName: tag.toUpperCase().slice(0, 6),
        name: { en: `${tag} Test Authority` },
      })
    ).id;

  beforeAll(async () => {
    operatorId = (
      await identity.createUser({
        email: `${testSlug("op")}@example.test`,
        name: "Operator",
        password: null,
        givenName: "Op",
        familyName: "Erator",
        verified: true,
      })
    ).userId;
    authorityId = await newAuthority("cancel");
    otherAuthorityId = await newAuthority("other");
    chair = await person("chair");
    rogue = await person("rogue");
    outsider = await person("outsider");
    analyst = await person("analyst");
    otherChair = await person("otherchair");
    await join(authorityId, chair.userId, "chairman", true);
    await join(authorityId, rogue.userId, "head_of_licensing", true);
    await join(authorityId, analyst.userId, "analyst", false);
    await join(otherAuthorityId, otherChair.userId, "chairman", true);
  });

  it("a removed admin's self-sent invitation is cancelled with the removal and refused after it", async () => {
    // Before the removal: the rogue admin sends an invitation to their own address, and one to
    // someone else; another admin has an invitation out to the rogue's address too.
    const selfSent = await invite(rogue.email, rogue, true);
    const toOther = await invite(outsider.email, rogue, true);
    const toRogue = await invite(rogue.email, chair);
    // An unrelated invitation (sent by the chair to someone else) is left alone.
    const unrelated = await invite(outsider.email, chair);

    const r = await identity.removeAuthorityMember(
      { userId: rogue.userId },
      { authData: officialAuth(chair.userId, "chairman", true) },
    );
    expect(r.removed).toBe(true);
    expect(await isMember(authorityId, rogue.userId)).toBe(false);

    for (const inv of [selfSent, toOther, toRogue]) {
      const row = await invitationRow(inv.id);
      expect(row?.cancelled_at, inv.id).not.toBeNull();
      expect(row?.cancelled_reason, inv.id).toBe("member_removed");
      expect(row?.used_at, inv.id).toBeNull();
      // The lookup says nothing more about a cancelled invitation.
      expect((await identity.authorityInvitation({ token: inv.token })).state).toBe("unknown");
    }
    expect((await invitationRow(unrelated.id))?.cancelled_at).toBeNull();
    expect((await identity.authorityInvitation({ token: unrelated.token })).state).toBe("open");

    // The self-sent invitation can't bring the removed admin back.
    const rogueAsPerson = authAs({ tenantID: null, userID: rogue.userId });
    for (const inv of [selfSent, toRogue])
      expect(
        await refusal(
          identity.acceptAuthorityInvitation({ token: inv.token }, { authData: rogueAsPerson }),
        ),
        inv.id,
      ).toEqual({ code: "failed_precondition", stable: "identity_authority_invitation_unusable" });
    expect(await isMember(authorityId, rogue.userId)).toBe(false);

    // The invitation the removed admin sent to someone else is dead too.
    const outsiderAsPerson = authAs({ tenantID: null, userID: outsider.userId });
    expect(
      await refusal(
        identity.acceptAuthorityInvitation(
          { token: toOther.token },
          { authData: outsiderAsPerson },
        ),
      ),
    ).toEqual({ code: "failed_precondition", stable: "identity_authority_invitation_unusable" });
    expect(await isMember(authorityId, outsider.userId)).toBe(false);
  });

  it("each cancellation is a security event with ids and the reason word only", async () => {
    const rows = await db.queryAll<{ details: Record<string, unknown>; subject_id: string | null }>`
      SELECT details, subject_id FROM security_events
      WHERE action = 'authority.invitation.cancelled' AND realm_kind = 'authority'
        AND realm_id = ${authorityId}`;
    expect(rows.length).toBe(3);
    for (const r of rows) {
      expect(r.subject_id).toBe(rogue.userId);
      expect(Object.keys(r.details).sort()).toEqual(["invitationId", "reason"]);
      expect(r.details.reason).toBe("member_removed");
      expect(String(r.details.invitationId)).toMatch(/^aiv_/);
    }
    const removed = await db.queryRow<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE action = 'authority.member.removed' AND realm_kind = 'authority'
        AND realm_id = ${authorityId} AND subject_id = ${rogue.userId}`;
    expect(removed?.details).toEqual({ invitationsCancelled: 3 });
    // Never an address, a role or a token.
    const text = JSON.stringify(rows) + JSON.stringify(removed);
    expect(text).not.toContain("@");
    expect(text).not.toContain("analyst");
  });

  it("re-inviting the removed person needs a current administrator", async () => {
    // A current non-admin official can't invite.
    expect(
      await refusal(
        identity.inviteAuthorityMember(
          { idempotencyKey: idem(), email: rogue.email, role: "analyst", reach: ALL },
          { authData: officialAuth(analyst.userId, "analyst", false) },
        ),
      ),
    ).toEqual({ code: "permission_denied", stable: "identity_authority_admin_only" });
    // A current administrator can; the removed person joins with that one, at its role only.
    const again = await invite(rogue.email, chair);
    const r = await identity.acceptAuthorityInvitation(
      { token: again.token },
      { authData: authAs({ tenantID: null, userID: rogue.userId }) },
    );
    expect(r.authority.shortName).toBeTruthy();
    const row = await db.queryRow<{ role: string; is_admin: boolean }>`
      SELECT role, is_admin FROM authority_members
      WHERE authority_id = ${fromPublicId("authority", authorityId)} AND user_id = ${rogue.userId}`;
    expect(row).toEqual({ role: "analyst", is_admin: false });
  });

  it("a retried accept after the removal is refused, never a success that joined nothing", async () => {
    const inv = await invite(outsider.email, chair);
    const outsiderAsPerson = authAs({ tenantID: null, userID: outsider.userId });
    await identity.acceptAuthorityInvitation({ token: inv.token }, { authData: outsiderAsPerson });
    expect(await isMember(authorityId, outsider.userId)).toBe(true);
    await identity.removeAuthorityMember(
      { userId: outsider.userId },
      { authData: officialAuth(chair.userId, "chairman", true) },
    );
    expect(
      await refusal(
        identity.acceptAuthorityInvitation({ token: inv.token }, { authData: outsiderAsPerson }),
      ),
    ).toEqual({ code: "failed_precondition", stable: "identity_authority_invitation_unusable" });
    expect(await isMember(authorityId, outsider.userId)).toBe(false);
  });

  it("isolation: another authority's administrator gets not_found and cancels nothing", async () => {
    const pending = await invite(`${testSlug("x")}@example.gov`, analyst);
    expect(
      await refusal(
        identity.removeAuthorityMember(
          { userId: analyst.userId },
          { authData: officialAuth(otherChair.userId, "chairman", true, otherAuthorityId) },
        ),
      ),
    ).toEqual({ code: "not_found", stable: "identity_authority_member_not_found" });
    expect(await isMember(authorityId, analyst.userId)).toBe(true);
    expect((await invitationRow(pending.id))?.cancelled_at).toBeNull();
    // And an official unknown to the caller's own authority is not_found too.
    expect(
      await refusal(
        identity.removeAuthorityMember(
          { userId: outsider.userId },
          { authData: officialAuth(chair.userId, "chairman", true) },
        ),
      ),
    ).toEqual({ code: "not_found", stable: "identity_authority_member_not_found" });
  });
});
