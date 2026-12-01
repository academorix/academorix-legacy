import { createHmac, randomBytes } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";
import { identity } from "~encore/clients";

import { testSlug } from "../../../../../../platform/service-kit/testing";
import { TOTP_POLICY } from "../actions/backup-code-rule";
import { getAuth } from "../services/better-auth.service";

/*
 * ACA-2764: the authenticator window is pinned to ±1 step (TOTP_POLICY, backup-code-rule.ts).
 * Through Better Auth's real `/two-factor/verify-totp` (the route the sign-in's second step and the
 * step-up both use): a code from the current step, the one before or the one after is accepted;
 * one two steps away is refused. The clock is frozen mid-step so a step boundary never falls inside
 * the test. Written for `encore test`; not run on the build box.
 */

const password = randomBytes(18).toString("base64url");

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 (RFC 4648, unpadded) of raw bytes, as an authenticator's key is written. */
function toBase32(bytes: Buffer): string {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? [])
    .map((group) => BASE32.charAt(Number.parseInt(group.padEnd(5, "0"), 2)))
    .join("");
}

/** HOTP (RFC 4226) over a base32 key: the code an authenticator shows for `counter`. */
function hotp(base32: string, counter: number): string {
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase())
    bits += BASE32.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", key).update(c).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** TOTP_POLICY.digits).padStart(TOTP_POLICY.digits, "0");
}

/** A Better Auth route called as a browser would: its answer as a Response. */
async function call(name: string, body: unknown, headers: Headers): Promise<Response> {
  const route: unknown = Reflect.get(getAuth().api, name);
  if (typeof route !== "function") throw new Error(`no route ${name}`);
  try {
    const r: unknown = await route({ body, headers, asResponse: true });
    if (!(r instanceof Response)) throw new Error("not a Response");
    return r;
  } catch (e) {
    const code = fieldOf(e, "statusCode");
    if (typeof code !== "number") throw e;
    return new Response("{}", { status: code });
  }
}

/** The session token a route's answer set (turning two-step on replaces the session). */
const tokenOf = (r: Response): string | null => {
  const c = r.headers.getSetCookie().find((x) => /session_token=/.test(x));
  const v = c?.split(";")[0]?.split("=").slice(1).join("=");
  return v ? (decodeURIComponent(v).split(".")[0] ?? null) : null;
};

describe("the HOTP helper matches RFC 4226", () => {
  it("gives the published test values for the RFC's key", () => {
    // RFC 4226 appendix D: the ASCII bytes "12345678901234567890", base32-encoded here, counters 0..2.
    const rfc = toBase32(Buffer.from("12345678901234567890", "ascii"));
    expect([0, 1, 2].map((c) => hotp(rfc, c))).toEqual(["755224", "287082", "359152"]);
  });
});

describe("authenticator codes: ±1 step, never wider (ACA-2764)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("accepts the current, previous and next step; refuses two steps away", async () => {
    const email = `${testSlug("totpwin")}@example.test`;
    await identity.createUser({
      email,
      name: "Tia Window",
      password,
      givenName: "Tia",
      familyName: "Window",
    });
    const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
    const first = new Headers({ authorization: `Bearer ${token}` });
    const enabled: unknown = await (await call("enableTwoFactor", { password }, first)).json();
    const secret = new URL(String(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
    expect(secret.length).toBeGreaterThan(0);

    const periodMs = TOTP_POLICY.period * 1000;
    // Mid-step, so no boundary falls inside the test.
    const mid = Math.floor(Date.now() / periodMs) * periodMs + periodMs / 2;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(mid);
    const step = Math.floor(mid / periodMs);

    // The first code turns two-step on (and replaces the session); later calls verify against the
    // enabled secret on the new session.
    const on = await call("verifyTOTP", { code: hotp(secret, step) }, first);
    expect(on.status).toBe(200);
    const headers = new Headers({ authorization: `Bearer ${tokenOf(on) ?? token}` });
    const status = async (counter: number) =>
      (await call("verifyTOTP", { code: hotp(secret, counter) }, headers)).status;
    expect(await status(step)).toBe(200);
    expect(await status(step - 1)).toBe(200);
    expect(await status(step + 1)).toBe(200);
    expect(await status(step - 2)).not.toBe(200);
    expect(await status(step + 2)).not.toBe(200);
  });
});
