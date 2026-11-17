import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { consume } from "../../lib/rate-limit";
import { operatorFactorPresent, operatorFactorSatisfied } from "../../lib/support-access";
import { authAs, idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { signupAttempts } from "./cache";
import { db } from "./db";
import { forgetSupportCaches } from "./impersonation";
import { devOutboxEntry } from "./mailer";
import { forgetOperatorSession } from "./operator-session";
import {
  ENROL_START_PATHS,
  enrolmentDecision,
  enrolmentDecisionFor,
  FACTOR_MANAGE_PATHS,
  factorManageDecision,
  OPERATOR_PASSWORD_PATHS,
  OPERATOR_RESEND_SECONDS,
  OPERATOR_SIGN_IN_LIMITS,
  refusedOnOps,
} from "./operator-sign-in";
import { INVALID_CODE } from "./sign-in-code-rule";

/*
 * Sign-in to Ops without a password (R1-14, server): the console's typed code with an operator
 * rule on top. Only a roster member gets a code and the mail has no link; the code is typed on
 * the Ops origin and works there for the roster only, with the console's one refusal; a roster
 * account's password is refused on every origin with the wrong-password answer; the session a
 * code makes has no operator authority until a second factor is proved; a first factor can be
 * enrolled only by an invited operator, and enrolling it upgrades that same session.
 */

const OPS = "http://localhost:3300";
const OPS_HEADERS = () => new Headers({ origin: OPS });

async function account(label: string, name: string, password: string | null = null) {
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

type Api = Record<string, (input: unknown) => Promise<unknown>>;
const api = () => getAuth().api as unknown as Api;
/** Call a route as a browser would; the answer as a Response (status, body, cookies). */
const call = async (name: string, body: unknown, headers?: Headers): Promise<Response> => {
  try {
    return (await api()[name]!({ body, headers, asResponse: true })) as Response;
  } catch (e) {
    // A refusal from a before-hook is thrown by Better Auth's dispatcher and turned into a
    // response by its HTTP router; do the same here so the tests read what a browser reads.
    const err = e as {
      statusCode?: number;
      body?: unknown;
      headers?: ConstructorParameters<typeof Headers>[0];
    };
    if (typeof err.statusCode !== "number") throw e;
    return new Response(JSON.stringify(err.body ?? {}), {
      status: err.statusCode,
      headers: {
        ...Object.fromEntries(new Headers(err.headers)),
        "content-type": "application/json",
      },
    });
  }
};
const errorCode = async (r: Response) => ((await r.json()) as { code?: string }).code;
/** The session token a sign-in answer set (the cookie value before its signature). */
const tokenOf = (r: Response): string | null => {
  const c = r.headers.getSetCookie().find((x) => /session_token=/.test(x));
  const v = c?.split(";")[0]?.split("=").slice(1).join("=");
  return v ? decodeURIComponent(v).split(".")[0]! : null;
};

/** RFC 4648 base32 (no padding) back to the text it encodes. */
function base32Text(encoded: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of encoded.toUpperCase().replace(/=+$/, "")) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Ask for the Ops email and read the code from the local dev outbox. */
async function requestCode(email: string): Promise<string> {
  const r = await call("requestOperatorSignIn", { email });
  expect(r.status).toBe(200);
  return devOutboxEntry(email)!.code!;
}
/** Request, then type the code on the Ops origin: the session token. */
async function signInWithCode(email: string): Promise<string> {
  const code = await requestCode(email);
  const r = await call("signInEmailOTP", { email, otp: code }, OPS_HEADERS());
  expect(r.status).toBe(200);
  return tokenOf(r)!;
}

describe("Ops sign-in by emailed code", () => {
  let op: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    op = await account("opsin", "Olga Operator");
    member = await account("opmem", "Mona Member");
    await support.ensurePreviewOperator({ userId: op.userId });
  });

  it("only a roster member gets a code and an email; the answer is the same for everyone", async () => {
    const answers: { status: number; body: string; ms: number }[] = [];
    for (const email of [op.email, member.email, `${testSlug("nobody")}@example.test`]) {
      const started = Date.now();
      const r = await call("requestOperatorSignIn", { email });
      answers.push({ status: r.status, body: await r.text(), ms: Date.now() - started });
    }
    expect(new Set(answers.map((a) => `${a.status}:${a.body}`)).size).toBe(1);
    expect(answers[0]!.status).toBe(200);
    expect(JSON.parse(answers[0]!.body)).toEqual({
      ok: true,
      expiresInSeconds: 600,
      resendInSeconds: OPERATOR_RESEND_SECONDS,
    });
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(650);
      expect(a.ms).toBeLessThan(2_500);
    }
    expect(devOutboxEntry(member.email)).toBeNull();
    // Locally the email is read from the dev outbox: a code and no link.
    const sent = devOutboxEntry(op.email)!;
    expect(sent.kind).toBe("operator_sign_in");
    expect(sent.url).toBe("");
    expect(sent.code).toMatch(/^\d{6}$/);
  });

  it("a malformed request is refused the same way for any address", async () => {
    for (const email of ["", "not-an-email", "a@b"]) {
      const r = await call("requestOperatorSignIn", { email });
      expect(r.status, email).toBe(400);
      expect(await errorCode(r)).toBe("OPERATOR_SIGN_IN_BAD_REQUEST");
    }
  });

  it("the code is the console's: HMAC-stored, one row per address, a new request replaces it", async () => {
    const first = await requestCode(op.email);
    const rows = async () =>
      (
        await db.queryRow<{ n: number }>`
          SELECT count(*)::int AS n FROM verification WHERE identifier = ${`sign-in-otp-${op.email}`}`
      )?.n;
    expect(await rows()).toBe(1);
    const stored = await db.queryRow<{ value: string }>`
      SELECT value FROM verification WHERE identifier = ${`sign-in-otp-${op.email}`}`;
    expect(stored!.value).not.toContain(first);
    const second = await requestCode(op.email);
    expect(await rows()).toBe(1);
    if (second !== first) {
      const old = await call("signInEmailOTP", { email: op.email, otp: first }, OPS_HEADERS());
      expect(old.status).toBe(400);
      expect(await errorCode(old)).toBe(INVALID_CODE.code);
    }
  });

  it("typed on the Ops origin it signs in a roster member once, and the session has no operator authority", async () => {
    const code = await requestCode(op.email);
    const bad = await call(
      "signInEmailOTP",
      { email: op.email, otp: code === "000000" ? "000001" : "000000" },
      OPS_HEADERS(),
    );
    expect(bad.status).toBe(400);
    expect(await errorCode(bad)).toBe(INVALID_CODE.code);
    expect(tokenOf(bad)).toBeNull();
    const ok = await call("signInEmailOTP", { email: op.email, otp: code }, OPS_HEADERS());
    expect(ok.status).toBe(200);
    const token = tokenOf(ok)!;
    expect(token).toBeTruthy();
    // Single use.
    const again = await call("signInEmailOTP", { email: op.email, otp: code }, OPS_HEADERS());
    expect(again.status).toBe(400);
    forgetSupportCaches();
    await forgetOperatorSession();
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(a.userID).toBe(op.userId);
    expect(a.operator).toBe(true);
    // An emailed code is never a factor: the server refuses every operator action until one is proved.
    expect(a.secondFactor ?? null).toBeNull();
    expect(a.secondFactorAt ?? null).toBeNull();
    expect(operatorFactorPresent(a)).toBe(false);
    expect(operatorFactorSatisfied(a)).toBe(false);
    await expect(support.operatorFlags({ authData: a })).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await support.supportSession({ authData: a })).operatorFactor).toBe(false);
  });

  it("five wrong codes kill the code, even for the right one afterwards", async () => {
    const code = await requestCode(op.email);
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) {
      const r = await call("signInEmailOTP", { email: op.email, otp: wrong }, OPS_HEADERS());
      expect(r.status).toBe(400);
    }
    const late = await call("signInEmailOTP", { email: op.email, otp: code }, OPS_HEADERS());
    expect(late.status).toBe(400);
    expect(await errorCode(late)).toBe(INVALID_CODE.code);
  });

  it("on the Ops origin a code for a non-operator, and for an unknown address, is the same one refusal", async () => {
    // A member can get a code from the console's link request; it still does not open Ops.
    await call("signInMagicLink", { email: member.email, callbackURL: "http://localhost:3200/" });
    const memberCode = devOutboxEntry(member.email)?.code;
    const answers: string[] = [];
    for (const email of [member.email, `${testSlug("ghost")}@example.test`]) {
      const r = await call("signInEmailOTP", { email, otp: memberCode ?? "123456" }, OPS_HEADERS());
      expect(tokenOf(r)).toBeNull();
      answers.push(`${r.status}:${await r.text()}`);
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain(INVALID_CODE.code);
  });

  it("the request limits are per address", async () => {
    const email = `${testSlug("cool")}@example.test`;
    const first = await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.cooldown, email);
    const second = await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.cooldown, email);
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(false);
    expect(second.retryAfter).toBeGreaterThan(0);
    expect(second.retryAfter).toBeLessThanOrEqual(OPERATOR_RESEND_SECONDS);
    expect(
      (await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.cooldown, `x-${email}`)).allowed,
    ).toBe(true);
    for (let i = 0; i < OPERATOR_SIGN_IN_LIMITS.requestEmail.max; i++)
      expect(
        (await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.requestEmail, email)).allowed,
      ).toBe(true);
    expect(
      (await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.requestEmail, email)).allowed,
    ).toBe(false);
  });

  it("someone taken off the roster after asking is not signed in", async () => {
    const gone = await account("opgone", "Gail Gone");
    await support.ensurePreviewOperator({ userId: gone.userId });
    const code = await requestCode(gone.email);
    const boss = await account("opboss", "Rana Roster");
    await support.devAddOperator({ userId: boss.userId, capabilities: ["roster"] });
    await support.removeOperatorRoster(
      { userId: gone.userId, idempotencyKey: idem(), reason: "Left the operations team" },
      {
        authData: {
          ...authAs({ tenantID: null, userID: boss.userId, name: "Rana Roster" }),
          operator: true,
          secondFactor: "totp",
          secondFactorAt: new Date().toISOString(),
        },
      },
    );
    const res = await call("signInEmailOTP", { email: gone.email, otp: code }, OPS_HEADERS());
    expect(res.status).toBe(400);
    expect(tokenOf(res)).toBeNull();
  });

  // --- passwords ---------------------------------------------------------------------------------

  it("an operator's password never signs in, on any origin; the answer is a wrong password's", async () => {
    const password = "Correct-horse-battery-7-staple";
    const withPw = await account("oppw", "Pia Password", password);
    await support.ensurePreviewOperator({ userId: withPw.userId });
    const plain = await account("oppl", "Paul Plain", password);
    expect(OPERATOR_PASSWORD_PATHS).toContain("/sign-in/email");
    // An ordinary member's password still works.
    const fine = await call("signInEmail", { email: plain.email, password });
    expect(fine.status).toBe(200);
    // The operator's right password is refused, from the console, from Ops, and with no origin.
    const wrongOne = await call("signInEmail", {
      email: plain.email,
      password: "wrong-Password-1x",
    });
    expect(wrongOne.status).toBe(401);
    const wrongBody = await wrongOne.text();
    for (const headers of [
      undefined,
      new Headers({ origin: "https://auth.academorix.com" }),
      new Headers({ origin: OPS }),
    ]) {
      const r = await call("signInEmail", { email: withPw.email, password }, headers);
      // From the Ops origin the route is closed first (403); elsewhere it is a wrong password (401).
      expect(r.status, String(headers?.get("origin"))).toBe(
        headers?.get("origin") === OPS ? 403 : 401,
      );
      expect(tokenOf(r)).toBeNull();
      const body = await r.text();
      // From the Ops origin the route itself is closed first; elsewhere the answer is the
      // wrong-password answer, byte for byte.
      if (headers?.get("origin") !== OPS) expect(body).toBe(wrongBody);
    }
  });

  it("Ops closes the other routes that start a session or a sign-up, to the Ops origin only", async () => {
    for (const path of [
      "/sign-in/email",
      "/request-password-reset",
      "/reset-password",
      "/sign-in/magic-link",
    ]) {
      expect(refusedOnOps(path, OPS, OPS), path).toBe(true);
      expect(refusedOnOps(path, "https://auth.academorix.com", OPS), path).toBe(false);
      expect(refusedOnOps(path, null, OPS), path).toBe(false);
    }
    for (const path of [
      "/operator-sign-in/request",
      "/sign-in/email-otp",
      "/passkey/verify-authentication",
      "/sign-out",
      undefined,
    ])
      expect(refusedOnOps(path, OPS, OPS), String(path)).toBe(false);
    const fromOps = await call(
      "signInMagicLink",
      { email: op.email, callbackURL: OPS },
      OPS_HEADERS(),
    );
    expect(fromOps.status).toBe(403);
    expect(await errorCode(fromOps)).toBe("OPS_IS_PASSWORDLESS");
  });

  // --- enrolment ---------------------------------------------------------------------------------

  it("factorManageDecision: a factor on an operator's account changes only from a session that proved one", () => {
    expect(factorManageDecision({ operator: false, sessionFactor: null })).toBe("allow");
    expect(factorManageDecision({ operator: true, sessionFactor: null })).toBe("needs_factor");
    // An unreadable roster refuses.
    expect(factorManageDecision({ operator: null, sessionFactor: null })).toBe("needs_factor");
    expect(factorManageDecision({ operator: true, sessionFactor: "passkey" })).toBe("allow");
    expect(FACTOR_MANAGE_PATHS).toEqual(
      expect.arrayContaining([
        "/two-factor/generate-backup-codes",
        "/two-factor/get-totp-uri",
        "/two-factor/disable",
        "/passkey/delete-passkey",
      ]),
    );
  });

  it("an established operator's inbox alone cannot mint backup codes, read the authenticator secret, turn two-step off or get a reset link", async () => {
    const est = await account("opest", "Omar Established");
    await support.devAddOperator({ userId: est.userId, capabilities: ["support"] });
    // Established: an authenticator is already on the account.
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${est.uuid}`;
    const token = await signInWithCode(est.email);
    const headers = new Headers({ authorization: `Bearer ${token}` });
    for (const name of ["generateBackupCodes", "getTOTPURI", "disableTwoFactor"]) {
      const r = await call(name, {}, headers);
      expect(r.status, name).toBe(403);
      expect(await errorCode(r), name).toBe("OPERATOR_FACTOR_REQUIRED");
    }
    // The reset request gets the neutral answer and makes no token, on any origin.
    const reset = await call("requestPasswordReset", { email: est.email });
    expect(reset.status).toBe(200);
    const tokens = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM verification
      WHERE identifier LIKE 'reset-password:%' AND value = ${est.uuid}`;
    expect(tokens!.n).toBe(0);
  });

  it("enrolmentDecision: who may add a second factor", () => {
    const now = Date.parse("2026-11-13T12:00:00Z");
    const soon = "2026-11-14T12:00:00Z";
    const base = { operator: true, sessionFactor: null, hasFactor: false, enrolUntil: null, now };
    // A member's own business.
    expect(enrolmentDecision({ ...base, operator: false })).toBe("allow");
    // An established operator with no factor: an inbox is not enough.
    expect(enrolmentDecision(base)).toBe("not_invited");
    // Invited, inside the window.
    expect(enrolmentDecision({ ...base, enrolUntil: soon })).toBe("allow");
    expect(enrolmentDecision({ ...base, enrolUntil: "2026-11-13T11:59:59Z" })).toBe("not_invited");
    expect(enrolmentDecision({ ...base, enrolUntil: "not a date" })).toBe("not_invited");
    // An operator who has a factor but did not prove one on this session (an email link only):
    // never, even while "invited".
    expect(enrolmentDecision({ ...base, hasFactor: true })).toBe("not_invited");
    expect(enrolmentDecision({ ...base, hasFactor: true, enrolUntil: soon })).toBe("not_invited");
    // A session that proved a factor may add another.
    expect(enrolmentDecision({ ...base, hasFactor: true, sessionFactor: "passkey" })).toBe("allow");
  });

  it("an established operator without a factor cannot enrol by email alone; an invited one can, and the enrolment upgrades the session", async () => {
    // `op` was put on the roster directly: established (no invite window), no factor.
    const token = await signInWithCode(op.email);
    const headers = new Headers({ authorization: `Bearer ${token}` });
    const session = await db.queryRow<{ id: string; userId: string }>`
      SELECT id, "userId" FROM session WHERE token = ${token}`;
    expect(await enrolmentDecisionFor({ userId: session!.userId, secondFactor: null })).toBe(
      "not_invited",
    );
    const refused = await call("enableTwoFactor", {}, headers);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
    // The same guard stands in front of adding a passkey.
    expect(ENROL_START_PATHS).toEqual(
      expect.arrayContaining([
        "/two-factor/enable",
        "/passkey/generate-register-options",
        "/passkey/verify-registration",
      ]),
    );

    // A roster holder invites them again (what a factor reset does): seven days to enrol.
    const invited = await account("opinv", "Ines Invited");
    await support.devAddOperator({ userId: invited.userId, capabilities: ["support"] });
    expect((await support.isOperator({ userId: invited.userId })).enrolUntil).not.toBeNull();
    const token2 = await signInWithCode(invited.email);
    const h2 = new Headers({ authorization: `Bearer ${token2}` });
    // No password on the account: two-step can still be turned on (allowPasswordless).
    const enable = await call("enableTwoFactor", {}, h2);
    expect(enable.status).toBe(200);
    const { totpURI, backupCodes } = (await enable.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(backupCodes.length).toBeGreaterThan(0);
    // The URI carries the secret base32-encoded; `generateTOTP` wants the secret itself.
    const secret = base32Text(new URL(totpURI).searchParams.get("secret")!);
    const generated = await call("generateTOTP", { secret });
    const { code } = (await generated.json()) as { code: string };
    // Before the code is confirmed the session is still without a factor.
    forgetSupportCaches();
    await forgetOperatorSession();
    expect(operatorFactorPresent(await resolveAuth({ authorization: `Bearer ${token2}` }))).toBe(
      false,
    );
    const verify = await call("verifyTOTP", { code }, h2);
    expect(verify.status).toBe(200);
    // Confirming the code proved possession: this same session now opens Ops, no sign-out.
    const token3 = tokenOf(verify) ?? token2;
    forgetSupportCaches();
    await forgetOperatorSession();
    const a = await resolveAuth({ authorization: `Bearer ${token3}` });
    expect(a.secondFactor).toBe("totp");
    expect(operatorFactorSatisfied(a)).toBe(true);
    // First use with a factor ends the invited state.
    await support.supportSession({ authData: a });
    expect((await support.isOperator({ userId: invited.userId })).enrolUntil).toBeNull();
  });

  it("a member who is not an operator enrols as before, and a wrong code upgrades nothing", async () => {
    const email = member.email;
    const session = await getAuth().$context.then((c) =>
      c.internalAdapter.createSession(member.uuid),
    );
    const headers = new Headers({ authorization: `Bearer ${session!.token}` });
    const enable = await call("enableTwoFactor", {}, headers);
    expect(enable.status, email).toBe(200);
    const wrong = await call("verifyTOTP", { code: "000000" }, headers);
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    const row = await db.queryRow<{ f: string | null }>`
      SELECT "secondFactor" AS f FROM session WHERE token = ${session!.token}`;
    expect(row?.f ?? null).toBeNull();
  });
});
