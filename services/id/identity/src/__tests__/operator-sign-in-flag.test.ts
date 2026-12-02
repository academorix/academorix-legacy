import { createHash, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, identity, support } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../modules/identity/services/auth.service";
import { getAuth, opsOrigin } from "../modules/identity/services/better-auth.service";
import { db } from "../infra/database";
import { devOutboxEntry } from "../modules/identity/services/mailer.service";
import {
  flagReadingOf,
  issueOperatorSignIn,
  operatorSignInEnabled,
  operatorSignInGate,
  readOperatorSignInFlag,
  resetOperatorSignInFlagCache,
} from "../modules/operator/services/operator-sign-in.service";

/*
 * Passwordless sign-in to Ops is ON from day 1 (owner rule, 20 Nov; ACA-1976): platform flag `identity.operatorSignIn`,
 * on in every environment, read per request, with a kill switch a Platform Operator can turn off. The first test runs
 * on the real default and proves it is ON; the tests under "kill switch" replace the reading in this process (never
 * the store) to prove what Ops does while the switch is OFF (operator-sign-in.test.ts proves the feature itself).
 * Audit: handover/reports/operator-signin-audit-2026-11-17.md. (ACA-777)
 */

const sha = (v: string) => createHash("sha256").update(v).digest("base64url");
const browser = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: sha(verifier) };
};

type Api = Record<string, (input: unknown) => Promise<unknown>>;
const api = () => getAuth().api as unknown as Api;
/** Call a Better Auth route as a browser would; Better Auth 1.7 throws its APIError for a refusal: read it as the answer. */
const call = async (name: string, body: unknown, headers?: Headers): Promise<Response> => {
  try {
    return (await api()[name]!({ body, headers, asResponse: true })) as Response;
  } catch (e) {
    const err = e as { statusCode?: number; body?: unknown };
    if (typeof err.statusCode !== "number") throw e;
    return new Response(JSON.stringify(err.body ?? {}), { status: err.statusCode });
  }
};

/** The `code` of a refusal's body, if it has one. */
const errorCode = async (r: Response): Promise<unknown> => {
  const body: unknown = await r.json();
  return typeof body === "object" && body !== null && "code" in body ? body.code : undefined;
};

async function account(label: string, name: string, password: string | null) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name,
    password,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Test",
  });
  return { email, userId: u.userId, uuid: fromPublicId("user", u.userId) };
}

describe("passwordless Ops sign-in is ON by default (platform flag identity.operatorSignIn)", () => {
  it("the flag is a platform-wide capability, on by default, and the store's answer is the reading", async () => {
    resetOperatorSignInFlagCache();
    const answer = await config.platformCapabilityFlag({ key: "identity.operatorSignIn" });
    expect(answer).toEqual({ on: true, source: "store" });
    expect(await readOperatorSignInFlag()).toBe(true);
    expect(await operatorSignInEnabled()).toBe(true);
  });
});

