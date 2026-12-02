import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { sessionRotationGate } from "../actions/session-rotation";

// ACA-2769: these tests run with session rotation on (`identity.sessionRotation`), whatever the
// environment's default for the flag.
beforeAll(() => {
  sessionRotationGate.flag = async () => true;
});

/*
 * ACA-2707 wave 0: an operator's "Confirm it's you" (step-up) with EACH enrolled factor, "Use another
 * way" after a passkey fails, and a security event for every failure. The passkey is a software
 * authenticator made here (a P-256 key, a real WebAuthn assertion over this session's challenge), so
 * the server's own verification runs. Written for `encore test`; not run on the build box.
 */

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

const stringsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | null }> {
  try {
    await p;
    return { code: "ok", stable: null };
  } catch (e) {
    const code = fieldOf(e, "code");
    return {
      code: typeof code === "string" ? code : String(e),
      stable: errorCodeOf(fieldOf(e, "details")) ?? null,
    };
  }
}

/** A Better Auth route with a body, called as a browser would: the answer as a Response. */
async function callWith(name: string, body: unknown, headers: Headers): Promise<Response> {
  const route: unknown = Reflect.get(getAuth().api, name);
  if (typeof route !== "function") throw new Error(`no route ${name}`);
  try {
    const r: unknown = await route({ body, headers, asResponse: true });
    if (!(r instanceof Response)) throw new Error("not a Response");
    return r;
  } catch (e) {
    const status = fieldOf(e, "statusCode");
    if (typeof status !== "number") throw e;
    return new Response(JSON.stringify(fieldOf(e, "body") ?? {}), { status });
  }
}

/** The six-digit code an authenticator shows now for a base32 secret (RFC 6238). */
function totpNow(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

/** An operator on the roster (devAddOperator: invited, no factor yet). */
async function operator(label: string, name: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name,
    password: null,
    givenName: name.split(" ")[0] ?? "Op",
    familyName: name.split(" ")[1] ?? "Erator",
  });
  await support.devAddOperator({ userId: u.userId, capabilities: ["support"] });
  return { userId: u.userId, uuid: fromPublicId("user", u.userId) };
}

/** An email-link session: no second factor. */
async function linkSession(uuid: string) {
  const ctx = await getAuth().$context;
  const s = await ctx.internalAdapter.createSession(uuid);
  if (!s) throw new Error("no session");
  const authorization = `Bearer ${s.token}`;
  return {
    token: s.token,
    headers: new Headers({ authorization }),
    authData: await resolveAuth({ authorization }),
  };
}

const b64url = (b: Buffer) => b.toString("base64url");

/** A software passkey: a P-256 key registered for the account the way the passkey table holds it. */
async function softwarePasskey(uuid: string): Promise<{ id: string; privateKey: KeyObject }> {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const x = Buffer.from(String(jwk.x), "base64url");
  const y = Buffer.from(String(jwk.y), "base64url");
  // COSE_Key {1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y}, CBOR-encoded.
  const cose = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);
  const id = b64url(randomBytes(16));
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${id}`}, ${cose.toString("base64")}, ${uuid}, ${id}, 0, 'singleDevice', false)`;
  return { id, privateKey };
}

/** This environment's Ops-like origin on the relying party (what a browser would report). */
function originOnRp(): string {
  const rpId = envConfig().passkeyRpId;
  return rpId === "localhost" ? "http://localhost:3300" : `https://ops.${rpId}`;
}

/** The assertion a browser makes for `challenge` with `key` (signed by `signer`, the key's own by default). */
function assertion(
  challenge: string,
  key: { id: string; privateKey: KeyObject },
  signer: KeyObject = key.privateKey,
) {
  const rpId = envConfig().passkeyRpId;
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: "webauthn.get", challenge, origin: originOnRp(), crossOrigin: false }),
  );
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(1);
  const authenticatorData = Buffer.concat([
    createHash("sha256").update(rpId).digest(),
    Buffer.from([0x05]), // user present + user verified
    counter,
  ]);
  const signature = sign(
    "sha256",
    Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]),
    signer,
  );
  return {
    id: key.id,
    rawId: key.id,
    type: "public-key" as const,
    response: {
      clientDataJSON: b64url(clientDataJSON),
      authenticatorData: b64url(authenticatorData),
      signature: b64url(signature),
    },
  };
}

