import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { NO_ROTATION_COOKIE, sessionRotationGate } from "../actions/session-rotation";

// ACA-2769: these tests run with session rotation on (`identity.sessionRotation`), whatever the
// environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});

/*
 * One account, two academies, one person in both (ported from the retired fixture suite):
 * memberships list both, switching moves the session and is idempotent per key. ACA-2769: every
 * switch replaces the session's token; the answer carries the new one and the old one is refused.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

describe("switch-tenant across an account's academies", () => {
  let A: { accountId: string; tenantId: string };
  let B: { tenantId: string };
  let token = "";

  beforeAll(async () => {
    const base = {
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    };
    A = await tenancy.provisionTenant({
      ...base,
      accountId: null,
      accountName: "Switch group",
      slug: testSlug("swa"),
      name: "Switch Elite",
    });
    B = await tenancy.provisionTenant({
      ...base,
      accountId: A.accountId,
      accountName: "Switch group",
      slug: testSlug("swb"),
      name: "Switch Ace",
    });
    const email = `${testSlug("sw")}@example.test`;
    const user = await identity.createUser({
      email,
      name: "Reem Owner",
      password,
      givenName: "Reem",
      familyName: "Owner",
    });
    for (const tenantId of [A.tenantId, B.tenantId])
      await identity.addMembership({ userId: user.userId, tenantId, personas: ["family"] });
    token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  });

  it("the person belongs to both academies of the account", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const { memberships } = await identity.myMemberships({ authData: a });
    expect(memberships.map((m) => m.tenantId).sort()).toEqual([A.tenantId, B.tenantId].sort());
  });

  it("switching moves the session and replays the same answer for the same key", async () => {
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    const key = idem();
    const first = await identity.switchTenant(
      { idempotencyKey: key, tenantId: B.tenantId },
      { authData: a },
    );
    const again = await identity.switchTenant(
      { idempotencyKey: key, tenantId: B.tenantId },
      { authData: a },
    );
    // The snapshot replays; each answer carries the session's newest token (never kept for replay).
    expect(again.tenant).toEqual(first.tenant);
    expect(again.memberships).toEqual(first.memberships);
    expect(first.tenant.id).toBe(B.tenantId);
    expect(first.tenant.name).toBe("Switch Ace");
    expect(first.memberships).toHaveLength(2);
    const old = token;
    token = again.sessionToken ?? "";
    expect(token).not.toBe("");
    expect(first.sessionToken).not.toBe(old);
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).tenantID).toBe(B.tenantId);
  });

  it("ACA-2769: the token from before a switch is refused; the cookie session gets a new cookie", async () => {
    const before = token;
    const a = await resolveAuth({ authorization: `Bearer ${before}` });
    const moved = await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: A.tenantId },
      { authData: a },
    );
    expect(moved.setCookie).toBe(NO_ROTATION_COOKIE);
    token = moved.sessionToken ?? "";
    expect(token).toMatch(/^[A-Za-z0-9]{32}$/);
    await expect(resolveAuth({ authorization: `Bearer ${before}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).tenantID).toBe(A.tenantId);
    // A cookie session: the answer is a Set-Cookie for the same session, and only it works now.
    const { setCookie, sessionToken } = await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: B.tenantId },
      {
        authData: {
          ...(await resolveAuth({ authorization: `Bearer ${token}` })),
          method: "session_cookie",
        },
      },
    );
    expect(sessionToken).toBeUndefined();
    const pair = (setCookie ?? "").split(";")[0] ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect((await resolveAuth({ cookie: pair })).tenantID).toBe(B.tenantId);
    await expect(resolveAuth({ authorization: `Bearer ${token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const signed = decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
    token = signed.split(".")[0] ?? "";
  });

  // Regression: the mobile app calls the API with a JWT minted from its session token, and
  // switch-tenant used to refuse it ("switching needs a session").
  it("the mobile app's JWT switches the session it was minted from", async () => {
    const { token: jwt } = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });
    const a = await resolveAuth({ authorization: `Bearer ${jwt}` });
    expect(a.method).toBe("jwt");
    const snap = await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: A.tenantId },
      { authData: a },
    );
    expect(snap.tenant.id).toBe(A.tenantId);
    // The session itself moved: the next JWT (and the session token) carry the new academy. The
    // app's session token was replaced (set-auth-token); the old one is refused.
    expect(snap.sessionToken).toBeDefined();
    token = snap.sessionToken ?? token;
    expect((await resolveAuth({ authorization: `Bearer ${token}` })).tenantID).toBe(A.tenantId);
    const { token: fresh } = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });
    expect((await resolveAuth({ authorization: `Bearer ${fresh}` })).tenantID).toBe(A.tenantId);
  });

  it("a JWT whose session was signed out cannot switch", async () => {
    const email = `${testSlug("swj")}@example.test`;
    const user = await identity.createUser({
      email,
      name: "Jad Coach",
      password,
      givenName: "Jad",
      familyName: "Coach",
    });
    await identity.addMembership({
      userId: user.userId,
      tenantId: A.tenantId,
      personas: ["family"],
    });
    const session = (await getAuth().api.signInEmail({ body: { email, password } })).token;
    const headers = new Headers({ authorization: `Bearer ${session}` });
    const { token: jwt } = await getAuth().api.getToken({ headers });
    const a = await resolveAuth({ authorization: `Bearer ${jwt}` });
    await getAuth().api.signOut({ headers });
    await expect(
      identity.switchTenant({ idempotencyKey: idem(), tenantId: A.tenantId }, { authData: a }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("a tenant the JWT's user is not a member of is not_found", async () => {
    const { token: jwt } = await getAuth().api.getToken({
      headers: new Headers({ authorization: `Bearer ${token}` }),
    });
    const a = await resolveAuth({ authorization: `Bearer ${jwt}` });
    await expect(
      identity.switchTenant(
        { idempotencyKey: idem(), tenantId: "ten_00000000000000000000000000" },
        { authData: a },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