describe("passwordless Ops sign-in with the kill switch OFF (platform flag identity.operatorSignIn)", () => {
  let op: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  let withPassword: Awaited<ReturnType<typeof account>>;
  const password = "Correct-horse-battery-1";

  const gate = operatorSignInGate.read;
  beforeAll(async () => {
    // The kill switch turned off: replaced in this process only, never in the store.
    operatorSignInGate.read = async () => false;
    op = await account("flagop", "Olga Operator", null);
    member = await account("flagmem", "Mona Member", null);
    withPassword = await account("flagpw", "Paul Password", password);
    await support.ensurePreviewOperator({ userId: op.userId });
  });

  afterAll(() => {
    operatorSignInGate.read = gate;
  });

  // (a) the three routes -----------------------------------------------------------------------

  it("(a) the three /auth/operator-sign-in routes answer not found", async () => {
    const b = browser();
    const answers = [
      await call("requestOperatorSignIn", { email: op.email, challenge: b.challenge }),
      await call("operatorSignInWithLink", { token: "t".repeat(43), verifier: b.verifier }),
      await call("operatorSignInWithCode", {
        email: op.email,
        code: "123456",
        verifier: b.verifier,
      }),
    ];
    expect(answers.map((r) => r.status)).toEqual([404, 404, 404]);
  });

  it("a request for a roster member makes no row and sends no email while the switch is off", async () => {
    const b = browser();
    expect(
      await issueOperatorSignIn({ email: op.email, challenge: b.challenge, opsOrigin: "x" }),
    ).toBeNull();
    await call("requestOperatorSignIn", { email: op.email, challenge: b.challenge });
    const rows = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM operator_sign_in_requests WHERE user_id = ${op.uuid}`;
    expect(rows?.n).toBe(0);
    expect(devOutboxEntry(op.email)).toBeNull();
  });

  // (b) a passwordless session ---------------------------------------------------------------------

  it("(b) a passwordless session cannot reach the two-factor routes (SI-3) or step-up", async () => {
    const session = await getAuth().$context.then((c) =>
      c.internalAdapter.createSession(member.uuid),
    );
    const token = session!.token;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    // The account has two-step on (a TOTP secret and backup codes, as after an enrolment).
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${member.uuid}`;
    await db.exec`
      INSERT INTO "twoFactor" ("id", "secret", "backupCodes", "userId", verified)
      VALUES (${randomBytes(12).toString("hex")}, 'secret-unchanged', 'codes-unchanged', ${member.uuid}, true)`;

    for (const [route, body] of [
      ["enableTwoFactor", {}],
      ["disableTwoFactor", {}],
      ["generateBackupCodes", {}],
      ["getTOTPURI", {}],
    ] as const) {
      const r = await call(route, body, headers);
      expect(r.status, route).toBe(403);
    }
    const stored = await db.queryRow<{ secret: string; backupCodes: string; on: boolean }>`
      SELECT t."secret", t."backupCodes", u."twoFactorEnabled" AS "on"
      FROM "twoFactor" t JOIN "user" u ON u.id = t."userId" WHERE t."userId" = ${member.uuid}`;
    expect(stored).toEqual({
      secret: "secret-unchanged",
      backupCodes: "codes-unchanged",
      on: true,
    });

    // The step-up route needs a code the session cannot produce: it is refused and nothing is stamped.
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    await expect(
      identity.stepUp({ idempotencyKey: idem(), code: "123456" }, { authData: a }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const row = await db.queryRow<{ f: string | null }>`
      SELECT "secondFactor" AS f FROM session WHERE token = ${token}`;
    expect(row?.f ?? null).toBeNull();
  });

  // (c) Ops password sign-in is unchanged ----------------------------------------------------------

  it("(c) password sign-in and reset on the Ops origin work while the switch is off", async () => {
    expect(opsOrigin()).not.toBe("");
    const fromOps = new Headers({ origin: opsOrigin() });
    const signIn = await call("signInEmail", { email: withPassword.email, password }, fromOps);
    expect(signIn.status).toBe(200);
    expect(signIn.headers.getSetCookie().some((c) => /session_token=/.test(c))).toBe(true);
    const wrong = await call(
      "signInEmail",
      { email: withPassword.email, password: "not-the-password-9" },
      fromOps,
    );
    // A wrong password is an ordinary 401, not the Ops refusal (403 OPS_IS_PASSWORDLESS).
    expect(wrong.status).toBe(401);
    const reset = await call(
      "requestPasswordReset",
      { email: withPassword.email, redirectTo: `${opsOrigin()}/reset` },
      fromOps,
    );
    expect(reset.status).not.toBe(403);
  });

  it("(c) the console's typed code (/sign-in/email-otp) stays closed to the Ops origin while the switch is off", async () => {
    expect(await operatorSignInEnabled()).toBe(false);
    const fromOps = new Headers({ origin: opsOrigin() });
    const typed = await call(
      "signInEmailOTP",
      { email: withPassword.email, otp: "123456" },
      fromOps,
    );
    expect(typed.status).toBe(403);
    expect(typed.headers.getSetCookie().some((c) => /session_token=/.test(c))).toBe(false);
    expect(await errorCode(typed)).toBe("OPS_IS_PASSWORDLESS");
  });
});

describe("the flag reader trusts only an answer from the store (verdict S1)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetOperatorSignInFlagCache();
  });

  it("an answer that is not from the store is unknown, whatever `on` says", () => {
    expect(flagReadingOf({ on: false, source: "defaults" })).toBe("unknown");
    expect(flagReadingOf({ on: true, source: "defaults" })).toBe("unknown");
    expect(flagReadingOf({ on: true, source: "store" })).toBe(true);
    expect(flagReadingOf({ on: false, source: "store" })).toBe(false);
  });

  it("the store unreadable (the endpoint answers its default, it does not throw): unknown, not kept", async () => {
    resetOperatorSignInFlagCache();
    const answer = vi
      .spyOn(config, "platformCapabilityFlag")
      .mockResolvedValue({ on: false, source: "defaults" });
    const before = operatorSignInGate.read;
    try {
      operatorSignInGate.read = readOperatorSignInFlag;
      expect(await readOperatorSignInFlag()).toBe("unknown");
      // What grants stays dark (the guards only refuse and stay on whatever the flag says).
      expect(await operatorSignInEnabled()).toBe(false);
      // Not kept: each of those two reads asked the endpoint again.
      expect(answer).toHaveBeenCalledTimes(2);
      // The store's answer is taken at once ...
      answer.mockResolvedValue({ on: true, source: "store" });
      expect(await readOperatorSignInFlag()).toBe(true);
      expect(answer).toHaveBeenCalledTimes(3);
      // ... and that one is kept for the cache window (no fourth call).
      expect(await readOperatorSignInFlag()).toBe(true);
      expect(answer).toHaveBeenCalledTimes(3);
    } finally {
      operatorSignInGate.read = before;
    }
  });
});
