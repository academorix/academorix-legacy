import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { refusedForSessionRotation } from "../../../../../../platform/service-kit/principal-guard";
import { hasFresh, requireFresh } from "../../../../../../platform/service-kit/step-up";
import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { verifyAccessJwt } from "../services/jwks.service";
import {
  markRotationDue,
  NO_ROTATION_COOKIE,
  onGrantChangedRotate,
  rotateSession,
  sessionRotationGate,
} from "../actions/session-rotation";

// ACA-2769: these tests run with session rotation on (`identity.sessionRotation`), whatever the
// environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});

/*
 * ACA-2769: the session token is replaced on step-up, on an academy switch and after a role change,
 * and the old one is refused; the phone app's JWT carries `secondFactorAt` so its requests are
 * judged by requireFresh like a cookie's. Written for `encore test`; not run on the build box.
 */

const password = randomBytes(18).toString("base64url");

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

const stableOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf(fieldOf(e, "details")) ?? String(fieldOf(e, "code"));
  }
};

async function member(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Rami Rotate",
    password,
    givenName: "Rami",
    familyName: "Rotate",
  });
  const uuid = fromPublicId("user", u.userId);
  // A passkey on file and ten backup codes: a backup code is a strong factor that needs no device.
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${uuid}`}, ${"test-public-key"}, ${uuid}, ${`cred-${uuid}`}, 0, 'multiDevice', true)`;
  const codes = await issueBackupCodes(uuid);
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  return { email, userId: u.userId, uuid, codes, token };
}

const refusedAuth = (token: string) =>
  expect(resolveAuth({ authorization: `Bearer ${token}` })).rejects.toMatchObject({
    code: "unauthenticated",
  });

