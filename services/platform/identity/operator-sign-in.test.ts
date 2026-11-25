/* oxlint-disable vitest/no-disabled-tests -- typed sign-in code not mounted on launch; see ACA-2246 */
import { createHash, createHmac, randomBytes } from "node:crypto";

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
  issueOperatorSignIn,
  operatorSignInPlugin,
  OPERATOR_CODE_MAX_ATTEMPTS,
  OPERATOR_RESEND_SECONDS,
  OPERATOR_SIGN_IN_LIMITS,
  PASSWORDLESS_FACTOR_PATHS,
  freshStrongProof,
  passwordlessFactorDecision,
  redeemOperatorCode,
  redeemOperatorLink,
  bearerSessionToken,
  refusedOnOps,
  sessionTokenSignature,
} from "./operator-sign-in";

/*
 * Passwordless sign-in to Ops: one email with a link and a code, bound to the browser that
 * asked; single use, ten minutes, five wrong tries; no roster disclosure; the session it makes
 * has no operator authority until a second factor is proved; a first factor can be enrolled
 * only by an invited operator, and enrolling it upgrades that same session.
 */

const OPS = "http://localhost:3300";
const sha = (v: string) => createHash("sha256").update(v).digest("base64url");
/** A browser: the verifier it keeps and the challenge it sends. */
const browser = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: sha(verifier) };
};

async function account(label: string, name: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name,
    password: null,
    givenName: name.split(" ")[0]!,
    familyName: name.split(" ")[1] ?? "Test",
  });
  return { email, userId: u.userId, uuid: fromPublicId("user", u.userId) };
}

type Api = Record<string, (input: unknown) => Promise<unknown>>;
const api = () => getAuth().api as unknown as Api;
/**
 * Call a plugin route as a browser would; the answer as a Response (status, body, cookies). Better Auth 1.7 throws its
 * APIError for a refusal even with `asResponse`, so the refusal is read as the answer it would be over HTTP.
 */
const call = async (name: string, body: unknown, headers?: Headers): Promise<Response> => {
  try {
    return (await api()[name]!({ body, headers, asResponse: true })) as Response;
  } catch (e) {
    const err = e as { statusCode?: number; body?: unknown };
    if (typeof err.statusCode !== "number") throw e;
    return new Response(JSON.stringify(err.body ?? {}), { status: err.statusCode });
  }
};
const errorCode = async (r: Response) => ((await r.json()) as { code?: string }).code;
/** The session token a sign-in answer set (the cookie value before its signature). */
const tokenOf = (r: Response): string | null => {
  const c = r.headers.getSetCookie().find((x) => /session_token=/.test(x));
  const v = c?.split(";")[0]?.split("=").slice(1).join("=");
  return v ? decodeURIComponent(v).split(".")[0]! : null;
};

/**
 * The six-digit code an authenticator app shows now for the `secret` of a totpURI (RFC 6238, SHA-1, 30 s). The URI
 * carries the secret base32-encoded; Better Auth's own `generateTOTP` takes the RAW secret, so feeding it the URI's
 * value yields a code that is "Invalid" (the test did that and failed at verify).
 */
