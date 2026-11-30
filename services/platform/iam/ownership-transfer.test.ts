import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, outcomeOf, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";
import { ownershipGate } from "./ownership-transfer";

/*
 * ACA-2774: an academy's ownership transfer through the real endpoints (Encore; written on the box,
 * run in CI). Offer, accept, decline, cancel and a lapsed offer; the refusals (not the owner, a
 * non-admin as a guest always is, an unverified address, yourself, a second offer, a stranger or
 * the offerer accepting, no fresh strong step-up, a replay); the owner role guarded on the ordinary
 * grant paths; deletion after the handover; and isolation between academies.
 */

/** The caller proved an authenticator app a minute ago (lib/step-up.ts). */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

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
      { authData: fresh(A.owner) },
    );
    expect(offer).toMatchObject({ of: "academy", status: "pending", viewer: "offerer" });
    expect(Date.parse(offer.expiresAt) - Date.parse(offer.createdAt)).toBe(7 * 86_400_000);
    // Until it is accepted nothing changes.
    expect(await A.owners()).toEqual([A.founderId]);
    const seen = await iam.ownershipView({ authData: admin.auth });
    expect(seen.transfer).toMatchObject({ id: offer.id, viewer: "recipient" });

    const done = await iam.acceptOwnership(
      { idempotencyKey: idem(), id: offer.id },
      { authData: fresh(admin.auth) },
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
      { authData: fresh(A.as(admin.userId, "owner")) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: back.id },
      { authData: fresh(A.as(A.founderId, "admin")) },
    );
    expect(await A.owners()).toEqual([A.founderId]);
  });

  it("leave: the old owner's direct roles all go", async () => {
    const B = await academy("leave");
    const admin = await B.staff("heir", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId, afterwards: "leave" },
      { authData: fresh(B.owner) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: offer.id },
      { authData: fresh(admin.auth) },
    );
    expect(await B.owners()).toEqual([admin.userId]);
    expect(await B.rolesOf(B.founderId)).toEqual([]);
  });

  it("decline and cancel change nothing", async () => {
    const admin = await A.staff("maybe", "admin");
    const one = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(A.owner) },
    );
    const declined = await iam.declineOwnership(
      { idempotencyKey: idem(), id: one.id },
      { authData: admin.auth },
    );
    expect(declined.status).toBe("declined");
    const two = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(A.owner) },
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
          { authData: fresh(admin.auth) },
        ),
      ),
    ).toBe("iam_ownership_transfer_closed");
    expect(await A.owners()).toEqual([A.founderId]);
  });

  it("a lapsed offer can't be accepted, and frees the academy for a new one", async () => {
    const admin = await A.staff("late", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(A.owner) },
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
          { authData: fresh(admin.auth) },
        ),
      ),
    ).toBe("iam_ownership_transfer_expired");
    const again = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(A.owner) },
    );
    expect(again.status).toBe("pending");
    await iam.cancelOwnership({ idempotencyKey: idem(), id: again.id }, { authData: A.owner });
  });

  it("refuses who may not offer and who may not receive", async () => {
    const admin = await A.staff("adm", "admin");
    const coach = await A.staff("coach", "head_coach");
    const manager = await A.staff("guest", "branch_manager");
    const unverified = await A.staff("unver", "admin", false);
    const offer = (to: string, by: AuthData = fresh(A.owner)) =>
      outcomeOf(iam.offerOwnership({ idempotencyKey: idem(), toUserId: to }, { authData: by }));
    // An admin can't hand over what they don't own.
    expect(await offer(coach.userId, fresh(admin.auth))).toBe("iam_ownership_not_owner");
    // Only an admin receives it: a coach, and a branch manager (all a guest may be), are refused.
    expect(await offer(coach.userId)).toBe("iam_ownership_recipient_not_admin");
    expect(await offer(manager.userId)).toBe("iam_ownership_recipient_not_admin");
    expect(await offer(unverified.userId)).toBe("iam_ownership_recipient_unverified");
    expect(await offer(A.founderId)).toBe("iam_ownership_self");
    expect(await offer(await person("stranger"))).toBe("iam_ownership_recipient_not_found");
    // No fresh strong step-up: refused; the emailed code never counts.
    expect(await offer(admin.userId, A.owner)).toBe("step_up_required");
    expect(
      await offer(admin.userId, {
        ...A.owner,
        secondFactor: "email_code",
        secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    ).toBe("step_up_required");
    // Never inside a support session.
    expect(
      await offer(admin.userId, {
        ...fresh(A.owner),
        actingFor: {
          operatorUserID: "usr_operator",
          operatorName: "Support",
          grantID: "sag_test",
          grantScope: "academy",
          sessionID: "ims_test",
          special: false,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      }),
    ).toBe("iam_ownership_person_only");
    // One open offer at a time.
    const open = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(A.owner) },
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
      { authData: fresh(A.owner) },
    );
    const accept = (by: AuthData, key = idem()) =>
      outcomeOf(iam.acceptOwnership({ idempotencyKey: key, id: offer.id }, { authData: by }));
    // The offerer can't approve their own offer; another admin can't take it.
    expect(await accept(fresh(A.owner))).toBe("iam_ownership_transfer_not_found");
    expect(await accept(fresh(stranger.auth))).toBe("iam_ownership_transfer_not_found");
    expect(await accept(admin.auth)).toBe("step_up_required");
    // A stranger can't see it either.
    expect((await iam.ownershipView({ authData: stranger.auth })).transfer).toBeNull();
    const key = idem();
    expect(await accept(fresh(admin.auth), key)).toBe("ok");
    // A replay with the same key answers the same; a new key finds it answered.
    expect(await accept(fresh(admin.auth), key)).toBe("ok");
    expect(await accept(fresh(admin.auth))).toBe("iam_ownership_transfer_closed");
    expect(await A.owners()).toEqual([admin.userId]);
    // Hand it back for the rest of the suite.
    const back = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: A.founderId },
      { authData: fresh(A.as(admin.userId, "owner")) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: back.id },
      { authData: fresh(A.as(A.founderId, "admin")) },
    );
  });

  it("re-checks at the moment of accepting: an admin who lost the role can't accept", async () => {
    const admin = await A.staff("demoted", "admin");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(A.owner) },
    );
    const { items } = await iam.listGrants({ subjectUserId: admin.userId }, { authData: A.owner });
    for (const x of items) await iam.revokeGrant({ id: x.id }, { authData: A.owner });
    expect(
      await outcomeOf(
        iam.acceptOwnership(
          { idempotencyKey: idem(), id: offer.id },
          { authData: fresh(admin.auth) },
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

  it("account deletion: refused for the sole owner, allowed once ownership is handed over", async () => {
    const C = await academy("del");
    const admin = await C.staff("heir", "admin");
    const founder = authAs({ tenantID: null, userID: C.founderId, name: "Founder" });
    expect(
      await outcomeOf(identity.requestDeletion({ idempotencyKey: idem() }, { authData: founder })),
    ).toBe("identity_owner_deletion_refused");
    const offer = await iam.offerOwnership(
      { idempotencyKey: idem(), toUserId: admin.userId },
      { authData: fresh(C.owner) },
    );
    await iam.acceptOwnership(
      { idempotencyKey: idem(), id: offer.id },
      { authData: fresh(admin.auth) },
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
      { authData: fresh(founder) },
    );
    await tenancy.acceptOrganizationOwnership(
      { idempotencyKey: idem(), id: orgId, transferId: orgOffer.id },
      { authData: fresh(heir) },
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
      { authData: fresh(A.owner) },
    );
    expect((await iam.ownershipView({ authData: B.owner })).transfer).toBeNull();
    // The same person, signed in to the other academy, can't reach it by id.
    const elsewhere = B.as(admin.userId, "admin");
    expect(
      await outcomeOf(
        iam.acceptOwnership(
          { idempotencyKey: idem(), id: offer.id },
          { authData: fresh(elsewhere) },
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
