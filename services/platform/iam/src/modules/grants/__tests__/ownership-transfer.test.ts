import { fromPublicId, withTenant } from "@academorix/db";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, grant, idem, outcomeOf, testSlug } from "../../../../../service-kit/testing";
import { completeStepUp } from "../../../../../../id/identity/src/__tests__/step-up/testing";
import { getOrm } from "../../../database/orm";
import { ownershipGate } from "../actions/ownership-transfer";

/*
 * ACA-2774: an academy's ownership transfer through the real endpoints (Encore; written on the box,
 * run in CI). Offer, accept, decline, cancel and a lapsed offer; the refusals (not the owner, a
 * non-admin as a guest always is, an unverified address, yourself, a second offer, a stranger or
 * the offerer accepting, no fresh strong step-up, a replay); the owner role guarded on the ordinary
 * grant paths (only an owner, a person with a fresh strong step-up, and the owners told); deletion
 * after the handover; and isolation between academies.
 *
 * ACA-3565 (CTO option (a), 3 Dec): with `security.stepUpPolicy` on, an offer, an accept and an
 * owner grant are the always-asked `ownershipTransfer` act, which claims the proof identity's
 * step-up ledger holds. The acts that pass confirm for real (`confirmed`: identity's shared
 * `completeStepUp`); a stamped factor alone is kept only where the refusal comes first.
 */

const identityDb = SQLDatabase.named("identity");

/** A minute ago, as a second factor's proof time. */
const aMinuteAgo = () => new Date(Date.now() - 60_000).toISOString();

/**
 * The caller's AuthData stamped as having proved an authenticator app a minute ago, with no proof
 * in identity's step-up ledger: only for refusals that come before the ledger (a support session,
 * a caller refused before any step-up is asked).
 */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: aMinuteAgo(),
});

/**
 * A real "Confirm it's you" (ACA-3565): the member's own session, an authenticator app and
 * `POST /identity/me/step-up`, so identity's ledger holds the proof the always-asked act claims
 * (identity's shared test helper, __tests__/step-up/testing.ts). Each call is a new confirmation.
 */
const confirmed = (a: AuthData): Promise<AuthData> => completeStepUp(a);

/**
 * A real sign-in: the authHandler always sets the session's id. The server-built AuthData `authAs`
 * makes has none (a seed's or a test world's), which the owner-role grant paths let through.
 */
const session = (a: AuthData): AuthData => ({ ...a, sessionRef: "ses_owner_change_test" });

/** A support session acting as the member. */
const SUPPORT: NonNullable<AuthData["actingFor"]> = {
  operatorUserID: "usr_operator",
  grantID: "sag_test",
  grantScope: "academy",
  sessionID: "ims_test",
  special: false,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

/** The account has an authenticator app turned on (identity `secondFactorEnrolled` answers yes). */
async function enrol(userId: string): Promise<void> {
  await identityDb.exec`UPDATE "user" SET "twoFactorEnabled" = true
    WHERE id = ${fromPublicId("user", userId)}`;
}

/** The security events on the person's own account (identity), newest first. */
async function securityActions(userId: string): Promise<string[]> {
  const { events } = await identity.mySecurityEvents(
    {},
    { authData: authAs({ tenantID: null, userID: userId }) },
  );
  return events.map((e) => e.action);
}

async function person(label: string, verified = true) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: `${label} Saleh`,
    password: null,
    givenName: label,
    familyName: "Saleh",
    verified,
  });
  return u.userId;
}

/** A founded academy: the founder owns it directly (iam grantFounder through sign-up). */
async function academy(tag: string) {
  const founderId = await person(`${tag}-owner`);
  const founderAuth = authAs({ tenantID: null, userID: founderId, name: `${tag} owner` });
  const t = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: `own-${testSlug(tag)}`,
    },
    { authData: founderAuth },
  );
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: t.tenantId }) });
  const as = (userId: string, role: string | null) =>
    authAs({
      tenantID: t.tenantId,
      userID: userId,
      name: "Member",
      grants: role ? [grant(role, root.path)] : [],
    });
  const owner = as(founderId, "owner");
  /** A staff member with `role` over the whole academy. */
  const staff = async (label: string, role: string, verified = true) => {
    const userId = await person(`${tag}-${label}`, verified);
    await identity.addMembership({
      userId,
      tenantId: t.tenantId,
      personas: [],
      requireVerified: false,
    });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: root.id },
      { authData: owner },
    );
    return { userId, auth: as(userId, role) };
  };
  const owners = async () =>
    (await iam.rootOwners({ authData: authAs({ tenantID: t.tenantId }) })).userIds;
  const rolesOf = async (userId: string) =>
    (await iam.resolve({ userID: userId, tenantID: t.tenantId })).grants
      .map((x) => x.role ?? x.permission)
      .sort();
  return { tenantId: t.tenantId, root, founderId, owner, as, staff, owners, rolesOf };
}