const eventsOf = async (actor: string, action: string) =>
  db.queryAll<{ details: unknown; realm_kind: string | null }>`
    SELECT details, realm_kind FROM security_events
    WHERE actor_id = ${actor} AND action = ${action} ORDER BY at`;

describe("step-up with each factor (ACA-2707 wave 0)", () => {
  it("an operator confirms with an authenticator code, a backup code and a passkey; each stamps its own label", async () => {
    const op = await operator("sufac", "Fay Factors");
    // Enrol an authenticator inside the invitation window, as Ops's two-step set-up does.
    const first = await linkSession(op.uuid);
    const enable = await callWith("enableTwoFactor", {}, first.headers);
    expect(enable.status).toBe(200);
    const enabled: unknown = await enable.json();
    const codes = stringsOf(fieldOf(enabled, "backupCodes"));
    const secret = new URL(String(fieldOf(enabled, "totpURI"))).searchParams.get("secret") ?? "";
    expect((await callWith("verifyTOTP", { code: totpNow(secret) }, first.headers)).status).toBe(
      200,
    );
    const key = await softwarePasskey(op.uuid);

    const since = new Date().toISOString();
    // 1. The authenticator app's code. Each success replaces the session's token (ACA-2769).
    const a = await linkSession(op.uuid);
    const ra = await identity.stepUp(
      { idempotencyKey: idem(), code: totpNow(secret) },
      { authData: a.authData },
    );
    expect(ra.sessionToken).toBeDefined();
    await expect(resolveAuth({ authorization: `Bearer ${a.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect((await resolveAuth({ authorization: `Bearer ${ra.sessionToken}` })).secondFactor).toBe(
      "totp",
    );

    // 2. A backup code (another way, on another session).
    const b = await linkSession(op.uuid);
    const rb = await identity.stepUp(
      { idempotencyKey: idem(), code: codes[0] ?? "" },
      { authData: b.authData },
    );
    expect((await resolveAuth({ authorization: `Bearer ${rb.sessionToken}` })).secondFactor).toBe(
      "backup_code",
    );

    // 3. The passkey, on the session the person already has (no new sign-in).
    const c = await linkSession(op.uuid);
    const { options } = await identity.passkeyStepUpOptions({ authData: c.authData });
    expect((options.allowCredentials ?? []).map((k) => k.id)).toContain(key.id);
    const rc = await identity.passkeyStepUpVerify(
      { idempotencyKey: idem(), response: assertion(options.challenge, key) },
      { authData: c.authData },
    );
    await expect(resolveAuth({ authorization: `Bearer ${c.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const proved = await resolveAuth({ authorization: `Bearer ${rc.sessionToken}` });
    expect(proved.secondFactor).toBe("passkey");
    expect((await support.supportSession({ authData: proved })).operatorFactor).toBe(true);
    // ACA-2769: an operator's step-up (an Ops session has no academy) is in the operator trail.
    expect(
      (
        await support.operatorActionCount(
          { action: "operator.step_up", since },
          { authData: proved },
        )
      ).count,
    ).toBe(3);

    const ok = await eventsOf(op.userId, "step_up.succeeded");
    expect(ok.map((e) => fieldOf(e.details, "factor"))).toEqual(["totp", "backup_code", "passkey"]);
  });

  it("every failure leaves a security event, and none stamps the session", async () => {
    const op = await operator("sufail", "Flo Fails");
    const key = await softwarePasskey(op.uuid);
    await issueBackupCodes(op.uuid);
    const s = await linkSession(op.uuid);

    // A wrong backup code.
    expect(
      (
        await refusal(
          identity.stepUp(
            { idempotencyKey: idem(), code: "aaaaa-bbbbb" },
            { authData: s.authData },
          ),
        )
      ).stable,
    ).toBe("identity_step_up_bad_code");
    // A passkey assertion signed by another key.
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    const first = await identity.passkeyStepUpOptions({ authData: s.authData });
    expect(
      (
        await refusal(
          identity.passkeyStepUpVerify(
            { idempotencyKey: idem(), response: assertion(first.options.challenge, key, other) },
            { authData: s.authData },
          ),
        )
      ).stable,
    ).toBe("identity_step_up_bad_passkey");
    // The same challenge again, now correctly signed: spent, refused.
    expect(
      (
        await refusal(
          identity.passkeyStepUpVerify(
            { idempotencyKey: idem(), response: assertion(first.options.challenge, key) },
            { authData: s.authData },
          ),
        )
      ).stable,
    ).toBe("identity_step_up_bad_passkey");
    // A ceremony that failed in the browser (the page reports the error name only, ACA-2765).
    expect(
      await identity.reportPasskeyClientFailure(
        { ceremony: "step_up", name: "NotAllowedError", app: "ops" },
        { authData: s.authData },
      ),
    ).toEqual({ recorded: true });

    expect(
      (await resolveAuth({ authorization: `Bearer ${s.token}` })).secondFactor ?? null,
    ).toBeNull();
    const failed = await eventsOf(op.userId, "step_up.failed");
    expect(failed.map((e) => fieldOf(e.details, "factor"))).toEqual([
      "backup_code",
      "passkey",
      "passkey",
    ]);
    expect(failed.map((e) => fieldOf(e.details, "reason")).slice(1)).toEqual([
      "signature",
      "challenge",
    ]);
    const ceremony = await eventsOf(op.userId, "passkey.client_failed");
    expect(ceremony.map((e) => fieldOf(e.details, "name"))).toEqual(["NotAllowedError"]);
  });
});

describe("Use another way (the wave 0 exit)", () => {
  it("a passkey-only operator whose passkey fails confirms with a backup code, and Ops opens", async () => {
    const op = await operator("suother", "Oli Other");
    const key = await softwarePasskey(op.uuid);
    const codes = await issueBackupCodes(op.uuid);
    const s = await linkSession(op.uuid);

    // The passkey fails: the browser cancels, then a wrong key answers.
    await identity.reportPasskeyClientFailure(
      { ceremony: "step_up", name: "NotAllowedError", app: "ops" },
      { authData: s.authData },
    );
    const { options } = await identity.passkeyStepUpOptions({ authData: s.authData });
    const wrong = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    expect(
      (
        await refusal(
          identity.passkeyStepUpVerify(
            { idempotencyKey: idem(), response: assertion(options.challenge, key, wrong) },
            { authData: s.authData },
          ),
        )
      ).code,
    ).toBe("permission_denied");
    expect((await support.supportSession({ authData: s.authData })).operatorFactor).toBe(false);

    // Another way: a backup code on the same session (its token is replaced, ACA-2769).
    const r = await identity.stepUp(
      { idempotencyKey: idem(), code: codes[0] ?? "" },
      { authData: s.authData },
    );
    const proved = await resolveAuth({ authorization: `Bearer ${r.sessionToken}` });
    expect(proved.secondFactor).toBe("backup_code");
    expect((await support.supportSession({ authData: proved })).operatorFactor).toBe(true);
    // Every failure on the way left an event.
    expect(await eventsOf(op.userId, "passkey.client_failed")).toHaveLength(1);
    expect(await eventsOf(op.userId, "step_up.failed")).toHaveLength(1);
    expect(await eventsOf(op.userId, "backup_code.used")).toHaveLength(1);
  });

  it("a passkey-only operator with no code to use reaches the recovery request after the passkey fails", async () => {
    const op = await operator("sunone", "Nia None");
    const key = await softwarePasskey(op.uuid);
    const s = await linkSession(op.uuid);
    const { options } = await identity.passkeyStepUpOptions({ authData: s.authData });
    const wrong = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    await refusal(
      identity.passkeyStepUpVerify(
        { idempotencyKey: idem(), response: assertion(options.challenge, key, wrong) },
        { authData: s.authData },
      ),
    );
    // No code path exists for this account (nothing to type) ...
    expect(
      (
        await refusal(
          identity.stepUp({ idempotencyKey: idem(), code: "123456" }, { authData: s.authData }),
        )
      ).stable,
    ).toBe("identity_step_up_no_factor");
    // ... and "Can't use any of these?" is open to them.
    const req = await identity.requestOperatorRecovery(
      { idempotencyKey: idem() },
      { authData: s.authData },
    );
    expect(req.status).toBe("pending");
    expect(await eventsOf(op.userId, "step_up.failed")).toHaveLength(1);
    expect(await eventsOf(op.userId, "operator_recovery.requested")).toHaveLength(1);
  });
});
