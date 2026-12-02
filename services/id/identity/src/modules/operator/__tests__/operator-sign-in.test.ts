import { createHash, createHmac, generateKeyPairSync, randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { identity, support } from "~encore/clients";

import { consume } from "#lib/rate-limit";
import { operatorFactorPresent, operatorFactorSatisfied } from "#lib/support-access";
import { authAs, idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../../identity/services/auth.service";
import { getAuth } from "../../identity/services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { forgetSupportCaches } from "../../identity/actions/impersonation.action";
import { devOutboxEntry } from "../../identity/services/mailer.service";
import { forgetOperatorSession } from "../services/operator-session.service";
import {
  ACCOUNT_CHANGE_PATHS,
  ENROL_START_PATHS,
  enrolmentDecision,
  FACTOR_BOUND_PATHS,
  factorBoundDecision,
  freshEnough,
  operatorSignInGate,
  operatorSignInPlugin,
  enrolmentDecisionFor,
  passwordlessFactorDecision,
  PASSWORDLESS_TWO_FACTOR_PATHS,
  isOperatorSessionFactor,
  issueOperatorSignIn,
  OPERATOR_CODE_MAX_ATTEMPTS,
  OPERATOR_LIVE_ROWS,
  OPERATOR_RESEND_SECONDS,
  OPERATOR_SIGN_IN_LIMITS,
  OPS_ALWAYS_REFUSED_PATHS,
  OPS_REFUSED_PATHS,
  operatorLimitKey,
  redeemOperatorCode,
  redeemOperatorLink,
  bearerSessionToken,
  refusedOnOps,
  sessionTokenSignature,
} from "../services/operator-sign-in.service";
import { CODE_SIGN_IN_PATH } from "../../sign_in/functions/sign-in-code-rule.function";

/*
 * Passwordless sign-in to Ops: one email with a link and a code, bound to the browser that
 * asked; single use, ten minutes, five wrong tries; no roster disclosure; the session it makes
 * has no operator authority until a second factor is proved; a first factor can be enrolled
 * only by an invited operator, and enrolling it upgrades that same session.
 *
 * The feature ships dark behind the platform flag `identity.operatorSignIn` (ACA-777):
 * operator-sign-in-flag.test.ts proves the off state on the real default; here it is switched on
 * in this process only (`operatorSignInGate`). With it on, an account with no password manages
 * two-step only when it is on the Ops roster (verdict SI-3).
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
/** One field of a JSON answer, read without a cast. */
const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;
const stringsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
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

/** Just enough CBOR for a WebAuthn attestation object: ints, byte and text strings, maps. */
type Cbor = number | string | Uint8Array | Map<Cbor, Cbor>;
function cbor(v: Cbor): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 0xff]);
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") {
    const b = Buffer.from(v, "utf8");
    return Buffer.concat([head(3, b.length), b]);
  }
  if (v instanceof Uint8Array) return Buffer.concat([head(2, v.length), Buffer.from(v)]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

/**
 * A registration response from a software authenticator ("none" attestation, a fresh P-256 key,
 * user present + verified): what a browser hands back after `navigator.credentials.create`.
 */
function softwareAttestation(challenge: string, rpId: string, origin: string) {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const cose = cbor(
    new Map<Cbor, Cbor>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x, "base64url")],
      [-3, Buffer.from(jwk.y, "base64url")],
    ]),
  );
  const credentialId = randomBytes(16);
  const counter = Buffer.alloc(4);
  const idLength = Buffer.alloc(2);
  idLength.writeUInt16BE(credentialId.length);
  const authData = Buffer.concat([
    createHash("sha256").update(rpId).digest(),
    Buffer.from([0x45]), // UP | UV | AT
    counter,
    Buffer.alloc(16), // AAGUID
    idLength,
    credentialId,
    cose,
  ]);
  const attestationObject = cbor(
    new Map<Cbor, Cbor>([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", authData],
    ]),
  );
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: "webauthn.create", challenge, origin, crossOrigin: false }),
  );
  const id = credentialId.toString("base64url");
  return {
    id,
    rawId: id,
    type: "public-key",
    authenticatorAttachment: "platform",
    clientExtensionResults: {},
    response: {
      clientDataJSON: clientDataJSON.toString("base64url"),
      attestationObject: attestationObject.toString("base64url"),
      transports: ["internal"],
    },
  };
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

  const realGate = operatorSignInGate.read;
  afterAll(() => {
    operatorSignInGate.read = realGate;
  });

  /** An operator of its own: the live-row counts below are about one account, so they must not see the others'. */
  const freshOperator = async (label: string) => {
    const o = await account(label, "Fresh Operator");
    await support.ensurePreviewOperator({ userId: o.userId });
    return o;
  };

  beforeAll(async () => {
    operatorSignInGate.read = async () => true;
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

  it("a wrong typed code answers alike after the same floor for a roster member with a live request, one without, a member and a stranger (ACA-1042, follow-up 129)", async () => {
    const b = browser();
    const sent = (await issue(op.email, b.challenge))!;
    const wrong = sent.code === "000001" ? "000002" : "000001";
    const answers: { status: number; body: string; ms: number }[] = [];
    for (const [email, verifier] of [
      [op.email, b.verifier], // a live row: the miss is counted
      [op.email, browser().verifier], // the roster member, another browser: no row matches
      [member.email, b.verifier], // an account off the roster
      [`${testSlug("nobody2")}@example.test`, b.verifier], // no account
    ] as const) {
      const started = Date.now();
      const r = await call("operatorSignInWithCode", { email, code: wrong, verifier });
      answers.push({ status: r.status, body: await r.text(), ms: Date.now() - started });
    }
    expect(new Set(answers.map((a) => `${a.status}:${a.body}`)).size).toBe(1);
    expect(answers[0]!.status).toBe(403);
    // The floor is the property; the ceiling is loose for a loaded 4-core runner and only catches an answer that
    // never comes back.
    for (const a of answers) {
      expect(a.ms).toBeGreaterThanOrEqual(650);
      expect(a.ms).toBeLessThan(8_000);
    }
  });

  // --- the link -----------------------------------------------------------------------------

  it("the link works once, only in the browser that asked, and a new request voids it", async () => {
    const own = await freshOperator("opfresh");
    const b = browser();
    const first = (await issue(own.email, b.challenge))!;
    // Another browser: refused, and the row stays for the asking tab.
    expect(await redeemOperatorLink(first.token, browser().verifier)).toEqual({
      refusal: "other_browser",
    });
    expect(await live(own.uuid)).toBe(1);
    // A new request voids the earlier link and code.
    const second = (await issue(own.email, b.challenge))!;
    expect(await redeemOperatorLink(first.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorCode(own.email, first.code, b.verifier)).toMatchObject({
      refusal: "invalid",
    });
    expect(await redeemOperatorLink(second.token, b.verifier)).toEqual({ userId: own.uuid });
    // Single use, and it used up the code too.
    expect(await redeemOperatorLink(second.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorCode(own.email, second.code, b.verifier)).toEqual({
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
    const own = await freshOperator("opfresh");
    const b = browser();
    const r = (await issue(own.email, b.challenge))!;
    const wrong = r.code === "000000" ? "111111" : "000000";
    for (let i = 1; i <= OPERATOR_CODE_MAX_ATTEMPTS; i++)
      expect(await redeemOperatorCode(own.email, wrong, b.verifier)).toEqual({
        refusal: i < OPERATOR_CODE_MAX_ATTEMPTS ? "invalid" : "void",
      });
    expect(await redeemOperatorCode(own.email, r.code, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await redeemOperatorLink(r.token, b.verifier)).toEqual({ refusal: "invalid" });
    expect(await live(own.uuid)).toBe(0);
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

  it("a stranger's requests and wrong codes from another network do not use up the operator's allowance (CN-7, CN-8)", async () => {
    const email = `${testSlug("net")}@example.test`;
    const stranger = operatorLimitKey(email, "203.0.113.9");
    const operator = operatorLimitKey(email, "198.51.100.4");
    expect(stranger).not.toBe(operator);
    // The stranger burns the whole per-address-and-network allowance for the request and the typed code...
    for (const rule of [
      OPERATOR_SIGN_IN_LIMITS.cooldown,
      OPERATOR_SIGN_IN_LIMITS.requestEmail,
      OPERATOR_SIGN_IN_LIMITS.attemptEmail,
    ]) {
      for (let i = 0; i < rule.max; i++) await consume(signupAttempts, rule, stranger);
      expect((await consume(signupAttempts, rule, stranger)).allowed, rule.bucket).toBe(false);
      // ... and the operator, from their own network, is untouched.
      expect((await consume(signupAttempts, rule, operator)).allowed, rule.bucket).toBe(true);
    }
    // The same network is still limited (nothing was removed), and an unknown network falls back to the address.
    expect(operatorLimitKey(email, "unknown")).toBe(email);
    // Nothing is counted per address across networks (that would be a lockout a stranger fills from two networks).
    expect(Object.keys(OPERATOR_SIGN_IN_LIMITS)).not.toContain("requestEmailAll");
  });

  it("the network of a limit is the /64 for IPv6 and the IPv4 under a mapped address, so rotating gains nothing", () => {
    const email = `${testSlug("v6")}@example.test`;
    expect(operatorLimitKey(email, "2001:db8:1:2::1")).toBe(
      operatorLimitKey(email, "2001:db8:1:2:aaaa:bbbb:cccc:dddd"),
    );
    expect(operatorLimitKey(email, "2001:db8:1:2::1")).not.toBe(
      operatorLimitKey(email, "2001:db8:1:3::1"),
    );
    expect(operatorLimitKey(email, "::ffff:203.0.113.9")).toBe(
      operatorLimitKey(email, "203.0.113.9"),
    );
    // The network comes first: the shared counter's Worker-egress rule reads the part before the first `|`.
    expect(operatorLimitKey(email, "203.0.113.9").startsWith("203.0.113.9|")).toBe(true);
  });

  /*
   * The routes themselves, with the limits ON (the test app switches them off locally): the wiring of the keys is
   * what the readers asked to be proved, so a revert of a handler to the address alone fails here.
   */
  describe("the routes with the limits on", () => {
    const ipHeader = "x-test-network";
    const limited = operatorSignInPlugin({
      opsOrigin: () => OPS,
      counter: signupAttempts,
      limits: true,
      clientIp: (h) => h?.get(ipHeader) ?? "unknown",
    });
    const hit = async (
      name: "requestOperatorSignIn" | "operatorSignInWithCode",
      body: unknown,
      ip: string,
    ) => {
      try {
        const r = (await (limited.endpoints[name] as (c: unknown) => Promise<Response>)({
          body,
          headers: new Headers({ [ipHeader]: ip }),
          asResponse: true,
        })) as Response;
        return { status: r.status, code: undefined as string | undefined };
      } catch (e) {
        const err = e as { statusCode?: number; body?: { code?: string } };
        if (typeof err.statusCode !== "number") throw e;
        return { status: err.statusCode, code: err.body?.code };
      }
    };

    it("a stranger's request does not use up the operator's resend allowance", async () => {
      const email = `${testSlug("route")}@example.test`;
      const b = browser();
      expect(
        (await hit("requestOperatorSignIn", { email, challenge: b.challenge }, "203.0.113.9"))
          .status,
      ).toBe(200);
      // The same network asking again within the cooldown is held back ...
      expect(
        (await hit("requestOperatorSignIn", { email, challenge: b.challenge }, "203.0.113.9"))
          .status,
      ).toBe(429);
      // ... and the operator, from their own network, is not.
      expect(
        (await hit("requestOperatorSignIn", { email, challenge: b.challenge }, "198.51.100.4"))
          .status,
      ).toBe(200);
      // Nor does a stranger rotating inside one /64 get a fresh allowance.
      expect(
        (await hit("requestOperatorSignIn", { email, challenge: b.challenge }, "2001:db8:9:9::1"))
          .status,
      ).toBe(200);
      expect(
        (await hit("requestOperatorSignIn", { email, challenge: b.challenge }, "2001:db8:9:9::2"))
          .status,
      ).toBe(429);
    });

    it("a stranger's wrong codes do not use up the operator's typed-code allowance", async () => {
      const email = `${testSlug("codes")}@example.test`;
      const body = { email, code: "000000", verifier: browser().verifier };
      for (let i = 0; i < OPERATOR_SIGN_IN_LIMITS.attemptEmail.max; i++)
        expect((await hit("operatorSignInWithCode", body, "203.0.113.50")).status).toBe(403);
      expect((await hit("operatorSignInWithCode", body, "203.0.113.50")).status).toBe(429);
      // The operator, from another network, still gets an answer about their code, not a 429.
      expect((await hit("operatorSignInWithCode", body, "198.51.100.77")).status).toBe(403);
    }, 60_000);
  });

  it("a stranger's request for the operator's address does not void the operator's live code and link", async () => {
    const own = await freshOperator("opfresh");
    const operator = browser();
    const mine = (await issue(own.email, operator.challenge))!;
    // A stranger asks for the same address from another browser: the operator's row stays live and works.
    await issue(own.email, browser().challenge);
    expect(await live(own.uuid)).toBe(2);
    expect(await redeemOperatorCode(own.email, mine.code, operator.verifier)).toEqual({
      userId: own.uuid,
    });
  });

  it("the live requests of an account are capped: the newest stay, older ones are voided", async () => {
    const own = await freshOperator("opfresh");
    const first = browser();
    const oldest = (await issue(own.email, first.challenge))!;
    for (let i = 0; i < OPERATOR_LIVE_ROWS; i++) await issue(own.email, browser().challenge);
    expect(await live(own.uuid)).toBe(OPERATOR_LIVE_ROWS);
    expect(await redeemOperatorLink(oldest.token, first.verifier)).toEqual({ refusal: "invalid" });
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
      CODE_SIGN_IN_PATH,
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

  it("the console's typed code (/sign-in/email-otp) is closed to the Ops origin with the switch on", async () => {
    // The hook matches on OPS_REFUSED_PATHS only: a path kept closed whatever the flag says must be in it too, or
    // the always-refused entry does nothing.
    expect(OPS_ALWAYS_REFUSED_PATHS).toContain(CODE_SIGN_IN_PATH);
    for (const path of OPS_ALWAYS_REFUSED_PATHS) {
      expect(OPS_REFUSED_PATHS, path).toContain(path);
      expect(refusedOnOps(path, OPS, OPS), path).toBe(true);
    }
    const fromOps = await call(
      "signInEmailOTP",
      { email: op.email, otp: "123456" },
      new Headers({ origin: OPS }),
    );
    expect(fromOps.status).toBe(403);
    expect(fromOps.headers.getSetCookie().some((c) => /session_token=/.test(c))).toBe(false);
    expect(await errorCode(fromOps)).toBe("OPS_IS_PASSWORDLESS");
    // Without the Ops origin the route is the console's own: whatever it answers, it is not the Ops refusal.
    const elsewhere = await call(
      "signInEmailOTP",
      { email: op.email, otp: "123456" },
      new Headers(),
    );
    expect(await errorCode(elsewhere)).not.toBe("OPS_IS_PASSWORDLESS");
  });

  // --- enrolment -------------------------------------------------------------------------------

  it("isOperatorSessionFactor: only totp, a backup code and a passkey count; an emailed code never does", () => {
    for (const f of ["totp", "backup_code", "passkey"])
      expect(isOperatorSessionFactor(f)).toBe(true);
    for (const f of ["email_code", "", "sso", null, undefined])
      expect(isOperatorSessionFactor(f)).toBe(false);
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
    // An emailed step-up code (`email_code`) is a mailbox proof, never an operator factor: a session
    // stamped with it is still a session with no factor (not allowed while not invited).
    expect(enrolmentDecision({ ...base, hasFactor: true, sessionFactor: "email_code" })).toBe(
      "not_invited",
    );
    expect(enrolmentDecision({ ...base, sessionFactor: "email_code" })).toBe("not_invited");
    // A session that proved a factor may add another.
    expect(enrolmentDecision({ ...base, hasFactor: true, sessionFactor: "passkey" })).toBe("allow");
  });

  // --- ACA-2432: factor-bound routes and the upgrade after enrolment ----------------------------

  it("factorBoundDecision: for the accounts it covers, an existing factor needs a session that proved one", () => {
    const covered = { covered: true, hasFactor: true, sessionFactor: null };
    expect(factorBoundDecision({ ...covered, hasFactor: false })).toBe("allow");
    expect(factorBoundDecision(covered)).toBe("factor_required");
    expect(factorBoundDecision({ ...covered, sessionFactor: "totp" })).toBe("allow");
    // A member with a password: Better Auth's own password check, unchanged.
    expect(factorBoundDecision({ ...covered, covered: false })).toBe("allow");
    // Turning two-step on with no password: Better Auth's freshness rule, on the session's age.
    const now = Date.parse("2026-11-26T12:00:00Z");
    expect(freshEnough(new Date(now - 60_000), 86_400, now)).toBe(true);
    expect(freshEnough(new Date(now - 86_400_000), 86_400, now)).toBe(false);
    expect(freshEnough(new Date(now - 9 * 86_400_000), 0, now)).toBe(true);
    expect(FACTOR_BOUND_PATHS).toEqual(
      expect.arrayContaining([
        "/two-factor/get-totp-uri",
        "/two-factor/generate-backup-codes",
        "/two-factor/view-backup-codes",
        "/two-factor/disable",
        "/passkey/generate-register-options",
        "/passkey/verify-registration",
        "/passkey/delete-passkey",
      ]),
    );
    // No after-hook of ours writes a session's second factor any more.
    const plugin = operatorSignInPlugin({
      opsOrigin: () => OPS,
      counter: signupAttempts,
      limits: false,
      clientIp: () => "unknown",
    }) as { hooks: { after?: unknown[] } };
    expect(plugin.hooks.after ?? []).toEqual([]);
  });

  describe("an account with no password and a factor (ACA-2432)", () => {
    const factorOf = async (token: string) =>
      (
        await db.queryRow<{ f: string | null }>`
        SELECT "secondFactor" AS f FROM session WHERE token = ${token}`
      )?.f ?? null;
    /** A plain session (an emailed code or link makes one like it): no second factor. */
    const plainSession = async (uuid: string) => {
      const s = await getAuth().$context.then((c) => c.internalAdapter.createSession(uuid));
      return { token: s!.token, headers: new Headers({ authorization: `Bearer ${s!.token}` }) };
    };

    /** First-time passwordless enrolment, end to end: the session that turned it on counts it. */
    async function enrolled(label: string, operator = true) {
      const who = await account(label, "Pat Passwordless");
      // An operator invited to the roster (seven days to enrol), like one added by email.
      if (operator) await support.devAddOperator({ userId: who.userId, capabilities: ["support"] });
      const first = await plainSession(who.uuid);
      const enable = await call("enableTwoFactor", {}, first.headers);
      expect(enable.status).toBe(200);
      const { totpURI } = (await enable.json()) as { totpURI: string };
      const secret = new URL(totpURI).searchParams.get("secret")!;
      const verify = await call("verifyTOTP", { code: totpNow(secret) }, first.headers);
      expect(verify.status).toBe(200);
      // Turning it on replaced the session; the new one carries the factor (session hook).
      const proved = tokenOf(verify)!;
      expect(proved).not.toBe(first.token);
      expect(await factorOf(proved)).toBe("totp");
      const row = await db.queryRow<{ on: boolean }>`
        SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${who.uuid}`;
      expect(row?.on).toBe(true);
      return { ...who, secret, proved };
    }

    it("first-time passwordless enrolment works end to end for an invited operator and counts for that session", async () => {
      const who = await enrolled("pwless1op", true);
      expect(await factorOf(who.proved)).toBe("totp");
    });

    it("SI-3: an account with no password that is not on the roster manages no two-step at all", async () => {
      const who = await account("si3mem", "Mo Member");
      const plain = await plainSession(who.uuid);
      expect(PASSWORDLESS_TWO_FACTOR_PATHS).toEqual(
        expect.arrayContaining([
          "/two-factor/enable",
          "/two-factor/disable",
          "/two-factor/get-totp-uri",
        ]),
      );
      expect(PASSWORDLESS_TWO_FACTOR_PATHS).not.toContain("/two-factor/verify-totp");
      // ACA-2764: backup codes are every account's; identity answers those routes itself.
      expect(PASSWORDLESS_TWO_FACTOR_PATHS).not.toContain("/two-factor/generate-backup-codes");
      for (const route of ["enableTwoFactor", "getTOTPURI", "disableTwoFactor"] as const) {
        const r = await call(route, {}, plain.headers);
        expect(r.status, route).toBe(403);
        expect(await errorCode(r), route).toBe("OPERATOR_PASSWORDLESS_ROSTER_ONLY");
      }
      // With no factor there are no codes to make (and nothing about the account changes).
      const noFactor = await call("generateBackupCodes", {}, plain.headers);
      expect(noFactor.status).toBe(400);
      expect(await errorCode(noFactor)).toBe("NO_SECOND_FACTOR");
      const row = await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM "twoFactor" WHERE "userId" = ${who.uuid}`;
      expect(row?.n ?? 0).toBe(0);
    });

    it("ACA-2764: a passkey-only member with no password makes new backup codes after a fresh passkey", async () => {
      const who = await account("si3pkcodes", "Pia Passkey");
      await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
        VALUES (${`pk-si3-${who.uuid}`}, ${"test-public-key"}, ${who.uuid}, ${`cred-si3-${who.uuid}`}, 0, 'multiDevice', true)`;
      const s = await plainSession(who.uuid);
      // A session alone (no factor proved) is refused by identity's own rule, never by SI-3.
      const stale = await call("generateBackupCodes", {}, s.headers);
      expect(stale.status).toBe(403);
      expect(await errorCode(stale)).toBe("SECOND_FACTOR_REQUIRED");
      await db.exec`UPDATE session SET "secondFactor" = 'passkey', "secondFactorAt" = now()
        WHERE token = ${s.token}`;
      const made = await call("generateBackupCodes", {}, s.headers);
      expect(made.status).toBe(200);
      const body: unknown = await made.json();
      const codes: unknown =
        body !== null && typeof body === "object" ? Reflect.get(body, "backupCodes") : null;
      expect(Array.isArray(codes) ? codes.length : 0).toBe(10);
    });

    it("SI-3: with the flag off, an invited operator with no password is refused two-step too", async () => {
      const who = await account("si3off", "Otto Off");
      await support.devAddOperator({ userId: who.userId, capabilities: ["support"] });
      const before = operatorSignInGate.read;
      try {
        operatorSignInGate.read = async () => false;
        const r = await call("enableTwoFactor", {}, (await plainSession(who.uuid)).headers);
        expect(r.status).toBe(403);
        expect(await errorCode(r)).toBe("OPERATOR_PASSWORDLESS_ROSTER_ONLY");
        // An unreadable flag is not on.
        operatorSignInGate.read = async () => "unknown";
        const u = await call("enableTwoFactor", {}, (await plainSession(who.uuid)).headers);
        expect(await errorCode(u)).toBe("OPERATOR_PASSWORDLESS_ROSTER_ONLY");
      } finally {
        operatorSignInGate.read = before;
      }
      // Flag on: the same operator turns it on with no password.
      expect(
        (await call("enableTwoFactor", {}, (await plainSession(who.uuid)).headers)).status,
      ).toBe(200);
    });

    it("passwordlessFactorDecision: a password always; without one, the roster and the flag", () => {
      for (const [hasPassword, onRoster, flagOn, want] of [
        [true, false, false, true],
        [false, true, true, true],
        [false, true, false, false],
        [false, false, true, false],
        [false, false, false, false],
      ] as const)
        expect(passwordlessFactorDecision({ hasPassword, onRoster, flagOn })).toBe(want);
    });

    // An operator only: a member with no password never gets an authenticator (SI-3, above).
    it("a session that proved no factor is refused every factor-bound route (operator)", async () => {
      const operator = true;
      const who = await enrolled("pwless2op", operator);
      const plain = await plainSession(who.uuid);
      for (const [route, body] of [
        ["getTOTPURI", {}],
        ["generateBackupCodes", {}],
        ["disableTwoFactor", {}],
        ["enableTwoFactor", {}],
      ] as const) {
        const r = await call(route, body, plain.headers);
        expect(r.status, route).toBe(403);
        // An operator's re-key and secret read meet the enrolment guard first; both refuse.
        const code = await errorCode(r);
        expect(
          (route === "enableTwoFactor" || route === "getTOTPURI") && operator
            ? code === "OPERATOR_ENROLMENT_NOT_INVITED" || code === "SECOND_FACTOR_REQUIRED"
            : code === "SECOND_FACTOR_REQUIRED",
          `${route}: ${code}`,
        ).toBe(true);
      }
      // `view-backup-codes` has no HTTP route in Better Auth 1.7 (server-only); it is listed anyway.
      expect(FACTOR_BOUND_PATHS).toContain("/two-factor/view-backup-codes");
      // Nothing changed: two-step is still on, and the session that proved it may read the secret.
      const proved = new Headers({ authorization: `Bearer ${who.proved}` });
      expect((await call("getTOTPURI", {}, proved)).status).toBe(200);
    });

    it("an emailed-code session plus a code for an authenticator already on stays without a factor", async () => {
      const who = await enrolled("pwless3op", true);
      // The operator's own way in: the emailed code, from the tab that asked.
      const b = browser();
      const r = (await issue(who.email, b.challenge))!;
      const signedIn = await call("operatorSignInWithCode", {
        email: who.email,
        code: r.code,
        verifier: b.verifier,
      });
      const emailOnly = tokenOf(signedIn)!;
      expect(await factorOf(emailOnly)).toBeNull();
      const headers = new Headers({ authorization: `Bearer ${emailOnly}` });
      const verify = await call("verifyTOTP", { code: totpNow(who.secret) }, headers);
      expect(verify.status).toBeLessThan(500);
      expect(await factorOf(emailOnly)).toBeNull();
      // And it made no other session that counts for this request.
      const fresh = tokenOf(verify);
      const freshFactor = fresh && fresh !== emailOnly ? await factorOf(fresh) : null;
      expect(freshFactor).toBeNull();
      // That is what step-up is for (a destructive-action check), not this route.
      forgetSupportCaches();
      await forgetOperatorSession();
      expect(
        operatorFactorSatisfied(await resolveAuth({ authorization: `Bearer ${emailOnly}` })),
      ).toBe(false);
    });

    /** A browser adding a passkey with this session (a software authenticator stands in). */
    async function addPasskey(headers: Headers): Promise<{ id: string; userId: string }> {
      const options = await getAuth().api.generatePasskeyRegistrationOptions({
        headers,
        returnHeaders: true,
      });
      const challengeCookie = options.headers
        .getSetCookie()
        .map((c) => c.split(";")[0]!)
        .find((c) => c.includes("passkey"))!;
      const { challenge, rp } = options.response as { challenge: string; rp: { id: string } };
      return (await getAuth().api.verifyPasskeyRegistration({
        headers: new Headers({
          authorization: headers.get("authorization")!,
          cookie: challengeCookie,
          origin: OPS,
        }),
        body: { response: softwareAttestation(challenge, rp.id, OPS) },
      })) as { id: string; userId: string };
    }
    const passkeysOf = async (uuid: string) =>
      (
        await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM passkey WHERE "userId" = ${uuid}`
      )?.n ?? 0;

    it("a passkey registration leaves the session without a second factor", async () => {
      const invited = await account("pkreg", "Ines Passkey");
      await support.devAddOperator({ userId: invited.userId, capabilities: ["support"] });
      const s = await plainSession(invited.uuid);
      const registered = await addPasskey(s.headers);
      expect(registered.userId).toBe(invited.uuid);
      expect(await passkeysOf(invited.uuid)).toBe(1);
      expect(await factorOf(s.token)).toBeNull();
    });

    it("an operator's emailed-code session can neither add nor remove a passkey once a factor exists", async () => {
      const who = await enrolled("pkop", true);
      const b = browser();
      const r = (await issue(who.email, b.challenge))!;
      const signedIn = await call("operatorSignInWithCode", {
        email: who.email,
        code: r.code,
        verifier: b.verifier,
      });
      const emailOnly = new Headers({ authorization: `Bearer ${tokenOf(signedIn)!}` });
      const options = await call("generatePasskeyRegistrationOptions", undefined, emailOnly);
      expect(options.status).toBe(403);
      const remove = await call("deletePasskey", { id: "any" }, emailOnly);
      expect(remove.status).toBe(403);
      expect(await errorCode(remove)).toBe("SECOND_FACTOR_REQUIRED");
      expect(await passkeysOf(who.uuid)).toBe(0);
    });

    it("(ACA-2438) an operator's emailed-code session cannot rename a passkey; the session that proved a factor can", async () => {
      expect(FACTOR_BOUND_PATHS).toContain("/passkey/update-passkey");
      const who = await enrolled("pkrename", true);
      const proved = new Headers({ authorization: `Bearer ${who.proved}` });
      const added = await addPasskey(proved);
      const nameOf = async () =>
        (
          await db.queryRow<{ name: string | null }>`
          SELECT name FROM passkey WHERE id = ${added.id}`
        )?.name ?? null;
      const before = await nameOf();
      const b = browser();
      const r = (await issue(who.email, b.challenge))!;
      const signedIn = await call("operatorSignInWithCode", {
        email: who.email,
        code: r.code,
        verifier: b.verifier,
      });
      const emailOnly = new Headers({ authorization: `Bearer ${tokenOf(signedIn)!}` });
      const refused = await call("updatePasskey", { id: added.id, name: "Mallory" }, emailOnly);
      expect(refused.status).toBe(403);
      expect(await errorCode(refused)).toBe("SECOND_FACTOR_REQUIRED");
      expect(await nameOf()).toBe(before);
      // The session that proved the authenticator renames it.
      const renamed = await call("updatePasskey", { id: added.id, name: "Work laptop" }, proved);
      expect(renamed.status).toBe(200);
      expect(await nameOf()).toBe("Work laptop");
    });

    it("a passwordless member's first passkey needs a fresh emailed code; another, or a removal, needs a session that proved a factor", async () => {
      // No factor yet (ACA-2769 D1): a plain session alone may not plant the first passkey ...
      const first = await account("pkfirst", "Fay First");
      const bare = await plainSession(first.uuid);
      const planted = await call("generatePasskeyRegistrationOptions", undefined, bare.headers);
      expect(planted.status).toBe(403);
      expect(await errorCode(planted)).toBe("SECOND_FACTOR_REQUIRED");
      expect(await passkeysOf(first.uuid)).toBe(0);
      // ... a session that confirmed with the emailed code a moment ago may (what the step-up stamps).
      const confirmed = await plainSession(first.uuid);
      await db.exec`
        UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
        WHERE token = ${confirmed.token}`;
      expect((await addPasskey(confirmed.headers)).userId).toBe(first.uuid);
      expect(await passkeysOf(first.uuid)).toBe(1);

      // A factor (that first passkey) is on: a plain (emailed-link) session may not add or remove one.
      // (A member with no password cannot turn on an authenticator at all: SI-3.)
      const who = first;
      const plain = await plainSession(who.uuid);
      const options = await call("generatePasskeyRegistrationOptions", undefined, plain.headers);
      expect(options.status).toBe(403);
      expect(await errorCode(options)).toBe("SECOND_FACTOR_REQUIRED");
      const remove = await call("deletePasskey", { id: "any" }, plain.headers);
      expect(remove.status).toBe(403);
      expect(await errorCode(remove)).toBe("SECOND_FACTOR_REQUIRED");

      // A session that proved the passkey (the session hook records "passkey" after
      // /passkey/verify-authentication) adds one and removes it.
      const provedSession = await plainSession(who.uuid);
      await db.exec`
        UPDATE session SET "secondFactor" = 'passkey', "secondFactorAt" = now()
        WHERE token = ${provedSession.token}`;
      const proved = provedSession.headers;
      const added = await addPasskey(proved);
      expect(added.userId).toBe(who.uuid);
      expect(await passkeysOf(who.uuid)).toBe(2);
      expect((await call("deletePasskey", { id: added.id }, proved)).status).toBe(200);
      expect(await passkeysOf(who.uuid)).toBe(1);
    });

    it("an operator whose window lapsed with a set-up never confirmed can neither read its secret nor finish it", async () => {
      // Invited, started the authenticator, stopped before the first code.
      const who = await account("pklapse", "Lou Lapsed");
      await support.devAddOperator({ userId: who.userId, capabilities: ["support"] });
      const started = await call("enableTwoFactor", {}, (await plainSession(who.uuid)).headers);
      expect(started.status).toBe(200);
      const secret = new URL(
        ((await started.json()) as { totpURI: string }).totpURI,
      ).searchParams.get("secret")!;
      const pending = await db.queryRow<{ verified: boolean | null; on: boolean | null }>`
        SELECT t.verified, u."twoFactorEnabled" AS on
        FROM "twoFactor" t JOIN "user" u ON u.id = t."userId" WHERE t."userId" = ${who.uuid}`;
      // Not confirmed (Better Auth leaves it unset until the first code).
      expect(pending?.verified).not.toBe(true);
      expect(pending?.on).not.toBe(true);
      expect(pending).not.toBeNull();
      // Eight days on, the seven-day window has lapsed; an inbox-only session asks for the secret.
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 8 * 24 * 60 * 60_000 });
      try {
        const inbox = await plainSession(who.uuid);
        const r = await call("getTOTPURI", {}, inbox.headers);
        expect(r.status).toBe(403);
        expect(await errorCode(r)).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
        // Even holding the secret (from somewhere else), the first code no longer turns it on.
        const verify = await call("verifyTOTP", { code: totpNow(secret) }, inbox.headers);
        expect(verify.status).toBe(403);
        expect(await errorCode(verify)).toBe("OPERATOR_ENROLMENT_NOT_INVITED");
        expect(await factorOf(inbox.token)).toBeNull();
        expect(tokenOf(verify)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
      const after = await db.queryRow<{ on: boolean | null }>`
        SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${who.uuid}`;
      expect(after?.on).not.toBe(true);
      expect(ENROL_START_PATHS).toContain("/two-factor/get-totp-uri");
    });

    it("with no password, turning two-step on needs a fresh session", async () => {
      // An invited operator (SI-3: the only account with no password that may turn it on).
      const who = await account("pwstale", "Sam Stale");
      await support.devAddOperator({ userId: who.userId, capabilities: ["support"] });
      const stale = await plainSession(who.uuid);
      await db.exec`
        UPDATE session SET "createdAt" = now() - interval '2 days' WHERE token = ${stale.token}`;
      const r = await call("enableTwoFactor", {}, stale.headers);
      expect(r.status).toBe(403);
      expect(await errorCode(r)).toBe("SESSION_NOT_FRESH");
      expect(
        (await call("enableTwoFactor", {}, (await plainSession(who.uuid)).headers)).status,
      ).toBe(200);
    });

    it("a member with a password keeps Better Auth's password check, even on a session that proved no factor", async () => {
      // Signed in with the password, turned two-step on, then a trusted-device session (no factor).
      const email = `${testSlug("pwmem")}@example.test`;
      const password = "Correct-horse-battery-2";
      const created = await identity.createUser({
        email,
        name: "Wren Password",
        password,
        givenName: "Wren",
        familyName: "Password",
      });
      const uuid = fromPublicId("user", created.userId);
      const first = await plainSession(uuid);
      // A first factor needs a fresh confirm (ACA-2769 D1): the emailed code, as the step-up stamps it.
      await db.exec`
        UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
        WHERE token = ${first.token}`;
      const enable = await call("enableTwoFactor", { password }, first.headers);
      expect(enable.status).toBe(200);
      const enrolment: unknown = await enable.json();
      const secret =
        new URL(String(fieldOf(enrolment, "totpURI"))).searchParams.get("secret") ?? "";
      // ACA-2707: the enrolment answer carries identity's own ten backup codes.
      const backupCodes = stringsOf(fieldOf(enrolment, "backupCodes"));
      expect(backupCodes).toHaveLength(10);
      expect((await call("verifyTOTP", { code: totpNow(secret) }, first.headers)).status).toBe(200);
      const trusted = await plainSession(uuid);
      expect(await factorOf(trusted.token)).toBeNull();
      // ACA-2707: new backup codes need a second factor proved in the last few minutes; a
      // password is not one (backup-codes-plugin.ts). Without it, or with only the password: refused.
      for (const body of [{}, { password }]) {
        const refused = await call("generateBackupCodes", body, trusted.headers);
        expect(refused.status).toBe(403);
        expect(await errorCode(refused)).toBe("SECOND_FACTOR_REQUIRED");
      }
      // After a fresh backup code on that session: ten new codes (the old ones stop working).
      const a = await resolveAuth({ authorization: `Bearer ${trusted.token}` });
      const r = await identity.stepUp(
        { idempotencyKey: idem(), code: backupCodes[0] ?? "" },
        { authData: a },
      );
      // The step-up replaced the session's token (ACA-2769): the calls after it carry the new one.
      const proved = new Headers({ authorization: `Bearer ${r.sessionToken ?? trusted.token}` });
      const made = await call("generateBackupCodes", { password }, proved);
      expect(made.status).toBe(200);
      expect(stringsOf(fieldOf(await made.json(), "backupCodes"))).toHaveLength(10);
      // Turning two-step off keeps Better Auth's password check, unchanged.
      expect((await call("disableTwoFactor", { password }, proved)).status).toBe(200);
      const off = await db.queryRow<{ on: boolean | null }>`
        SELECT "twoFactorEnabled" AS on FROM "user" WHERE id = ${uuid}`;
      expect(off?.on).not.toBe(true);
    });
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
      // Their own first factor needs a fresh confirm (ACA-2769 D1): the emailed code on their only session.
      await db.exec`
        UPDATE session SET "secondFactor" = 'email_code', "secondFactorAt" = now()
        WHERE "userId" = (SELECT id FROM "user" WHERE email = ${email})`;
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

    /**
     * A member's own session as a signed session cookie, under the cookie name the sign-in set (`like`: its prefix
     * depends on the environment).
     */
    async function memberCookie(like: string, uuid: string = member.uuid) {
      const ctx = await getAuth().$context;
      const session = (await ctx.internalAdapter.createSession(uuid))!;
      const name = like
        .split("; ")
        .find((x) => /session_token=/.test(x))!
        .split("=")[0]!;
      const signature = createHmac("sha256", ctx.secret).update(session.token).digest("base64");
      return {
        token: session.token,
        cookie: `${name}=${encodeURIComponent(`${session.token}.${signature}`)}`,
      };
    }

    it("(ACA-2438) a member's cookie cannot vouch for an operator's email-only Bearer session on a factor route", async () => {
      const target = await operatorWithAuthenticator("op2438mix");
      const s = await operatorSession(target);
      // The cookie is a member's own session (allowed on its own); the Bearer is the operator's email-only session,
      // which the bearer plugin puts in place of the cookie before `/two-factor/disable` re-reads its session.
      const mine = await memberCookie(s.cookie);
      for (const route of [
        "disableTwoFactor",
        "getTOTPURI",
        "generateBackupCodes",
        "enableTwoFactor",
      ] as const) {
        const refused = await call(
          route,
          {},
          new Headers({ cookie: mine.cookie, authorization: `Bearer ${s.token}` }),
        );
        expect(refused.status, route).toBe(403);
        // Starting an enrolment meets the enrolment guard first; both guards refuse.
        const code = await errorCode(refused);
        expect(
          route === "enableTwoFactor" || route === "getTOTPURI"
            ? code === "OPERATOR_ENROLMENT_NOT_INVITED" || code === "SECOND_FACTOR_REQUIRED"
            : code === "SECOND_FACTOR_REQUIRED",
          `${route}: ${code}`,
        ).toBe(true);
      }
      // Two-step is still on, with the same secret and backup codes.
      const row = await db.queryRow<{ on: boolean; secret: string; codes: string }>`
        SELECT u."twoFactorEnabled" AS on, t.secret, t."backupCodes" AS codes
        FROM "user" u JOIN "twoFactor" t ON t."userId" = u.id WHERE u.id = ${target.uuid}`;
      expect(row).toEqual({ on: true, secret: "sentinel-secret", codes: "sentinel-codes" });
    });

    it("(ACA-2438) the reverse: an operator's email-only cookie with a member's Bearer is refused too", async () => {
      const target = await operatorWithAuthenticator("op2438rev");
      const s = await operatorSession(target);
      const mine = await memberCookie(s.cookie);
      // The cookie is the operator's email-only session; the Bearer is a member's own (allowed on its own). Either
      // session may be the one a route acts on, so the request is judged on both and refused.
      for (const route of ["disableTwoFactor", "generateBackupCodes"] as const) {
        const refused = await call(
          route,
          {},
          new Headers({ cookie: s.cookie, authorization: `Bearer ${mine.token}` }),
        );
        expect(refused.status, route).toBe(403);
        expect(await errorCode(refused), route).toBe("SECOND_FACTOR_REQUIRED");
      }
      const row = await db.queryRow<{ on: boolean; secret: string; codes: string }>`
        SELECT u."twoFactorEnabled" AS on, t.secret, t."backupCodes" AS codes
        FROM "user" u JOIN "twoFactor" t ON t."userId" = u.id WHERE u.id = ${target.uuid}`;
      expect(row).toEqual({ on: true, secret: "sentinel-secret", codes: "sentinel-codes" });
      // A single session is judged on its own: the member's own Bearer alone is not refused by the
      // factor guard (it has no factor); with no password it meets SI-3 instead.
      const alone = await call(
        "disableTwoFactor",
        {},
        new Headers({ authorization: `Bearer ${mine.token}` }),
      );
      expect(await errorCode(alone)).toBe("OPERATOR_PASSWORDLESS_ROSTER_ONLY");
    });

    it("(ACA-2438) an email-only operator session cannot change the account, by cookie, Bearer or both", async () => {
      expect([...ACCOUNT_CHANGE_PATHS].sort()).toEqual(
        [
          "/revoke-session",
          "/revoke-sessions",
          "/revoke-other-sessions",
          "/change-email",
          "/update-user",
          "/link-social",
          "/unlink-account",
          "/delete-user",
          "/phone-number/verify",
        ].sort(),
      );
      const target = await operatorWithAuthenticator("op2438acct");
      const s = await operatorSession(target);
      const other = await operatorSession(target); // the real operator's other session
      const mine = await memberCookie(s.cookie);
      const userRow = async () =>
        db.queryRow<{ email: string; name: string }>`
          SELECT email, name FROM "user" WHERE id = ${target.uuid}`;
      const before = await userRow();
      const routes = [
        ["revokeSession", { token: other.token }],
        ["revokeSessions", {}],
        ["revokeOtherSessions", {}],
        ["changeEmail", { newEmail: `${testSlug("op2438new")}@example.test` }],
        ["updateUser", { name: "Mallory" }],
        ["linkSocialAccount", { provider: "google" }],
        ["unlinkAccount", { providerId: "credential" }],
        ["deleteUser", {}],
        [
          "verifyPhoneNumber",
          { phoneNumber: "+971500000000", code: "000000", updatePhoneNumber: true },
        ],
      ] as const;
      for (const [form, headers] of [
        ["cookie", () => new Headers({ cookie: s.cookie })],
        ["bearer", () => new Headers({ authorization: `Bearer ${s.token}` })],
        ["mixed", () => new Headers({ cookie: mine.cookie, authorization: `Bearer ${s.token}` })],
      ] as const) {
        // The phone plugin is on only where an SMS provider is set.
        for (const [name, body] of routes.filter(([n]) => n in api())) {
          const refused = await call(name, body, headers());
          expect(refused.status, `${form} ${name}`).toBe(403);
          expect(await errorCode(refused), `${form} ${name}`).toBe("SECOND_FACTOR_REQUIRED");
        }
      }
      // Nothing moved: the account is as it was and both of the operator's sessions still live.
      expect(await userRow()).toEqual(before);
      for (const token of [other.token, s.token]) {
        const alive = await db.queryRow<{ n: number }>`
          SELECT count(*)::int AS n FROM session WHERE token = ${token} AND "expiresAt" > now()`;
        expect(alive?.n, token === s.token ? "this session" : "the other session").toBe(1);
      }
    });

    it("(ACA-2438) a session that proved a factor changes the operator's account; a member changes their own", async () => {
      const target = await operatorWithAuthenticator("op2438ok");
      const s = await operatorSession(target);
      await db.exec`UPDATE session SET "secondFactor" = 'totp', "secondFactorAt" = now() WHERE token = ${s.token}`;
      const r = await call(
        "updateUser",
        { name: "Ora Renamed" },
        new Headers({ cookie: s.cookie }),
      );
      expect(r.status).toBe(200);
      const row = await db.queryRow<{ name: string }>`
        SELECT name FROM "user" WHERE id = ${target.uuid}`;
      expect(row?.name).toBe("Ora Renamed");

      // A member (not an operator, no factor) changes their own profile as before, by cookie or Bearer.
      const m = await account("mem2438", "Mia Member");
      const mine = await memberCookie(s.cookie, m.uuid);
      for (const [form, headers, name] of [
        ["cookie", new Headers({ cookie: mine.cookie }), "Mia Cookie"],
        ["bearer", new Headers({ authorization: `Bearer ${mine.token}` }), "Mia Bearer"],
      ] as const) {
        const own = await call("updateUser", { name }, headers);
        expect(own.status, form).toBe(200);
        const now = await db.queryRow<{ name: string }>`
          SELECT name FROM "user" WHERE id = ${m.uuid}`;
        expect(now?.name, form).toBe(name);
      }
    });

    it("(ACA-2438) an email-only operator session cannot ask for the account's deletion", async () => {
      const target = await operatorWithAuthenticator("op2438del");
      const s = await operatorSession(target);
      const authData = await resolveAuth({ authorization: `Bearer ${s.token}` });
      expect(authData.secondFactor ?? null).toBeNull();
      await expect(
        identity.requestDeletion({ idempotencyKey: idem() }, { authData }),
      ).rejects.toMatchObject({
        code: "permission_denied",
        message: expect.stringMatching(/confirm it's you/),
      });
      // Nothing is marked for deletion and no session was dropped.
      const marked = await db.queryRow<{ at: Date | null }>`
        SELECT "deletion_requested_at" AS at FROM "user" WHERE id = ${target.uuid}`;
      expect(marked?.at ?? null).toBeNull();
      const alive = await db.queryRow<{ n: number }>`
        SELECT count(*)::int AS n FROM session WHERE token = ${s.token}`;
      expect(alive?.n).toBe(1);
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
    // ACA-2764: the first factor (with its codes) is proved, but Ops opens only with a second
    // factor too: the operator state reads `enrol` and the gate asks for a passkey next.
    expect(a.operatorSession?.state).toBe("enrol");
    expect(operatorFactorSatisfied(a)).toBe(false);
    // First use with a factor ends the invited state.
    await support.supportSession({ authData: a });
    expect((await support.isOperator({ userId: invited.userId })).enrolUntil).toBeNull();
  });

  it("a member with no password who is not an operator cannot turn two-step on (SI-3), and a code upgrades nothing", async () => {
    const email = member.email;
    const session = await getAuth().$context.then((c) =>
      c.internalAdapter.createSession(member.uuid),
    );
    const headers = new Headers({ authorization: `Bearer ${session!.token}` });
    const enable = await call("enableTwoFactor", {}, headers);
    expect(enable.status, email).toBe(403);
    expect(await errorCode(enable)).toBe("OPERATOR_PASSWORDLESS_ROSTER_ONLY");
    const wrong = await call("verifyTOTP", { code: "000000" }, headers);
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    const row = await db.queryRow<{ f: string | null }>`
      SELECT "secondFactor" AS f FROM session WHERE token = ${session!.token}`;
    expect(row?.f ?? null).toBeNull();
  });
});