describe("academy ownership transfer", () => {
  let A: Awaited<ReturnType<typeof academy>>;

  beforeAll(async () => {
    ownershipGate.flag = async () => true;
    A = await academy("a");
  });

  it("offer, then accept: the admin owns it, the old owner keeps admin, billing contacts move", async () => {
    const admin = await A.staff("heir", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    expect(offer).toMatchObject({ of: "academy", status: "pending", viewer: "offerer" });
    expect(Date.parse(offer.expiresAt) - Date.parse(offer.createdAt)).toBe(7 * 86_400_000);
    // Until it is accepted nothing changes.
    expect(await A.owners()).toEqual([A.founderId]);
    const seen = await iam.ownershipView({ authData: admin.auth });
    expect(seen.transfer).toMatchObject({ id: offer.id, viewer: "recipient" });

    const done = await iam.acceptOwnership(
      { idempotencyKey: idem(), id: offer.id },
      { authData: await confirmed(admin.auth) },
    );
    expect(done.status).toBe("accepted");
    expect(await A.owners()).toEqual([admin.userId]);
    expect(await A.rolesOf(A.founderId)).toEqual(["admin"]);
    const billing = await iam.permissionHolders(
      { permission: "settings.billing.manage" },
      { authData: authAs({ tenantID: A.tenantId }) },
    );
    const holders = billing.holders.map((h) => h.userId);
    expect(holders).toContain(admin.userId);
    expect(holders).not.toContain(A.founderId);

    // The new owner may hand it back; the old owner now deletes nothing until then.
    const back = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: A.founderId },
      { authData: await confirmed(A.as(admin.userId, "owner")) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: back.id },
      { authData: await confirmed(A.as(A.founderId, "admin")) },
    );
    expect(await A.owners()).toEqual([A.founderId]);
  });

  it("leave: the old owner's direct roles all go", async () => {
    const B = await academy("leave");
    const admin = await B.staff("heir", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId, afterwards: "leave" },
      { authData: await confirmed(B.owner) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: offer.id },
      { authData: await confirmed(admin.auth) },
    );
    expect(await B.owners()).toEqual([admin.userId]);
    expect(await B.rolesOf(B.founderId)).toEqual([]);
  });

  it("decline and cancel change nothing", async () => {
    const admin = await A.staff("maybe", "admin");
    const one = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    const declined = await iam.declineOwnership(
      { idempotencyKey: idem(), id: one.id },
      { authData: admin.auth },
    );
    expect(declined.status).toBe("declined");
    const two = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    const cancelled = await iam.cancelOwnership(
      { idempotencyKey: idem(), id: two.id },
      { authData: A.owner },
    );
    expect(cancelled.status).toBe("cancelled");
    expect(
      await outcomeOf(
        iam.acceptOwnership(
          { idempotencyKey: idem(), id: two.id },
          { authData: await confirmed(admin.auth) },
        ),
      ),
    ).toBe("iam_ownership_transfer_closed");
    expect(await A.owners()).toEqual([A.founderId]);
  });

  it("a lapsed offer can't be accepted, and frees the academy for a new one", async () => {
    const admin = await A.staff("late", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    // Eight days on (the offer's own expiry moved into the past).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE ownership_transfers SET created_at = now() - interval '8 days',
                expires_at = now() - interval '1 day' WHERE id = ?::uuid`,
        [fromPublicId("ownershipTransfer", offer.id)],
      ),
    );
    expect((await iam.ownershipView({ authData: admin.auth })).transfer).toBeNull();
    expect(
      await outcomeOf(
        iam.acceptOwnership(
          { idempotencyKey: idem(), id: offer.id },
          { authData: await confirmed(admin.auth) },
        ),
      ),
    ).toBe("iam_ownership_transfer_expired");
    const again = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    expect(again.status).toBe("pending");
    await iam.cancelOwnership({ idempotencyKey: idem(), id: again.id }, { authData: A.owner });
  });

  it("refuses who may not offer and who may not receive", async () => {
    const admin = await A.staff("adm", "admin");
    const coach = await A.staff("coach", "head_coach");
    const manager = await A.staff("guest", "branch_manager");
    const unverified = await A.staff("unver", "admin", false);
    const offer = async (to: string, by?: AuthData) =>
      outcomeOf(
        iam.offerOwnership(
          { idempotencyKey: idem(), toUserId: to },
          { authData: by ?? (await confirmed(A.owner)) },
        ),
      );
    // An admin can't hand over what they don't own (the owner-only permission comes first).
    expect(await offer(coach.userId, fresh(admin.auth))).toBe("missing_permission");
    // Only an admin receives it: a coach, and a branch manager (all a guest may be), are refused.
    expect(await offer(coach.userId)).toBe("iam_ownership_recipient_not_admin");
    expect(await offer(manager.userId)).toBe("iam_ownership_recipient_not_admin");
    expect(await offer(unverified.userId)).toBe("iam_ownership_recipient_unverified");
    expect(await offer(A.founderId)).toBe("iam_ownership_self");
    expect(await offer(await person("stranger"))).toBe("iam_ownership_recipient_not_found");
    // No fresh strong step-up: refused, and a founder with no authenticator or passkey yet is told
    // to turn one on; the emailed code never counts. (A's founder turned an app on to confirm the
    // offers above, so this is a founder who never did: academy E's.)
    const E = await academy("noapp");
    const heirE = await E.staff("adm", "admin");
    const offerE = (by: AuthData) =>
      outcomeOf(
        iam.offerOwnership({ idempotencyKey: idem(), toUserId: heirE.userId }, { authData: by }),
      );
    expect(await offerE(E.owner)).toBe("step_up_authenticator_required");
    expect(
      await offerE({
        ...E.owner,
        secondFactor: "email_code",
        secondFactorAt: aMinuteAgo(),
      }),
    ).toBe("step_up_authenticator_required");
    // Never inside a support session.
    expect(await offer(admin.userId, { ...fresh(A.owner), actingFor: SUPPORT })).toBe(
      "iam_ownership_person_only",
    );
    // One open offer at a time.
    const open = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    const other = await A.staff("adm2", "admin");
    expect(await offer(other.userId)).toBe("iam_ownership_offer_pending");
    await iam.cancelOwnership({ idempotencyKey: idem(), id: open.id }, { authData: A.owner });
  });

  it("only the person offered it accepts, with a fresh strong step-up, once", async () => {
    const admin = await A.staff("only", "admin");
    const stranger = await A.staff("other", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    const accept = (by: AuthData, key = idem()) =>
      outcomeOf(iam.acceptOwnership({ idempotencyKey: key, id: offer.id }, { authData: by }));
    // The offerer can't approve their own offer; another admin can't take it.
    expect(await accept(await confirmed(A.owner))).toBe("iam_ownership_transfer_not_found");
    expect(await accept(await confirmed(stranger.auth))).toBe("iam_ownership_transfer_not_found");
    // No fresh strong step-up: told to turn a factor on, then (with one) to confirm it's them.
    expect(await accept(admin.auth)).toBe("step_up_authenticator_required");
    await enrol(admin.userId);
    expect(await accept(admin.auth)).toBe("step_up_required");
    expect(
      await accept({ ...admin.auth, secondFactor: "email_code", secondFactorAt: aMinuteAgo() }),
    ).toBe("step_up_required");
    // A stranger can't see it either.
    expect((await iam.ownershipView({ authData: stranger.auth })).transfer).toBeNull();
    const key = idem();
    expect(await accept(await confirmed(admin.auth), key)).toBe("ok");
    // A replay with the same key answers the same; a new key finds it answered.
    expect(await accept(await confirmed(admin.auth), key)).toBe("ok");
    expect(await accept(await confirmed(admin.auth))).toBe("iam_ownership_transfer_closed");
    expect(await A.owners()).toEqual([admin.userId]);
    // Hand it back for the rest of the suite.
    const back = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: A.founderId },
      { authData: await confirmed(A.as(admin.userId, "owner")) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: back.id },
      { authData: await confirmed(A.as(A.founderId, "admin")) },
    );
  });

  it("re-checks at the moment of accepting: an admin who lost the role can't accept", async () => {
    const admin = await A.staff("demoted", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    const { items } = await iam.listGrants({ subjectUserId: admin.userId }, { authData: A.owner });
    for (const x of items) await iam.revokeGrant({ id: x.id }, { authData: A.owner });
    expect(
      await outcomeOf(
        iam.acceptOwnership(
          { idempotencyKey: idem(), id: offer.id },
          { authData: await confirmed(admin.auth) },
        ),
      ),
    ).toBe("iam_ownership_recipient_ineligible");
    await iam.cancelOwnership({ idempotencyKey: idem(), id: offer.id }, { authData: A.owner });
  });

  it("guards the owner role on the ordinary grant paths", async () => {
    const admin = await A.staff("escalate", "admin");
    const give = (by: AuthData, body: { role?: string; permission?: string }, to: string) =>
      outcomeOf(
        iam.createGrant(
          { idempotencyKey: idem(), subjectUserId: to, scopeId: A.root.id, ...body },
          { authData: by },
        ),
      );
    // An admin can't make themself (or anyone) owner, nor give the owner-only permission.
    expect(await give(admin.auth, { role: "owner" }, admin.userId)).toBe(
      "iam_owner_change_needs_owner",
    );
    expect(
      await give(admin.auth, { permission: "settings.ownership.transfer" }, admin.userId),
    ).toBe("iam_owner_by_transfer_only");
    expect(await give(A.owner, { permission: "settings.ownership.transfer" }, admin.userId)).toBe(
      "iam_owner_by_transfer_only",
    );
    // An admin can't take the owner's grant away; the owner can't remove the academy's last owner.
    const { items } = await iam.listGrants({ subjectUserId: A.founderId }, { authData: A.owner });
    const ownerGrant = items.find((x) => x.role === "owner");
    expect(ownerGrant).toBeDefined();
    const id = ownerGrant ? ownerGrant.id : "";
    expect(await outcomeOf(iam.revokeGrant({ id }, { authData: admin.auth }))).toBe(
      "iam_owner_change_needs_owner",
    );
    expect(await outcomeOf(iam.revokeGrant({ id }, { authData: A.owner }))).toBe("iam_last_owner");
    // ...nor give it an end date.
    expect(
      await outcomeOf(
        iam.updateGrant(
          { idempotencyKey: idem(), id, expiresAt: "2030-01-01T00:00:00Z" },
          { authData: A.owner },
        ),
      ),
    ).toBe("iam_owner_never_ends");
    expect(await A.owners()).toEqual([A.founderId]);
  });

  it("the owner role's grant paths: a person with a fresh strong step-up, and the owners told", async () => {
    const D = await academy("coown");
    const heir = await D.staff("co", "admin");
    const give = (by: AuthData) =>
      outcomeOf(
        iam.createGrant(
          { idempotencyKey: idem(), subjectUserId: heir.userId, role: "owner", scopeId: D.root.id },
          { authData: by },
        ),
      );
    // A stolen owner session with no fresh factor can't add an owner (this owner has none to prove,
    // so is told to turn one on); the emailed code never counts; never a support session.
    expect(await give(session(D.owner))).toBe("step_up_authenticator_required");
    expect(
      await give({ ...session(D.owner), secondFactor: "email_code", secondFactorAt: aMinuteAgo() }),
    ).toBe("step_up_authenticator_required");
    expect(await give({ ...fresh(session(D.owner)), actingFor: SUPPORT })).toBe(
      "iam_ownership_person_only",
    );
    await enrol(D.founderId);
    expect(await give(session(D.owner))).toBe("step_up_required");
    // The transfer asks the same of an enrolled owner who has not just proved it.
    expect(
      await outcomeOf(
        iam.offerOwnership(
          { idempotencyKey: idem(), toUserId: heir.userId },
          { authData: session(D.owner) },
        ),
      ),
    ).toBe("step_up_required");
    expect(await D.owners()).toEqual([D.founderId]);

    // With it: a co-owner, told on their own account, and the other owner told too.
    expect(await give(await confirmed(D.owner))).toBe("ok");
    expect([...(await D.owners())].sort()).toEqual([D.founderId, heir.userId].sort());
    expect(await securityActions(heir.userId)).toContain("ownership.received");
    expect(await securityActions(D.founderId)).toContain("ownership.owners_changed");

    // Editing or removing an owner grant asks the same.
    const { items } = await iam.listGrants({ subjectUserId: heir.userId }, { authData: D.owner });
    const coGrant = items.find((x) => x.role === "owner");
    expect(coGrant).toBeDefined();
    const id = coGrant ? coGrant.id : "";
    const edit = (by: AuthData) =>
      outcomeOf(
        iam.updateGrant({ idempotencyKey: idem(), id, note: "co-owner" }, { authData: by }),
      );
    expect(await edit(session(D.owner))).toBe("step_up_required");
    expect(await edit({ ...fresh(session(D.owner)), actingFor: SUPPORT })).toBe(
      "iam_ownership_person_only",
    );
    expect(await edit(await confirmed(D.owner))).toBe("ok");
    const revoke = (by: AuthData) => outcomeOf(iam.revokeGrant({ id }, { authData: by }));
    expect(await revoke(session(D.owner))).toBe("step_up_required");
    expect(await revoke({ ...fresh(session(D.owner)), actingFor: SUPPORT })).toBe(
      "iam_ownership_person_only",
    );
    // An admin is refused before any step-up is asked.
    expect(await revoke(fresh(session(D.as(heir.userId, "admin"))))).toBe(
      "iam_owner_change_needs_owner",
    );
    expect(await D.owners()).toContain(heir.userId);
    expect(await revoke(await confirmed(D.owner))).toBe("ok");
    expect(await D.owners()).toEqual([D.founderId]);
    expect(await securityActions(heir.userId)).toContain("ownership.removed");
  });

  it("account deletion: refused for the sole owner, allowed once ownership is handed over", async () => {
    const C = await academy("del");
    const admin = await C.staff("heir", "admin");
    const founder = authAs({ tenantID: null, userID: C.founderId, name: "Founder" });
    expect(
      await outcomeOf(identity.requestDeletion({ idempotencyKey: idem() }, { authData: founder })),
    ).toBe("identity_owner_deletion_refused");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(C.owner) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: offer.id },
      { authData: await confirmed(admin.auth) },
    );
    // Still the sole owner of the organization sign-up made: hand that over too.
    const orgs = await tenancy.myOrganizations({ authData: founder });
    const org = orgs.organizations.find((o) => o.academies.some((x) => x.id === C.tenantId));
    expect(org).toBeDefined();
    const orgId = org ? org.id : "";
    expect(
      await outcomeOf(identity.requestDeletion({ idempotencyKey: idem() }, { authData: founder })),
    ).toBe("identity_owner_deletion_refused");
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: (await identity.userDirectory({ userIds: [admin.userId] })).users[0]?.email ?? "",
        name: "Heir Saleh",
        role: "admin",
        academyIds: null,
      },
      { authData: founder },
    );
    const heir = authAs({ tenantID: null, userID: admin.userId, name: "Heir" });
    const orgOffer = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: orgId, toUserId: admin.userId, afterwards: "leave" },
      { authData: await confirmed(founder) },
    );
    await tenancy.acceptOrganizationOwnership(
      { idempotencyKey: idem(), id: orgId, transferId: orgOffer.id },
      { authData: await confirmed(heir) },
    );
    expect(
      await outcomeOf(identity.requestDeletion({ idempotencyKey: idem() }, { authData: founder })),
    ).toBe("ok");
  });

  it("isolation: another academy neither sees nor decides this academy's offer", async () => {
    const B = await academy("iso");
    const admin = await A.staff("iso-heir", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: await confirmed(A.owner) },
    );
    expect((await iam.ownershipView({ authData: B.owner })).transfer).toBeNull();
    // The same person, signed in to the other academy, can't reach it by id.
    const elsewhere = B.as(admin.userId, "admin");
    expect(
      await outcomeOf(
        iam.acceptOwnership(
          { idempotencyKey: idem(), id: offer.id },
          { authData: await confirmed(elsewhere) },
        ),
      ),
    ).toBe("iam_ownership_transfer_not_found");
    expect(
      await outcomeOf(
        iam.cancelOwnership({ idempotencyKey: idem(), id: offer.id }, { authData: B.owner }),
      ),
    ).toBe("iam_ownership_transfer_not_found");
    const rows = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ownership_transfers`),
    );
    expect(rows[0]?.n).toBe(0);
    await iam.cancelOwnership({ idempotencyKey: idem(), id: offer.id }, { authData: A.owner });
  });

  it("is dark while the flag is off", async () => {
    ownershipGate.flag = async () => false;
    try {
      expect(await outcomeOf(iam.ownershipView({ authData: A.owner }))).toBe(
        "iam_ownership_unavailable",
      );
    } finally {
      ownershipGate.flag = async () => true;
    }
  });
});
