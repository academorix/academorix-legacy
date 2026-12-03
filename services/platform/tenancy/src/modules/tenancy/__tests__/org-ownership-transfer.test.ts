import { fromPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { authAs, idem, outcomeOf, testSlug } from "../../../../../service-kit/testing";
import { completeStepUp } from "../../../../../../id/identity/src/__tests__/step-up/testing";
import { orgOwnershipGate } from "../actions/org-ownership-transfer";
import { getOrm } from "../../../database/orm";

/*
 * ACA-2774: an organization's ownership transfer through the real endpoints (Encore; written on the
 * box, run in CI). The owner role is given only by an accepted transfer (never an add or a change);
 * offer, accept (every academy follows: the new owner owns each, the old owner's direct founder
 * grant is released), decline, cancel and a lapsed offer; who may offer, receive and decide; the
 * sole-owner read behind account deletion; and the boundary between organizations.
 *
 * ACA-3565 (CTO option (a), 3 Dec): with `security.stepUpPolicy` on, an offer and an accept claim
 * the proof identity's step-up ledger holds, so the acts that pass confirm for real (`confirmed`).
 */

/**
 * Stamped as having proved an authenticator app a minute ago, with no proof in identity's step-up
 * ledger: only for a caller refused before any step-up is asked (not the owner).
 */
const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

/**
 * A real "Confirm it's you" (ACA-3565): the member's own session, an authenticator app and
 * `POST /identity/me/step-up`, so identity's ledger holds the proof the always-asked
 * `ownershipTransfer` act claims (identity's shared test helper, __tests__/step-up/testing.ts).
 */
const confirmed = (a: AuthData): Promise<AuthData> => completeStepUp(a);

async function person(label: string, verified = true) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${label} Nasser`,
    password: null,
    givenName: label,
    familyName: "Nasser",
    verified,
  });
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: `${label} Nasser` }),
  };
}

const academy = (slug: string) => ({
  idempotencyKey: idem(),
  name: `Academy ${slug}`,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
});

const owners = async (tenantId: string) =>
  (await iam.rootOwners({ authData: authAs({ tenantID: tenantId }) })).userIds;

const roleOf = async (accountId: string, userId: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ role: string }[]>(
        `SELECT role FROM account_members WHERE account_id = ?::uuid AND user_id = ?`,
        [fromPublicId("account", accountId), userId],
      ),
    )
  )[0]?.role ?? null;

async function organization(tag: string) {
  const founder = await person(`${tag}-founder`);
  const first = await tenancy.createAcademy(academy(`oot-${testSlug(tag)}`), {
    authData: founder.auth,
  });
  const orgs = await tenancy.myOrganizations({ authData: founder.auth });
  const org = orgs.organizations.find((o) => o.academies.some((x) => x.id === first.tenantId));
  const orgId = org ? org.id : "";
  const second = await tenancy.createOrganizationAcademy(
    { ...academy(`oot2-${testSlug(tag)}`), id: orgId },
    { authData: founder.auth },
  );
  const member = async (label: string, role: "admin" | "viewer", verified = true) => {
    const p = await person(`${tag}-${label}`, verified);
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: p.email,
        name: `${label} Nasser`,
        role,
        academyIds: null,
      },
      { authData: founder.auth },
    );
    return p;
  };
  return { founder, orgId, academies: [first.tenantId, second.tenantId], member };
}

describe("organization ownership transfer", () => {
  let O: Awaited<ReturnType<typeof organization>>;

  beforeAll(async () => {
    orgOwnershipGate.flag = async () => true;
    O = await organization("o");
  });

  it("never gives the owner role by an add or a change", async () => {
    const admin = await O.member("promote", "admin");
    expect(
      await outcomeOf(
        tenancy.updateOrganizationMember(
          { idempotencyKey: idem(), id: O.orgId, userId: admin.userId, role: "owner" },
          { authData: O.founder.auth },
        ),
      ),
    ).toBe("tenancy_permission_denied");
    const p = await person("o-new-owner");
    expect(
      await outcomeOf(
        tenancy.addOrganizationMember(
          {
            idempotencyKey: idem(),
            id: O.orgId,
            email: p.email,
            name: "New Owner",
            role: "owner",
            academyIds: null,
          },
          { authData: O.founder.auth },
        ),
      ),
    ).toBe("tenancy_permission_denied");
    expect(await roleOf(O.orgId, admin.userId)).toBe("admin");
  });

  it("offer, accept: the admin owns the organization and every academy; the founder is an admin", async () => {
    const T = await organization("hand");
    const heir = await T.member("heir", "admin");
    const offer = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: T.orgId, toUserId: heir.userId },
      { authData: await confirmed(T.founder.auth) },
    );
    expect(offer).toMatchObject({ of: "organization", status: "pending", viewer: "offerer" });
    const seen = await tenancy.organizationOwnershipView({ id: T.orgId }, { authData: heir.auth });
    expect(seen.transfer).toMatchObject({ id: offer.id, viewer: "recipient" });
    // Nothing changes until it is accepted.
    expect(await roleOf(T.orgId, heir.userId)).toBe("admin");
    expect((await tenancy.soleOrganizationOwner({ userId: T.founder.userId })).organizations).toBe(
      1,
    );

    const done = await tenancy.acceptOrganizationOwnership(
      { idempotencyKey: idem(), id: T.orgId, transferId: offer.id },
      { authData: await confirmed(heir.auth) },
    );
    expect(done.status).toBe("accepted");
    expect(await roleOf(T.orgId, heir.userId)).toBe("owner");
    expect(await roleOf(T.orgId, T.founder.userId)).toBe("admin");
    // Every academy follows, the founding academy's direct owner grant included.
    for (const tenantId of T.academies) expect(await owners(tenantId)).toEqual([heir.userId]);
    expect((await tenancy.soleOrganizationOwner({ userId: T.founder.userId })).organizations).toBe(
      0,
    );
    expect((await tenancy.soleOrganizationOwner({ userId: heir.userId })).organizations).toBe(1);
  });

  it("leave: the old owner leaves the organization", async () => {
    const T = await organization("go");
    const heir = await T.member("heir", "admin");
    const offer = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: T.orgId, toUserId: heir.userId, afterwards: "leave" },
      { authData: await confirmed(T.founder.auth) },
    );
    await tenancy.acceptOrganizationOwnership(
      { idempotencyKey: idem(), id: T.orgId, transferId: offer.id },
      { authData: await confirmed(heir.auth) },
    );
    expect(await roleOf(T.orgId, T.founder.userId)).toBeNull();
    for (const tenantId of T.academies) expect(await owners(tenantId)).toEqual([heir.userId]);
  });

  it("decline, cancel and a lapsed offer change nothing", async () => {
    const admin = await O.member("maybe", "admin");
    const one = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, toUserId: admin.userId },
      { authData: await confirmed(O.founder.auth) },
    );
    await tenancy.declineOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, transferId: one.id },
      { authData: admin.auth },
    );
    const two = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, toUserId: admin.userId },
      { authData: await confirmed(O.founder.auth) },
    );
    await tenancy.cancelOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, transferId: two.id },
      { authData: O.founder.auth },
    );
    const three = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, toUserId: admin.userId },
      { authData: await confirmed(O.founder.auth) },
    );
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `UPDATE organization_ownership_transfers SET expires_at = now() - interval '1 day'
          WHERE id = ?::uuid`,
        [fromPublicId("ownershipTransfer", three.id)],
      ),
    );
    expect(
      await outcomeOf(
        tenancy.acceptOrganizationOwnership(
          { idempotencyKey: idem(), id: O.orgId, transferId: three.id },
          { authData: await confirmed(admin.auth) },
        ),
      ),
    ).toBe("tenancy_ownership_transfer_expired");
    expect(
      await outcomeOf(
        tenancy.acceptOrganizationOwnership(
          { idempotencyKey: idem(), id: O.orgId, transferId: two.id },
          { authData: await confirmed(admin.auth) },
        ),
      ),
    ).toBe("tenancy_ownership_transfer_closed");
    expect(await roleOf(O.orgId, O.founder.userId)).toBe("owner");
  });

  it("refuses who may not offer, receive or decide", async () => {
    const admin = await O.member("adm", "admin");
    const viewer = await O.member("view", "viewer");
    const unverified = await O.member("unver", "admin", false);
    const offer = async (to: string, by?: AuthData) =>
      outcomeOf(
        tenancy.offerOrganizationOwnership(
          { idempotencyKey: idem(), id: O.orgId, toUserId: to },
          { authData: by ?? (await confirmed(O.founder.auth)) },
        ),
      );
    expect(await offer(viewer.userId, fresh(admin.auth))).toBe("tenancy_ownership_not_owner");
    expect(await offer(viewer.userId)).toBe("tenancy_ownership_recipient_not_admin");
    expect(await offer(unverified.userId)).toBe("tenancy_ownership_recipient_unverified");
    expect(await offer(O.founder.userId)).toBe("tenancy_ownership_self");
    expect(await offer((await person("o-outsider")).userId)).toBe(
      "tenancy_ownership_recipient_not_found",
    );
    // No fresh strong step-up: refused (a founder with no authenticator or passkey to prove; O's
    // founder turned an app on to confirm the offers above, so N's, who never did).
    const N = await organization("noapp");
    const heirN = await N.member("adm", "admin");
    expect(
      await outcomeOf(
        tenancy.offerOrganizationOwnership(
          { idempotencyKey: idem(), id: N.orgId, toUserId: heirN.userId },
          { authData: N.founder.auth },
        ),
      ),
    ).toBe("step_up_authenticator_required");
    const open = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, toUserId: admin.userId },
      { authData: await confirmed(O.founder.auth) },
    );
    const other = await O.member("adm2", "admin");
    expect(await offer(other.userId)).toBe("tenancy_ownership_offer_pending");
    const accept = (by: AuthData) =>
      outcomeOf(
        tenancy.acceptOrganizationOwnership(
          { idempotencyKey: idem(), id: O.orgId, transferId: open.id },
          { authData: by },
        ),
      );
    // The offerer can't accept their own offer; another admin can't take it; no step-up, no accept.
    expect(await accept(await confirmed(O.founder.auth))).toBe(
      "tenancy_ownership_transfer_not_found",
    );
    expect(await accept(await confirmed(other.auth))).toBe("tenancy_ownership_transfer_not_found");
    expect(await accept(admin.auth)).toBe("step_up_authenticator_required");
    // A viewer of the organization doesn't see the open offer.
    expect(
      (await tenancy.organizationOwnershipView({ id: O.orgId }, { authData: viewer.auth }))
        .transfer,
    ).toBeNull();
    await tenancy.cancelOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, transferId: open.id },
      { authData: O.founder.auth },
    );
  });

  it("the boundary: another organization's member learns nothing", async () => {
    const X = await organization("x");
    const admin = await O.member("iso", "admin");
    const open = await tenancy.offerOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, toUserId: admin.userId },
      { authData: await confirmed(O.founder.auth) },
    );
    expect(
      await outcomeOf(
        tenancy.organizationOwnershipView({ id: O.orgId }, { authData: X.founder.auth }),
      ),
    ).toBe("tenancy_not_found");
    expect(
      await outcomeOf(
        tenancy.cancelOrganizationOwnership(
          { idempotencyKey: idem(), id: O.orgId, transferId: open.id },
          { authData: X.founder.auth },
        ),
      ),
    ).toBe("tenancy_not_found");
    // The offer's id under another organization's path is unknown there.
    expect(
      await outcomeOf(
        tenancy.cancelOrganizationOwnership(
          { idempotencyKey: idem(), id: X.orgId, transferId: open.id },
          { authData: X.founder.auth },
        ),
      ),
    ).toBe("tenancy_ownership_transfer_not_found");
    await tenancy.cancelOrganizationOwnership(
      { idempotencyKey: idem(), id: O.orgId, transferId: open.id },
      { authData: O.founder.auth },
    );
  });

  it("is dark while the flag is off", async () => {
    orgOwnershipGate.flag = async () => false;
    try {
      expect(
        await outcomeOf(
          tenancy.organizationOwnershipView({ id: O.orgId }, { authData: O.founder.auth }),
        ),
      ).toBe("tenancy_ownership_unavailable");
    } finally {
      orgOwnershipGate.flag = async () => true;
    }
  });
});