function totpNow(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

describe("passwordless Ops sign-in", () => {
  let op: Awaited<ReturnType<typeof account>>;
  let member: Awaited<ReturnType<typeof account>>;
  const issue = (email: string, challenge: string) =>
    issueOperatorSignIn({ email, challenge, opsOrigin: OPS });
  const live = async (uuid: string) =>
    (
      await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM operator_sign_in_requests
        WHERE user_id = ${uuid} AND used_at IS NULL AND expires_at > now()`
    )?.n ?? 0;

  beforeAll(async () => {
    op = await account("opsin", "Olga Operator");
    member = await account("opmem", "Mona Member");
    await support.ensurePreviewOperator({ userId: op.userId });
  });

  // --- no roster disclosure ---------------------------------------------------------------

  it("only a roster member gets a row and an email; the answer is the same for everyone", async () => {
    const b = browser();
    const answers: { status: number; body: string; ms: number }[] = [];
    for (const email of [op.email, member.email, `${testSlug("nobody")}@example.test`]) {
      const started = Date.now();
      const r = await call("requestOperatorSignIn", { email, challenge: b.challenge });
      answers.push({ status: r.status, body: await r.text(), ms: Date.now() - started });
    }
    expect(new Set(answers.map((a) => `${a.status}:${a.body}`)).size).toBe(1);
    expect(answers[0]!.status).toBe(200);
    expect(JSON.parse(answers[0]!.body)).toEqual({
      ok: true,
      expiresInSeconds: 600,
      resendInSeconds: OPERATOR_RESEND_SECONDS,
    });
    // The same floor either way (the roster member's row and email are not waited for past it).
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(650);
      expect(a.ms).toBeLessThan(2_500);
    }
    expect(await live(op.uuid)).toBe(1);
    expect(await live(member.uuid)).toBe(0);
    expect(devOutboxEntry(member.email)).toBeNull();
    // Locally the email is read from the dev outbox: a link with only an opaque token, and a code.
    const sent = devOutboxEntry(op.email)!;
    expect(sent.kind).toBe("operator_sign_in");
    expect(sent.url).toMatch(/^http:\/\/localhost:3300\/sign-in\/link#t=[A-Za-z0-9_-]{43}$/);
    expect(sent.code).toMatch(/^\d{6}$/);
    expect(sent.url).not.toContain(op.email);
  });

  it("a malformed request is refused the same way for any address", async () => {
    const r1 = await call("requestOperatorSignIn", { email: "not-an-email", challenge: "x" });
    const r2 = await call("requestOperatorSignIn", { email: op.email, challenge: "too-short" });
    expect([r1.status, r2.status]).toEqual([400, 400]);
    expect(await issue(member.email, browser().challenge)).toBeNull();
    expect(await issue("nobody@example.test", browser().challenge)).toBeNull();
  });

  // --- the link -----------------------------------------------------------------------------

  it("the link works once, only in the browser that asked, and a new request voids it", async () => {
    const b = browser();
    const first = (await issue(op.email, b.challenge))!;
    // Another browser: refused, and the row stays for the asking tab.
    expect(await redeemOperatorLink(first.token, browser().verifier)).toEqual({
      refusal: "other_browser",
    });
    expect(await live(op.uuid)).toBe(1);
    // A new request voids the earlier link and code.
    const second = (await issue(op.email, b.challenge))!;
    expect(await redeemOperatorLink(first.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorCode(op.email, first.code, b.verifier)).toMatchObject({
      refusal: "invalid",
    });
    expect(await redeemOperatorLink(second.token, b.verifier)).toEqual({ userId: op.uuid });
    // Single use, and it used up the code too.
    expect(await redeemOperatorLink(second.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorCode(op.email, second.code, b.verifier)).toEqual({
      refusal: "invalid",
    });
    expect(await redeemOperatorLink("no-such-token", b.verifier)).toEqual({ refusal: "invalid" });
  });

  it("a link past its ten minutes is refused", async () => {
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    await db.exec`UPDATE operator_sign_in_requests SET expires_at = now() - interval '1 second' WHERE id = ${r.requestId}`;
    expect(await redeemOperatorLink(r.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorCode(op.email, r.code, b.verifier)).toEqual({ refusal: "invalid" });
  });

  it("a link tried from other browsers five times is void for everyone", async () => {
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    for (let i = 0; i < OPERATOR_CODE_MAX_ATTEMPTS; i++)
      expect(await redeemOperatorLink(r.token, browser().verifier)).toEqual({
        refusal: "other_browser",
      });
    expect(await redeemOperatorLink(r.token, b.verifier)).toEqual({ refusal: "invalid" });
  });

  // --- the code -----------------------------------------------------------------------------

  it("the code signs in from the asking tab, once, and uses up the link", async () => {
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    // Another browser typing the right code has no row to match.
    expect(await redeemOperatorCode(op.email, r.code, browser().verifier)).toEqual({
      refusal: "invalid",
    });
    // The right code for someone else's address, or an unknown one: the same refusal.
    expect(await redeemOperatorCode(member.email, r.code, b.verifier)).toEqual({
      refusal: "invalid",
    });
    expect(await redeemOperatorCode("nobody@example.test", r.code, b.verifier)).toEqual({
      refusal: "invalid",
    });
    expect(await redeemOperatorCode(op.email, r.code, b.verifier)).toEqual({ userId: op.uuid });
    expect(await redeemOperatorCode(op.email, r.code, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorLink(r.token, b.verifier)).toEqual({ refusal: "invalid" });
  });

  it("five wrong codes void the request, even for the right code afterwards", async () => {
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    const wrong = r.code === "000000" ? "111111" : "000000";
    for (let i = 1; i <= OPERATOR_CODE_MAX_ATTEMPTS; i++)
      expect(await redeemOperatorCode(op.email, wrong, b.verifier)).toEqual({
        refusal: i < OPERATOR_CODE_MAX_ATTEMPTS ? "invalid" : "void",
      });
    expect(await redeemOperatorCode(op.email, r.code, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorLink(r.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await live(op.uuid)).toBe(0);
  });

  it("only the hashes are stored", async () => {
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    const row = await db.queryRow<{ link_hash: string; code_hash: string; challenge: string }>`
      SELECT link_hash, code_hash, challenge FROM operator_sign_in_requests WHERE id = ${r.requestId}`;
    expect(JSON.stringify(row)).not.toContain(r.token);
    expect(JSON.stringify(row)).not.toContain(r.code);
    expect(row!.link_hash).toBe(sha(r.token));
    expect(row!.challenge).toBe(b.challenge);
  });

  it("resend cooldown and the request limits are per address", async () => {
    const email = `${testSlug("cool")}@example.test`;
    const first = await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.cooldown, email);
    const second = await consume(signupAttempts, OPERATOR_SIGN_IN_LIMITS.cooldown, email);
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(false);
    expect(second.retryAfter).toBeGreaterThan(0);
    expect(second.retryAfter).toBeLessThanOrEqual(OPERATOR_RESEND_SECONDS);
    // Another address is not held back by it.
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

  it("the endpoints themselves take the cooldown, the address cap and the network cap (limits on)", async () => {
    const counts = new Map<string, number>();
    const counter = {
      async increment(k: { bucket: string; key: string; window: number }, by: number) {
        const id = `${k.bucket}/${k.key}/${k.window}`;
        counts.set(id, (counts.get(id) ?? 0) + by);
        return counts.get(id)!;
      },
      async get() {
        return undefined;
      },
    } as unknown as typeof signupAttempts;
    const plugin = operatorSignInPlugin({
      opsOrigin: () => OPS,
      counter,
      limits: true,
      clientIp: (h) => h?.get("x-test-ip") ?? "unknown",
    });
    const request = plugin.endpoints.requestOperatorSignIn as unknown as (i: unknown) => Promise<{
      ok: boolean;
    }>;
    const ask = (email: string, ip: string) =>
      request({
        body: { email, challenge: browser().challenge },
        headers: new Headers({ "x-test-ip": ip }),
      }).then(
        () => 200,
        (e: { statusCode?: number }) => e.statusCode ?? 500,
      );
    const email = `${testSlug("wire")}@example.test`;
    expect(await ask(email, "203.0.113.1")).toBe(200);
    // The second ask of the same address inside the cooldown is refused, from any network.
    expect(await ask(email, "203.0.113.2")).toBe(429);
    // One network asking for many addresses is stopped at its own cap.
    const results = await Promise.all(
      Array.from({ length: OPERATOR_SIGN_IN_LIMITS.requestIp.max + 2 }, (_, i) =>
        ask(`${testSlug(`net${i}`)}@example.test`, "203.0.113.9"),
      ),
    );
    expect(results.filter((s) => s === 429).length).toBeGreaterThanOrEqual(2);
  });

  // --- the session it makes -------------------------------------------------------------------

  it("the routes set a session cookie, and that session has no operator authority", async () => {
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    const other = await call("operatorSignInWithLink", {
      token: r.token,
      verifier: browser().verifier,
    });
    expect(other.status).toBe(403);
    expect(await errorCode(other)).toBe("OPERATOR_LINK_OTHER_BROWSER");
    expect(tokenOf(other)).toBeNull();

    const bad = await call("operatorSignInWithCode", {
      email: op.email,
      code: "12345",
      verifier: b.verifier,
    });
    expect(bad.status).toBe(403);
    expect(await errorCode(bad)).toBe("OPERATOR_SIGN_IN_INVALID_CODE");

    const ok = await call("operatorSignInWithCode", {
      email: op.email,
      code: r.code,
      verifier: b.verifier,
    });
    expect(ok.status).toBe(200);
    const token = tokenOf(ok)!;
    expect(token).toBeTruthy();
    forgetSupportCaches();
    await forgetOperatorSession();
    const a = await resolveAuth({ authorization: `Bearer ${token}` });
    expect(a.userID).toBe(op.userId);
    expect(a.operator).toBe(true);
    // An email link or code is never a factor.
    expect(a.secondFactor ?? null).toBeNull();
    expect(a.secondFactorAt ?? null).toBeNull();
    expect(operatorFactorPresent(a)).toBe(false);
    expect(operatorFactorSatisfied(a)).toBe(false);
    await expect(support.operatorFlags({ authData: a })).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect((await support.supportSession({ authData: a })).operatorFactor).toBe(false);
  });

  it("someone taken off the roster after asking is not signed in", async () => {
    const gone = await account("opgone", "Gail Gone");
    await support.ensurePreviewOperator({ userId: gone.userId });
    const b = browser();
    const r = (await issue(gone.email, b.challenge))!;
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
    const res = await call("operatorSignInWithLink", { token: r.token, verifier: b.verifier });
    expect(res.status).toBe(403);
    expect(tokenOf(res)).toBeNull();
  });

  it("Ops is passwordless: password, magic-link and reset routes are closed to the Ops origin only", async () => {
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
      "/passkey/verify-authentication",
      "/sign-out",
      undefined,
    ])
      expect(refusedOnOps(path, OPS, OPS), String(path)).toBe(false);
    const fromOps = await call(
      "signInEmail",
      { email: op.email, password: "not-a-real-password-1" },
      new Headers({ origin: OPS }),
    );
    expect(fromOps.status).toBe(403);
    expect(await errorCode(fromOps)).toBe("OPS_IS_PASSWORDLESS");
  });

  // typed sign-in code not mounted on launch (CTO: launch identity wins, 25 Nov); see ACA-2246
  describe.skip("the academy console's typed code is not an Ops way in (K4)", () => {
    const CONSOLE = "http://localhost:3200";
    /** Ask for the console's sign-in email as a browser would; the code and that browser's cookie. */
    const consoleCode = async (email: string) => {
      const r = await call(
        "signInMagicLink",
        { email, callbackURL: `${CONSOLE}/sign-in` },
        new Headers(),
      );
      expect(r.status, await r.clone().text()).toBe(200);
      const cookie = r.headers
        .getSetCookie()
        .filter((c) => c.includes("sign_in_code_browser"))
        .map((c) => c.split(";")[0])
        .join("; ");
      return { code: devOutboxEntry(email)!.code!, cookie };
    };

    it("K4-1: /sign-in/email-otp is refused on the Ops origin only", () => {
      expect(refusedOnOps("/sign-in/email-otp", OPS, OPS)).toBe(true);
      expect(refusedOnOps("/sign-in/email-otp", CONSOLE, OPS)).toBe(false);
      expect(refusedOnOps("/sign-in/email-otp", null, OPS)).toBe(false);
    });

    it("K4-2: a valid code typed on the Ops origin is refused and makes no session", async () => {
      const { code, cookie } = await consoleCode(member.email);
      const r = await call(
        "signInEmailOTP",
        { email: member.email, otp: code },
        new Headers({ origin: OPS, cookie }),
      );
      expect(r.status).toBe(403);
      expect(tokenOf(r)).toBeNull();
    });

    it("K4-3: the Ops refusal says nothing about the code: right and wrong answer the same", async () => {
      const { code, cookie } = await consoleCode(member.email);
      const wrong = code === "000000" ? "000001" : "000000";
      const answer = async (otp: string) => {
        const r = await call(
          "signInEmailOTP",
          { email: member.email, otp },
          new Headers({ origin: OPS, cookie }),
        );
        return `${r.status}:${await r.text()}`;
      };
      expect(await answer(code)).toBe(await answer(wrong));
    });

    it("K4-4: the code refused on Ops is not spent: it still signs in on the console", async () => {
      const { code, cookie } = await consoleCode(member.email);
      await call(
        "signInEmailOTP",
        { email: member.email, otp: code },
        new Headers({ origin: OPS, cookie }),
      );
      const ok = await call(
        "signInEmailOTP",
        { email: member.email, otp: code },
        new Headers({ origin: CONSOLE, cookie }),
      );
      expect(ok.status).toBe(200);
      expect(tokenOf(ok)).toBeTruthy();
    });
  });

  // --- enrolment -------------------------------------------------------------------------------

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

  it("passwordlessFactorDecision: changing a factor needs a fresh passkey or code (N8, wave 9)", () => {
    const roster = { hasPassword: false, operator: true, allowed: true };
    for (const path of [
      "/two-factor/disable",
      "/two-factor/get-totp-uri",
      "/two-factor/generate-backup-codes",
    ]) {
      // An emailed-link session alone (no fresh proof): never.
      expect(
        passwordlessFactorDecision({ ...roster, path, hasFactor: true, freshProof: false }),
      ).toBe("step_up");
      expect(
        passwordlessFactorDecision({ ...roster, path, hasFactor: true, freshProof: true }),
      ).toBe("allow");
    }
    // Enabling over an existing factor is a change too; a first enrolment is not.
    expect(
      passwordlessFactorDecision({ ...roster, path: "/two-factor/enable", hasFactor: true }),
    ).toBe("step_up");
    expect(
      passwordlessFactorDecision({ ...roster, path: "/two-factor/enable", hasFactor: false }),
    ).toBe("allow");
    // The roster rule still comes first.
    expect(
      passwordlessFactorDecision({
        ...roster,
        operator: false,
        path: "/two-factor/disable",
        freshProof: true,
      }),
    ).toBe("refuse");
  });

  it("freshStrongProof: a passkey or the authenticator, within the step-up window", () => {
    const now = Date.parse("2026-11-19T12:00:00Z");
    const at = (min: number) => new Date(now - min * 60_000);
    expect(freshStrongProof({ secondFactor: "passkey", secondFactorAt: at(2) }, now)).toBe(true);
    expect(freshStrongProof({ secondFactor: "totp", secondFactorAt: at(9) }, now)).toBe(true);
    expect(freshStrongProof({ secondFactor: "totp", secondFactorAt: at(11) }, now)).toBe(false);
    // A backup code or no factor (an emailed link) is not as strong as the factor itself.
    expect(freshStrongProof({ secondFactor: "backup_code", secondFactorAt: at(1) }, now)).toBe(
      false,
    );
    expect(freshStrongProof({ secondFactor: null, secondFactorAt: null }, now)).toBe(false);
  });

  it("passwordlessFactorDecision: no password, roster only, while the setting is on (N8)", () => {
    const base = { hasPassword: false, operator: true, allowed: true };
    expect(passwordlessFactorDecision(base)).toBe("allow");
    // Off on the platform: nobody without a password.
    expect(passwordlessFactorDecision({ ...base, allowed: false })).toBe("refuse");
    // A member with no password (magic link, social): never.
    expect(passwordlessFactorDecision({ ...base, operator: false })).toBe("refuse");
    // A password is asked by the library itself, whoever holds it.
    expect(passwordlessFactorDecision({ ...base, operator: false, hasPassword: true })).toBe(
      "allow",
    );
    expect(passwordlessFactorDecision({ hasPassword: true, operator: false, allowed: false })).toBe(
      "allow",
    );
    expect(PASSWORDLESS_FACTOR_PATHS).toEqual([
      "/two-factor/enable",
      "/two-factor/disable",
      "/two-factor/get-totp-uri",
      "/two-factor/generate-backup-codes",
    ]);
  });

  describe("a Bearer header names a session: the guard may read it, the stamp may not (verdict O1)", () => {
    const cookiesOf = (r: Response) =>
      r.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
    const secondFactorOf = async (token: string) =>
      (await db.queryRow<{
        f: string | null;
      }>`SELECT "secondFactor" AS f FROM session WHERE token = ${token}`)!.f;

    /** An ordinary account with a password and an authenticator, signed out again: what the attacker owns. */
    async function attacker() {
      const email = `${testSlug("atk")}@example.test`;
      const password = "Correct-horse-battery-1";
      await identity.createUser({
        email,
        name: "Ann Attacker",
        password,
        givenName: "Ann",
        familyName: "Attacker",
      });
      const first = await call("signInEmail", { email, password });
      const cookie = new Headers({ cookie: cookiesOf(first) });
      const enable = await call("enableTwoFactor", { password }, cookie);
      expect(enable.status).toBe(200);
      const { totpURI } = (await enable.json()) as { totpURI: string };
      const secret = new URL(totpURI).searchParams.get("secret")!;
      expect((await call("verifyTOTP", { code: totpNow(secret) }, cookie)).status).toBe(200);
      return { email, password, secret };
    }

    async function operatorSession(who: { email: string } = op) {
      const b = browser();
      const r = (await issue(who.email, b.challenge))!;
      const signedIn = await call("operatorSignInWithLink", {
        token: r.token,
        verifier: b.verifier,
      });
      return { token: tokenOf(signedIn)!, cookie: cookiesOf(signedIn) };
    }

    /**
     * An operator who HAS a second factor, so the stamp's own check ("the factor is on the account") passes: the
     * case that matters, because only then could a wrongly aimed stamp upgrade an email-link session.
     */
    async function operatorWithAuthenticator(label: string) {
      const target = await account(label, "Ora Authenticator");
      await support.ensurePreviewOperator({ userId: target.userId });
      await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${target.uuid}`;
      await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
        VALUES (${`tf-${target.uuid}`}, ${"sentinel-secret"}, ${"sentinel-codes"}, ${target.uuid}, true)`;
      return target;
    }

    it("(1) a wrong-signature Bearer of an operator's session leaves that session unstamped", async () => {
      const atk = await attacker();
      const victim = await operatorSession(await operatorWithAuthenticator("opauth1"));
      expect(await secondFactorOf(victim.token)).toBeNull();
      // The attacker's own sign-in stops at the second factor (a two-factor cookie), then finishes it with their own
      // correct code while the header names the operator's session with a signature that is wrong.
      const step1 = await call("signInEmail", { email: atk.email, password: atk.password });
      const twoFactorCookie = cookiesOf(step1);
      const headers = new Headers({
        cookie: twoFactorCookie,
        authorization: `Bearer ${victim.token}.${sha("not the signature")}`,
      });
      const done = await call("verifyTOTP", { code: totpNow(atk.secret) }, headers);
      expect(done.status).toBe(200); // the attacker's own sign-in completes
      expect(await secondFactorOf(victim.token)).toBeNull(); // the operator's session is not stamped
    });

    it("(2) the same call with a correctly signed token of that session, when the operator has an authenticator, still stamps nothing", async () => {
      // The attacker holds the operator's emailed-link session and their own authenticator.
      const atk = await attacker();
      const victim = await operatorSession(await operatorWithAuthenticator("opauth2"));
      const secret = (await getAuth().$context).secret;
      const signed = `${victim.token}.${sessionTokenSignature(secret, victim.token)}`;
      const step1 = await call("signInEmail", { email: atk.email, password: atk.password });
      const headers = new Headers({
        cookie: cookiesOf(step1),
        authorization: `Bearer ${signed}`,
      });
      await call("verifyTOTP", { code: totpNow(atk.secret) }, headers);
      // Whatever the endpoint answered, the code proven was the attacker's, not the operator's: no stamp.
      expect(await secondFactorOf(victim.token)).toBeNull();
    });

    it("(3) the before guard still refuses a Bearer caller who may not enrol, signed or bare, and sends a bad signature on", async () => {
      const victim = await operatorSession();
      const secret = (await getAuth().$context).secret;
      const signed = `${victim.token}.${sessionTokenSignature(secret, victim.token)}`;
      for (const bearer of [victim.token, signed]) {
        const refused = await call(
          "enableTwoFactor",
          {},
          new Headers({ authorization: `Bearer ${bearer}` }),
        );
        expect(refused.status, bearer).toBe(403);
        expect(await errorCode(refused)).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
      }
      // A wrong signature is no session, as for the library: the guard has nothing to judge and the endpoint
      // answers "not signed in" (it never gets a 200).
      const bad = await call(
        "enableTwoFactor",
        {},
        new Headers({ authorization: `Bearer ${victim.token}.${sha("wrong")}` }),
      );
      expect(bad.status).toBe(401);
    });

    it("(4) the guard takes a token the library signed: the session cookie of a real sign-in, sent as a Bearer header (verdict O2)", async () => {
      const b = browser();
      const r = (await issue(op.email, b.challenge))!;
      const signedIn = await call("operatorSignInWithLink", {
        token: r.token,
        verifier: b.verifier,
      });
      // The cookie value exactly as the library signed it: the signature is standard base64 WITH padding.
      const cookie = signedIn.headers.getSetCookie().find((x) => /session_token=/.test(x))!;
      const value = decodeURIComponent(cookie.split(";")[0]!.split("=").slice(1).join("="));
      expect(value).toMatch(/\.[A-Za-z0-9+/]+=*$/);
      const refused = await call(
        "enableTwoFactor",
        {},
        new Headers({ authorization: `Bearer ${value}` }),
      );
      expect(refused.status).toBe(403);
      expect(await errorCode(refused)).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
    });

    it("(O4) end to end over every Bearer header form: for a not-invited operator none answers 200 on enableTwoFactor", async () => {
      const b = browser();
      const r = (await issue(op.email, b.challenge))!;
      const signedIn = await call("operatorSignInWithLink", {
        token: r.token,
        verifier: b.verifier,
      });
      // The real, library-signed cookie value of this session: token, a dot, a standard padded base64 signature.
      const cookie = signedIn.headers.getSetCookie().find((x) => /session_token=/.test(x))!;
      const signed = decodeURIComponent(cookie.split(";")[0]!.split("=").slice(1).join("="));
      const [token, standard] = signed.split(".") as [string, string];
      const base64url = standard.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      // Header forms that name this session, which the guard must refuse (403, not invited) ...
      const naming: [string, string][] = [
        ["bare token", `Bearer ${token}`],
        ["signed, standard base64 (the cookie's value)", `Bearer ${signed}`],
        ["signed, base64url", `Bearer ${token}.${base64url}`],
        ["URL-encoded", `Bearer ${encodeURIComponent(signed)}`],
        ["lower-case scheme", `bearer ${signed}`],
        ["upper-case scheme", `BEARER ${signed}`],
        ["spaces around the token", `Bearer   ${signed}   `],
      ];
      for (const [form, header] of naming) {
        const refused = await call("enableTwoFactor", {}, new Headers({ authorization: header }));
        expect(refused.status, form).toBe(403);
        expect(await errorCode(refused), form).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
      }
      // ... and forms that do not name it cleanly, which must not get a 200 either.
      const others: [string, string][] = [
        ["an extra part", `Bearer ${signed}.extra`],
        ["a wrong signature", `Bearer ${token}.${sha("wrong")}`],
        ["an empty signature", `Bearer ${token}.`],
        ["no token", "Bearer "],
        ["another scheme", `Basic ${signed}`],
      ];
      for (const [form, header] of others) {
        const answered = await call("enableTwoFactor", {}, new Headers({ authorization: header }));
        expect(answered.status, form).not.toBe(200);
      }
    });

    it("bearerSessionToken: a bare token, a token with its signature in base64 or base64url, never a wrong, missing or extra one", async () => {
      const secret = (await getAuth().$context).secret;
      const standard = createHmac("sha256", secret).update("tok").digest("base64"); // padded
      const url = sessionTokenSignature(secret, "tok");
      expect(bearerSessionToken("Bearer tok", secret)).toBe("tok");
      expect(bearerSessionToken(`Bearer tok.${standard}`, secret)).toBe("tok");
      expect(bearerSessionToken(`Bearer tok.${url}`, secret)).toBe("tok");
      expect(bearerSessionToken(`bearer ${encodeURIComponent(`tok.${standard}`)}`, secret)).toBe(
        "tok",
      );
      expect(bearerSessionToken(`Bearer tok.${sha("wrong")}`, secret)).toBeNull();
      expect(bearerSessionToken("Bearer tok.", secret)).toBeNull();
      expect(bearerSessionToken(`Bearer tok.${url}.extra`, secret)).toBeNull();
      expect(bearerSessionToken(null, secret)).toBeNull();
      expect(bearerSessionToken("Basic abc", secret)).toBeNull();
    });
  });

  it("an established operator without a factor cannot enrol by email alone; an invited one can, and the enrolment upgrades the session", async () => {
    // `op` was put on the roster directly: established (no invite window), no factor.
    const b = browser();
    const r = (await issue(op.email, b.challenge))!;
    const signedIn = await call("operatorSignInWithLink", { token: r.token, verifier: b.verifier });
    const token = tokenOf(signedIn)!;
    const headers = new Headers({ authorization: `Bearer ${token}` });
    const session = await db.queryRow<{ id: string; userId: string }>`
      SELECT id, "userId" FROM session WHERE token = ${token}`;
    expect(await enrolmentDecisionFor({ userId: session!.userId, secondFactor: null })).toBe(
      "not_invited",
    );
    const refused = await call("enableTwoFactor", {}, headers);
    expect(refused.status).toBe(403);
    expect(await errorCode(refused)).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
    // (`headers` above is a Bearer token, a phone or a script: Better Auth turns the header into a cookie only after
    // every before-hook has run, so the guard reads the token itself.)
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
    const b2 = browser();
    const r2 = (await issue(invited.email, b2.challenge))!;
    const in2 = await call("operatorSignInWithCode", {
      email: invited.email,
      code: r2.code,
      verifier: b2.verifier,
    });
    const token2 = tokenOf(in2)!;
    const h2 = new Headers({ authorization: `Bearer ${token2}` });
    // No password on the account: two-step can still be turned on (allowPasswordless).
    const enable = await call("enableTwoFactor", {}, h2);
    expect(enable.status).toBe(200);
    const { totpURI, backupCodes } = (await enable.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(backupCodes.length).toBeGreaterThan(0);
    const code = totpNow(new URL(totpURI).searchParams.get("secret")!);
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

  it("a member with no password is refused the authenticator routes (N8)", async () => {
    const session = await getAuth().$context.then((c) =>
      c.internalAdapter.createSession(member.uuid),
    );
    const headers = new Headers({ authorization: `Bearer ${session!.token}` });
    const enable = await call("enableTwoFactor", {}, headers);
    expect(enable.status).toBe(403);
    expect(await enable.text()).toContain("PASSWORD_REQUIRED_FOR_FACTOR");
  });

  it("a member who is not an operator enrols with their password, and a wrong code upgrades nothing", async () => {
    const email = `${testSlug("oppw")}@example.test`;
    const password = "a-long-member-password";
    const u = await identity.createUser({
      email,
      name: "Pia Password",
      password,
      givenName: "Pia",
      familyName: "Password",
    });
    const session = await getAuth().$context.then((c) =>
      c.internalAdapter.createSession(fromPublicId("user", u.userId)),
    );
    const headers = new Headers({ authorization: `Bearer ${session!.token}` });
    const enable = await call("enableTwoFactor", { password }, headers);
    expect(enable.status, email).toBe(200);
    const wrong = await call("verifyTOTP", { code: "000000" }, headers);
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    const row = await db.queryRow<{ f: string | null }>`
      SELECT "secondFactor" AS f FROM session WHERE token = ${session!.token}`;
    expect(row?.f ?? null).toBeNull();
  });
});
