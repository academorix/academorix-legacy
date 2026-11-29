import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";

/*
 * Operator academy invites with invite-only sign-up: an invite bound to an address creates the
 * founder's account (passwordless, unverified, no email of its own), so they can sign in with a
 * magic link and reach the academy step. An existing account is reused untouched.
 */

const userByEmail = async (email: string) => {
  // createUser is idempotent on the address: an existing account answers with its own id.
  const u = await identity.createUser({
    email,
    name: "Probe Name",
    password: null,
    givenName: "Probe",
    familyName: "Name",
    verified: false,
    sendVerification: false,
  });
  return (await identity.userDirectory({ userIds: [u.userId] })).users[0]!;
};

describe("academy invites create the founder's account", () => {
  it("an invite with an email creates an unverified account named from the address", async () => {
    const local = testSlug("founder");
    const email = `${local}@Example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
    });
    expect(invite.email).toBe(email.toLowerCase());
    expect(code.length).toBeGreaterThanOrEqual(22);
    // No verification email: the founder signs in with a magic link instead.
    expect((await identity.signupOutbox({ email })).entry).toBeNull();
    const u = await userByEmail(email);
    // The name is the invite's (local part), not the probe's: the account already existed.
    expect(u).toMatchObject({
      email: email.toLowerCase(),
      name: local.toLowerCase(),
      emailVerified: false,
    });
  });

  it("an existing account is reused silently, verified state untouched", async () => {
    const email = `${testSlug("known")}@example.test`;
    const made = await identity.createUser({
      email,
      name: "Karim Known",
      password: null,
      givenName: "Karim",
      familyName: "Known",
    });
    await tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", email });
    const u = (await identity.userDirectory({ userIds: [made.userId] })).users[0]!;
    expect(u).toMatchObject({ name: "Karim Known", emailVerified: true });
  });

  it("an invite without an email (internal callers) creates no account", async () => {
    const r = await tenancy.opsIssueAcademyInvite({ operatorId: "usr_op" });
    expect(r.invite.email).toBeNull();
  });

  it("a malformed address is refused before any account is created", async () => {
    await expect(
      tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", email: "not-an-email" }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