describe("rotation on step-up", () => {
  it("a bearer session gets its new token in the answer; the old one is refused", async () => {
    const m = await member("rot-bearer");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: m.codes[0] ?? "" },
      { authData: a },
    );
    expect(r.setCookie).toBe(NO_ROTATION_COOKIE);
    expect(r.sessionToken).toMatch(/^[A-Za-z0-9]{32}$/);
    await refusedAuth(m.token);
    const after = await resolveAuth({ authorization: `Bearer ${r.sessionToken}` });
    expect(after.sessionRef).toBe(a.sessionRef);
    expect(after.secondFactor).toBe("backup_code");
    const events = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events WHERE actor_id = ${m.userId} AND action = 'session.rotated'`;
    expect(events.map((e) => fieldOf(e.details, "reason"))).toEqual(["step_up"]);
  });

  it("a cookie session gets a new HttpOnly session cookie; only the new cookie works", async () => {
    const m = await member("rot-cookie");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: m.codes[0] ?? "" },
      { authData: { ...a, method: "session_cookie" } },
    );
    expect(r.sessionToken).toBeUndefined();
    const ctx = await getAuth().$context;
    expect(r.setCookie).toContain(`${ctx.authCookies.sessionToken.name}=`);
    expect(r.setCookie).toContain("HttpOnly");
    const pair = (r.setCookie ?? "").split(";")[0] ?? "";
    const fromCookie = await resolveAuth({ cookie: pair });
    expect(fromCookie.sessionRef).toBe(a.sessionRef);
    expect(fromCookie.secondFactor).toBe("backup_code");
    await refusedAuth(m.token);
  });

  it("a refused step-up rotates nothing", async () => {
    const m = await member("rot-refused");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    expect(
      await stableOf(
        identity.stepUp({ idempotencyKey: idem(), code: "aaaaa-bbbbb" }, { authData: a }),
      ),
    ).toBe("identity_step_up_bad_code");
    expect((await resolveAuth({ authorization: `Bearer ${m.token}` })).sessionRef).toBe(
      a.sessionRef,
    );
  });

  it("an Impersonation Session and an API key are never rotated", async () => {
    const m = await member("rot-never");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    const actingFor = {
      operatorUserID: "usr_op",
      operatorName: "Operator",
      grantID: "sag_x",
      grantScope: "account",
      sessionID: "ims_x",
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    };
    expect(await stableOf(identity.rotateMySession({}, { authData: { ...a, actingFor } }))).toBe(
      "identity_not_available_in_support_session",
    );
    expect(
      await stableOf(identity.rotateMySession({}, { authData: { ...a, method: "api_key" } })),
    ).not.toBe("ok");
    expect((await resolveAuth({ authorization: `Bearer ${m.token}` })).sessionRef).toBe(
      a.sessionRef,
    );
  });

  it("a refresh-bound session (the phone app's family) is not rotated here", async () => {
    const m = await member("rot-bound");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    await db.exec`UPDATE "session" SET "refreshBound" = true WHERE id = ${a.sessionRef}`;
    expect(await rotateSession(a.sessionRef ?? "", m.uuid, "step_up")).toBeNull();
  });
});

describe("rotation after a role change", () => {
  it("a marked session reaches only the rotation; the API client's rotate gives a new token and the old one dies", async () => {
    const m = await member("rot-role");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    await onGrantChangedRotate({
      version: 1,
      dedupeKey: `grant.given:${idem()}`,
      tenantId: "ten_00000000000000000000000000",
      kind: "given",
      grantId: "grn_x",
      userId: m.userId,
      role: "admin",
      permission: null,
      scopePath: "t",
      occurredAt: new Date().toISOString(),
    });
    const marked = await resolveAuth({ authorization: `Bearer ${m.token}` });
    expect(marked.sessionRotationDue).toBe(true);
    // The principal guard refuses every endpoint but the rotation.
    expect(refusedForSessionRotation({ due: marked.sessionRotationDue, tags: ["personal"] })).toBe(
      true,
    );
    expect(
      refusedForSessionRotation({ due: marked.sessionRotationDue, tags: ["session-rotate"] }),
    ).toBe(false);
    const r = await identity.rotateMySession({}, { authData: marked });
    expect(r.rotated).toBe(true);
    await refusedAuth(m.token);
    const next = await resolveAuth({ authorization: `Bearer ${r.sessionToken}` });
    expect(next.sessionRotationDue).toBeUndefined();
    expect(next.sessionRef).toBe(a.sessionRef);
    const events = await db.queryAll<{ details: unknown }>`
      SELECT details FROM security_events WHERE actor_id = ${m.userId} AND action = 'session.rotated'`;
    expect(events.map((e) => fieldOf(e.details, "reason"))).toEqual(["role_change"]);
  });

  it("marks every live session of the member, once; another member is untouched", async () => {
    const m = await member("rot-mark");
    const second = (await getAuth().api.signInEmail({ body: { email: m.email, password } })).token;
    const other = await member("rot-other");
    expect(await markRotationDue(m.userId)).toBe(2);
    expect(await markRotationDue(m.userId)).toBe(0);
    expect((await resolveAuth({ authorization: `Bearer ${second}` })).sessionRotationDue).toBe(
      true,
    );
    expect(
      (await resolveAuth({ authorization: `Bearer ${other.token}` })).sessionRotationDue,
    ).toBeUndefined();
    expect(await markRotationDue("not-a-user")).toBe(0);
  });
});

describe("the phone app's JWT carries the proof (secondFactorAt)", () => {
  it("a JWT minted before the step-up is refused by requireFresh; one minted after passes", async () => {
    const m = await member("rot-jwt");
    const before = (
      await getAuth().api.getToken({ headers: new Headers({ authorization: `Bearer ${m.token}` }) })
    ).token;
    const early = await resolveAuth({ authorization: `Bearer ${before}` });
    expect(early.method).toBe("jwt");
    expect(early.secondFactorAt ?? null).toBeNull();
    // A money act (any act behind requireFresh) from the phone without a fresh proof: refused.
    expect(await stableOf(requireFresh(early, "standard"))).toBe("step_up_required");
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: m.codes[0] ?? "" },
      { authData: early },
    );
    // A JWT caller whose session still uses its token gets the new one, and mints from it.
    const sessionToken = r.sessionToken ?? "";
    expect(sessionToken).not.toBe("");
    const after = (
      await getAuth().api.getToken({
        headers: new Headers({ authorization: `Bearer ${sessionToken}` }),
      })
    ).token;
    const claims = await verifyAccessJwt(after);
    expect(claims?.secondFactor).toBe("backup_code");
    expect(claims?.secondFactorAt).toBe(r.confirmedAt);
    const late = await resolveAuth({ authorization: `Bearer ${after}` });
    expect(late.secondFactorAt).toBe(r.confirmedAt);
    expect(hasFresh(late, "strong")).toBe(true);
    await expect(requireFresh(late, "strong")).resolves.toBeUndefined();
    // The JWT from before the step-up still proves nothing.
    expect(hasFresh(await resolveAuth({ authorization: `Bearer ${before}` }), "standard")).toBe(
      false,
    );
  });

  it("a claimed time without a known factor proves nothing", async () => {
    const m = await member("rot-claim");
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    await db.exec`UPDATE "session" SET "secondFactor" = NULL, "secondFactorAt" = now() WHERE id = ${a.sessionRef}`;
    const jwt = (
      await getAuth().api.getToken({ headers: new Headers({ authorization: `Bearer ${m.token}` }) })
    ).token;
    expect(
      (await resolveAuth({ authorization: `Bearer ${jwt}` })).secondFactorAt ?? null,
    ).toBeNull();
  });
});

describe("rotation on an academy switch", () => {
  it("the switch answers with the new token; the token from before is refused", async () => {
    const m = await member("rot-switch");
    const t = await tenancy.provisionTenant({
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
      accountId: null,
      accountName: "Rotate switch group",
      slug: testSlug("rot-sw"),
      name: "Rotate Switch",
    });
    await identity.addMembership({ userId: m.userId, tenantId: t.tenantId, personas: ["family"] });
    const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
    const snap = await identity.switchTenant(
      { idempotencyKey: idem(), tenantId: t.tenantId },
      { authData: a },
    );
    expect(snap.tenant.id).toBe(t.tenantId);
    await refusedAuth(m.token);
    expect((await resolveAuth({ authorization: `Bearer ${snap.sessionToken}` })).tenantID).toBe(
      t.tenantId,
    );
  });
});

describe("the kill switch (identity.sessionRotation off)", () => {
  it("a step-up and a role change replace nothing; the session keeps its token", async () => {
    const m = await member("rot-off");
    sessionRotationGate.flag = async () => false;
    try {
      const a = await resolveAuth({ authorization: `Bearer ${m.token}` });
      const r = await identity.stepUp(
        { idempotencyKey: idem(), code: m.codes[0] ?? "" },
        { authData: a },
      );
      expect(r.sessionToken).toBeUndefined();
      expect(r.setCookie).toBe(NO_ROTATION_COOKIE);
      expect((await resolveAuth({ authorization: `Bearer ${m.token}` })).secondFactor).toBe(
        "backup_code",
      );
      await onGrantChangedRotate({
        version: 1,
        dedupeKey: `grant.revoked:${idem()}`,
        tenantId: "ten_00000000000000000000000000",
        kind: "revoked",
        grantId: "grn_y",
        userId: m.userId,
        role: "admin",
        permission: null,
        scopePath: "t",
        occurredAt: new Date().toISOString(),
      });
      expect(
        (await resolveAuth({ authorization: `Bearer ${m.token}` })).sessionRotationDue,
      ).toBeUndefined();
    } finally {
      sessionRotationGate.flag = async () => true;
    }
  });
});
