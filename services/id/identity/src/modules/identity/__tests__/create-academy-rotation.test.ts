import { fromPublicId } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { enterFoundedAcademy } from "../../../../../../platform/tenancy/src/modules/tenancy/actions/signup.action";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { NO_ROTATION_COOKIE, sessionRotationGate } from "../actions/session-rotation";
import { sealSessionRef } from "../actions/session-ref";

/*
 * ACA-2769 × self-serve sign-up: founding an academy enters it on the founder's session, which
 * replaces the session's token. The answer hands the new token on exactly as switch-tenant does
 * (a bearer app's `sessionToken`, a cookie session's `Set-Cookie`), so the founder stays signed in;
 * the old token is refused; there is exactly one live token after the call, also when it fails
 * halfway; with the kill switch off nothing changes. Written for `encore test` (DB-backed).
 */

// These tests run with session rotation on, whatever the environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});
afterEach(() => {
  sessionRotationGate.flag = async () => true;
});

const TOKEN = /^[A-Za-z0-9]{32}$/;

/** A verified account with one real session (bearer), and its AuthData before any academy. */
async function founder(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  const { token } = await identity.devSignIn({ email });
  const auth = await resolveAuth({ authorization: `Bearer ${token}` });
  return { userId: u.userId, uuid: fromPublicId("user", u.userId), token, auth };
}

const found = (auth: AuthData, over: { slug?: string; idempotencyKey?: string } = {}) =>
  tenancy.createAcademy(
    {
      idempotencyKey: over.idempotencyKey ?? idem(),
      name: "Happy Swim Club",
      sports: ["swimming"],
      country: "AE",
      language: "en",
      slug: over.slug ?? `rot-${testSlug("a")}`,
    },
    { authData: auth },
  );

const refused = (token: string) =>
  expect(resolveAuth({ authorization: `Bearer ${token}` })).rejects.toMatchObject({
    code: "unauthenticated",
  });

/** The member's live session tokens: exactly one after every call here. */
const liveTokens = async (uuid: string) =>
  (
    await db.queryAll<{ token: string }>`
      SELECT token FROM "session" WHERE "userId" = ${uuid} AND "expiresAt" > now()`
  ).map((r) => r.token);

describe("founding an academy hands the founder's new token on", () => {
  it("a bearer app gets `sessionToken`; the old token is refused; exactly one live token", async () => {
    const f = await founder("ca-bearer");
    const created = await found(f.auth);
    expect(created.setCookie).toBe(NO_ROTATION_COOKIE);
    expect(created.sessionToken).toMatch(TOKEN);
    const next = created.sessionToken ?? "";
    // The token travels in `sessionToken` only, never in another field of the answer.
    expect(
      Object.entries(created)
        .filter(([, v]) => typeof v === "string" && v.includes(next))
        .map(([k]) => k),
    ).toEqual(["sessionToken"]);

    await refused(f.token);
    const after = await resolveAuth({ authorization: `Bearer ${next}` });
    expect(after.sessionRef).toBe(f.auth.sessionRef);
    expect(after.tenantID).toBe(created.tenantId);
    expect(after.grants.map((g) => g.role)).toEqual(["owner"]);
    expect(await liveTokens(f.uuid)).toEqual([next]);
  });

  it("a cookie session (the console) gets a new HttpOnly session cookie and no body token", async () => {
    const f = await founder("ca-cookie");
    const created = await found({ ...f.auth, method: "session_cookie" });
    expect(created.sessionToken).toBeUndefined();
    const ctx = await getAuth().$context;
    expect(created.setCookie).toContain(`${ctx.authCookies.sessionToken.name}=`);
    expect(created.setCookie).toContain("HttpOnly");
    const pair = (created.setCookie ?? "").split(";")[0] ?? "";
    const fromCookie = await resolveAuth({ cookie: pair });
    expect(fromCookie.sessionRef).toBe(f.auth.sessionRef);
    expect(fromCookie.tenantID).toBe(created.tenantId);
    await refused(f.token);
    expect(await liveTokens(f.uuid)).toHaveLength(1);
  });

  it("a replay with the new token returns the same academy and swaps the token once more", async () => {
    const f = await founder("ca-replay");
    const key = idem();
    const first = await found(f.auth, { idempotencyKey: key });
    const firstToken = first.sessionToken ?? "";
    const again = await found(await resolveAuth({ authorization: `Bearer ${firstToken}` }), {
      idempotencyKey: key,
    });
    expect(again.tenantId).toBe(first.tenantId);
    expect(again.sessionToken).toMatch(TOKEN);
    expect(again.sessionToken).not.toBe(firstToken);
    await refused(f.token);
    await refused(firstToken);
    expect(await liveTokens(f.uuid)).toEqual([again.sessionToken]);
  });
});

describe("a founding that fails halfway leaves exactly one live token", () => {
  it("refused before the switch (address taken): nothing rotates; the old token still works", async () => {
    const owner = await founder("ca-taken-a");
    const slug = `rot-${testSlug("t")}`;
    await found(owner.auth, { slug });
    const f = await founder("ca-taken-b");
    await expect(found(f.auth, { slug })).rejects.toBeDefined();
    const still = await resolveAuth({ authorization: `Bearer ${f.token}` });
    expect(still.sessionRef).toBe(f.auth.sessionRef);
    expect(still.tenantID).toBeNull();
    expect(await liveTokens(f.uuid)).toEqual([f.token]);
  });

  it("a switch that fails never fails the founding and hands over no token", async () => {
    const r = await enterFoundedAcademy(
      { sessionRef: sealSessionRef("ses_x") },
      "ten_x",
      async () => {
        throw new Error("identity unavailable");
      },
    );
    expect(r).toEqual({ setCookie: NO_ROTATION_COOKIE });
  });

  it("only the switch's credential is passed on, never the rest of its answer", async () => {
    const r = await enterFoundedAcademy(
      { sessionRef: sealSessionRef("ses_x") },
      "ten_x",
      async (req) => {
        expect(req).toEqual({ idempotencyKey: "signup-ten_x", tenantId: "ten_x" });
        return {
          setCookie: "c=1; HttpOnly",
          sessionToken: "t".repeat(32),
          tenant: { id: "ten_x" },
        };
      },
    );
    expect(r).toEqual({ setCookie: "c=1; HttpOnly", sessionToken: "t".repeat(32) });
  });

  it("a caller without a session (an API key) is not switched", async () => {
    let called = false;
    const r = await enterFoundedAcademy({ sessionRef: null }, "ten_x", async () => {
      called = true;
      return {};
    });
    expect(called).toBe(false);
    expect(r).toEqual({ setCookie: NO_ROTATION_COOKIE });
  });
});

describe("the kill switch (identity.sessionRotation off)", () => {
  it("founding enters the academy on the same token; no new token is handed over", async () => {
    sessionRotationGate.flag = async () => false;
    const f = await founder("ca-off");
    const created = await found(f.auth);
    expect(created.sessionToken).toBeUndefined();
    expect(created.setCookie).toBe(NO_ROTATION_COOKIE);
    const after = await resolveAuth({ authorization: `Bearer ${f.token}` });
    expect(after.tenantID).toBe(created.tenantId);
    expect(after.grants.map((g) => g.role)).toEqual(["owner"]);
    expect(await liveTokens(f.uuid)).toEqual([f.token]);
  });
});
