import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, onboarding, settings, tenancy } from "~encore/clients";

// Test-only: the verification link is a Better Auth call (raw `/auth/*`, no typed client).
import { getAuth } from "../identity/better-auth";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { devInviteToken, VERIFIED_IDENTITY_REQUIRED } from "./invites";
import { getOrm } from "./orm";
import { onInviteeVerified } from "./subscriptions";

/** The token of the verification email identity's dev outbox holds for `email`. */
/** Prove an invited address (the invite created the account unverified): the verification link. */
const verifyAccount = async (userId: string, email: string) => {
  await identity.opsResendVerification({ userId });
  await getAuth().api.verifyEmail({ query: { token: await verifyToken(email) } });
};

const verifyToken = async (email: string) => {
  const { entry } = await identity.signupOutbox({ email });
  return new URL(entry!.url).searchParams.get("token")!;
};

/*
 * Staff invites: owner invites → the invitee (matching email) accepts → membership, role grant
 * on the team, staff record; revoke; the plan's staff-login room counts open invites; another
 * academy sees none of them (RLS + not_found).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string, plan: string, businessType = "academy") {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType,
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const ownerUser = await identity.createUser({
    email: `${testSlug(`${tag}o`)}@example.test`,
    name: "Olivia Owner",
    password: null,
    givenName: "Olivia",
    familyName: "Owner",
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: ownerUser.userId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  await tenancy.setAcademyPlan({ plan, source: "self_serve" }, { authData: owner });
  await iam.grantFounder({ authData: owner });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let teamId: string;

beforeAll(async () => {
  A = await academy("inv", "pro");
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Main" },
    { authData: A.owner },
  );
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U12" },
    { authData: A.owner },
  );
  teamId = node.id.replace(/^scp_/, "tea_");
});

describe("staff invites", () => {
  it("only offers the business type's roles: a gym cannot invite a head coach (row 2.49)", async () => {
    const G = await academy("invgym", "pro", "gym");
    const invite = (role: string) =>
      iam.createStaffInvite(
        { idempotencyKey: idem(), email: `${testSlug(role)}@example.test`, role },
        { authData: G.owner },
      );
    expect(await code(invite("head_coach"))).toBe("invalid_argument");
    expect(await code(invite("coach"))).toBe("ok");
  });

  it("invites admin, branch manager and finance academy-wide; medical stays restricted (J5)", async () => {
    const R = await academy("invroles", "pro");
    const invite = (role: string) =>
      iam.createStaffInvite(
        { idempotencyKey: idem(), email: `${testSlug(role)}@example.test`, role },
        { authData: R.owner },
      );
    for (const role of ["admin", "finance"]) {
      const inv = await invite(role);
      expect(inv).toMatchObject({ role, status: "pending", scopeIds: [R.rootScopeId] });
    }
    // A branch manager is held on a branch, never academy-wide: a node is required; the root and
    // another academy's node answer not_found.
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: R.rootScopeId, name: "North" },
      { authData: R.owner },
    );
    const inviteBm = (scopeId?: string) =>
      iam.createStaffInvite(
        {
          idempotencyKey: idem(),
          email: `${testSlug("bm")}@example.test`,
          role: "branch_manager",
          ...(scopeId ? { scopeId } : {}),
        },
        { authData: R.owner },
      );
    expect(await code(inviteBm())).toBe("invalid_argument");
    expect(await code(inviteBm(R.rootScopeId))).toBe("not_found");
    expect(await code(inviteBm(A.rootScopeId))).toBe("not_found");
    expect(await inviteBm(branch.id)).toMatchObject({
      role: "branch_manager",
      status: "pending",
      scopeIds: [branch.id],
    });
    // Only an owner / admin (`iam.grants.manage`) invites an admin.
    const bm = authAs({ tenantID: R.tenantId, grants: [grant("branch_manager", R.rootPath)] });
    expect(
      await code(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email: `${testSlug("adm2")}@example.test`, role: "admin" },
          { authData: bm },
        ),
      ),
    ).toBe("permission_denied");
    // Medical staff hold restricted permissions that an owner doesn't hold: no escalation.
    expect(await code(invite("medical"))).toBe("permission_denied");
    expect(await code(invite("viewer"))).toBe("invalid_argument");
    // The same rule shapes the CSV import: the medical row is reported, the others pass.
    const file = [
      "email,name,role",
      ...["admin", "finance", "medical"].map(
        (r) => `${testSlug(`csv${r}`)}@example.test,Sam Person,${r}`,
      ),
    ].join("\n");
    const dry = await iam.importStaffInvites(
      { idempotencyKey: idem(), csv: file, dryRun: true },
      { authData: R.owner },
    );
    expect(dry).toMatchObject({ total: 3, valid: 2, invalid: 1 });
  });

  it("invite → accept gives the membership, the team grant and a staff record", async () => {
    const email = `${testSlug("coach")}@example.test`;
    const inv = await iam.createStaffInvite(
      { idempotencyKey: idem(), email, name: "Daniel Coach", role: "coach", teamIds: [teamId] },
      { authData: A.owner },
    );
    expect(inv).toMatchObject({ status: "pending", role: "coach", invitedByName: "Olivia Owner" });
    const token = devInviteToken(email)!;
    expect(token).toBeTruthy();
    // Mail framing: the invite's academy only for the address it was sent to.
    expect((await iam.inviteAcademy({ token })).tenantId).toBe(A.tenantId);
    expect((await iam.inviteAcademy({ token, email: email.toUpperCase() })).tenantId).toBe(
      A.tenantId,
    );
    expect((await iam.inviteAcademy({ token, email: "someone-else@example.test" })).tenantId).toBe(
      null,
    );

    // Invite-only sign-up: the invite created the account (passwordless, unverified, no email
    // of its own); the invitee proves the address by the link they sign in with.
    expect((await identity.signupOutbox({ email })).entry).toBeNull();
    const invitee = await identity.createUser({
      email,
      name: "Daniel Coach",
      password: null,
      givenName: "Daniel",
      familyName: "Coach",
    });
    expect((await identity.userDirectory({ userIds: [invitee.userId] })).users[0]).toMatchObject({
      emailVerified: false,
    });
    await verifyAccount(invitee.userId, email);
    const stranger = await identity.createUser({
      email: `${testSlug("x")}@example.test`,
      name: "Someone Else",
      password: null,
      givenName: "Someone",
      familyName: "Else",
    });
    // Another account can't use the link.
    expect(
      await code(
        iam.acceptStaffInvite(
          { idempotencyKey: idem(), token },
          { authData: authAs({ tenantID: null, userID: stranger.userId }) },
        ),
      ),
    ).toBe("not_found");

    const r = await iam.acceptStaffInvite(
      { idempotencyKey: idem(), token },
      { authData: authAs({ tenantID: null, userID: invitee.userId, name: "Daniel Coach" }) },
    );
    expect(r).toEqual({ tenantId: A.tenantId, role: "coach", active: true });
    const grants = await iam.listGrants({ subjectUserId: invitee.userId }, { authData: A.owner });
    expect(grants.items.map((g) => g.role)).toEqual(["coach"]);
    const staff = await tenancy.adminStaff({ authData: A.owner });
    expect(staff.staff.map((s) => s.staff.displayName)).toContain("Daniel Coach");
    // Their personal onboarding run exists, so the console opens it on first entry.
    const ob = await onboarding.onboardingSummary({
      authData: authAs({ tenantID: A.tenantId, userID: invitee.userId }),
    });
    expect(ob.personal.runId).not.toBeNull();
    expect(ob.personal.autoOpen).toBe(true);
    // Spent.
    expect(
      await code(
        iam.acceptStaffInvite(
          { idempotencyKey: idem(), token },
          { authData: authAs({ tenantID: null, userID: invitee.userId }) },
        ),
      ),
    ).toBe("not_found");
    const list = await iam.staffInvites({ authData: A.owner });
    expect(list.invites.find((x) => x.id === inv.id)?.status).toBe("accepted");
  });

  it("a brand-new, unverified invitee accepts; verifying the email activates the membership", async () => {
    const email = `${testSlug("newbie")}@example.test`;
    await iam.createStaffInvite(
      { idempotencyKey: idem(), email, name: "Nadia New", role: "coach", teamIds: [teamId] },
      { authData: A.owner },
    );
    const token = devInviteToken(email)!;
    // The invite created the account; its address isn't proven yet.
    const invitee = await identity.createUser({
      email,
      name: "Nadia New",
      password: null,
      givenName: "Nadia",
      familyName: "New",
      verified: false,
    });
    const me = authAs({ tenantID: null, userID: invitee.userId, name: "Nadia New" });
    const memberships = async () =>
      (await identity.myMemberships({ authData: me })).memberships.map((m) => m.tenantId);

    const r = await iam.acceptStaffInvite({ idempotencyKey: idem(), token }, { authData: me });
    expect(r).toEqual({ tenantId: A.tenantId, role: "coach", active: false });
    // Spent, granted, but inert: no academy until the address is proven (spec 4.1).
    expect(await memberships()).toEqual([]);
    const grants = await iam.listGrants({ subjectUserId: invitee.userId }, { authData: A.owner });
    expect(grants.items.map((g) => g.role)).toEqual(["coach"]);
    expect(
      (await iam.staffInvites({ authData: A.owner })).invites.find((x) => x.email === email)
        ?.status,
    ).toBe("accepted");

    // The verification link: Better Auth's hook publishes email-verified; iam activates.
    await identity.opsResendVerification({ userId: invitee.userId });
    await getAuth().api.verifyEmail({
      query: { token: await verifyToken(email) },
    });
    await expect.poll(memberships, { timeout: 10_000 }).toEqual([A.tenantId]);
    // An unrelated event for that user in another academy changes nothing.
    await onInviteeVerified({
      version: 1,
      dedupeKey: "x",
      userId: invitee.userId,
      tenantId: newPublicId("tenant"),
      occurredAt: new Date().toISOString(),
    });
  });

  it("revoke; a coach can't invite; front desk needs no team", async () => {
    const inv = await iam.createStaffInvite(
      {
        idempotencyKey: idem(),
        email: `${testSlug("desk")}@example.test`,
        name: "Hessa Desk",
        role: "front_desk",
      },
      { authData: A.owner },
    );
    const r = await iam.revokeStaffInvite(
      { idempotencyKey: idem(), inviteId: inv.id },
      { authData: A.owner },
    );
    expect(r.status).toBe("revoked");
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(
      await code(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email: "a@b.test", name: "Ab", role: "front_desk" },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("onboarding invite: no name and no team — the local part stands in, scoped academy-wide", async () => {
    const email = `${testSlug("noname")}@example.test`;
    const inv = await iam.createStaffInvite(
      { idempotencyKey: idem(), email, role: "coach" },
      { authData: A.owner },
    );
    expect(inv.name).toBe(email.split("@")[0]);
    expect(inv.role).toBe("coach");
    expect(
      await code(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email: `x${email}`, name: "A", role: "coach" },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("Starter plan: owner + four pending invites fill its 5 logins (D24) — a fifth invite is refused", async () => {
    const F = await academy("invf", "starter");
    for (const n of ["one", "two", "three", "four"])
      await iam.createStaffInvite(
        {
          idempotencyKey: idem(),
          email: `${testSlug(n)}@example.test`,
          name: "Starter Desk",
          role: "front_desk",
        },
        { authData: F.owner },
      );
    const e = await iam
      .createStaffInvite(
        {
          idempotencyKey: idem(),
          email: `${testSlug("f")}@example.test`,
          name: "Fifth Desk",
          role: "front_desk",
        },
        { authData: F.owner },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
  });

  it("16.6: an academy requiring a verified identity refuses an unverified invitee; the invite stays pending", async () => {
    const V = await academy("invv", "pro");
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "security.staff.requireVerifiedIdentity",
        value: true,
      },
      { authData: V.owner },
    );
    const email = `${testSlug("unverified")}@example.test`;
    await iam.createStaffInvite(
      { idempotencyKey: idem(), email, name: "Una Verified", role: "front_desk" },
      { authData: V.owner },
    );
    const token = devInviteToken(email)!;
    const invitee = await identity.createUser({
      email,
      name: "Una Verified",
      password: null,
      givenName: "Una",
      familyName: "Verified",
    });
    await verifyAccount(invitee.userId, email);
    const e = await iam
      .acceptStaffInvite(
        { idempotencyKey: idem(), token },
        { authData: authAs({ tenantID: null, userID: invitee.userId }) },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: VERIFIED_IDENTITY_REQUIRED });
    expect(
      (await iam.staffInvites({ authData: V.owner })).invites.find((x) => x.email === email)
        ?.status,
    ).toBe("pending");
  });

  it("isolation: another academy sees none of A's invites; RLS fail-closed", async () => {
    const B = await academy("invb", "pro");
    expect((await iam.staffInvites({ authData: B.owner })).invites).toEqual([]);
    const a = await iam.staffInvites({ authData: A.owner });
    expect(
      await code(
        iam.revokeStaffInvite(
          { idempotencyKey: idem(), inviteId: a.invites[0]!.id },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute(`SELECT count(*)::int AS n FROM staff_invites`);
    expect(rows[0]?.n).toBe(0);
    const inB = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM staff_invites`),
    );
    expect(inB[0]?.n).toBe(0);
  });
});
