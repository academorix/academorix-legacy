import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";

import { fromPublicId, newPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { accounts as identity } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { envConfig } from "#lib/env-config";
import { grant, idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../modules/identity/services/auth.service";
import { getAuth } from "../modules/identity/services/better-auth.service";
import { db } from "../infra/database";
import type { NativePasskeyAssertionWire } from "../modules/identity/actions/passkey-sign-in.action";
import { forgetSessionLock } from "../modules/session_lock/services/session-lock.service";

/*
 * The three self-service writes of the 22 line (ACA-2654, declared "own" in
 * .generated/write-permissions.json): POST /identity/me/session-lock and the passkey
 * step-up pair act on the caller's OWN session only. The subject is the session in the caller's
 * AuthData; no request field names a user or a session, so neither another member nor a staff
 * grant nor an operator in a support session can lock, offer options for or stamp anyone else's
 * session. Each case also shows the rightful caller passing.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

interface Member {
  userId: string;
  uuid: string;
  token: string;
  sessionId: string;
}

async function signedIn(label: string, name: string): Promise<Member> {
  const email = `${testSlug(label)}@example.test`;
  const user = await identity.createUser({
    email,
    name,
    password,
    givenName: name.split(" ")[0] ?? name,
    familyName: name.split(" ")[1] ?? "Test",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const row = await db.queryRow<{ id: string }>`SELECT id FROM session WHERE token = ${token}`;
  if (!row) throw new Error("the sign-in made no session row");
  return { userId: user.userId, uuid: fromPublicId("user", user.userId), token, sessionId: row.id };
}

const auth = (m: Member) => resolveAuth({ authorization: `Bearer ${m.token}` });

/** The member's own session, as an operator in an Impersonation Session would carry it. */
async function supportSessionFor(m: Member): Promise<AuthData> {
  return {
    ...(await auth(m)),
    actingFor: {
      operatorUserID: newPublicId("user"),
      operatorName: "Sami Support",
      grantID: "sag_own_session_test",
      grantScope: "account",
      sessionID: "ims_own_session_test",
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    },
  };
}

/** The stable code an Encore call was refused with, or null when it answered. */
async function refusal(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    const details: unknown =
      e !== null && typeof e === "object" ? Reflect.get(e, "details") : undefined;
    return stableCodeIn(details) ?? "refused-without-code";
  }
}

/** The call's answer, or null when it was refused. */
async function answerOf<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

async function secondFactorAt(sessionId: string): Promise<string | null> {
  const r = await db.queryRow<{ at: Date | null }>`
    SELECT "secondFactorAt" AS at FROM session WHERE id = ${sessionId}`;
  if (!r) throw new Error("the session row is gone");
  return r.at ? r.at.toISOString() : null;
}

// ── a software passkey: a P-256 key pair stored the way Better Auth stores one ─────────────────

interface Passkey {
  credentialID: string;
  privateKey: KeyObject;
  /** The COSE public key, base64 (the `passkey."publicKey"` column). */
  cose: string;
}

function newPasskey(): Passkey {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  if (!jwk.x || !jwk.y) throw new Error("the P-256 key exported no coordinates");
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, new Uint8Array(Buffer.from(jwk.x, "base64url"))],
      [-3, new Uint8Array(Buffer.from(jwk.y, "base64url"))],
    ]),
  );
  return {
    credentialID: randomBytes(16).toString("base64url"),
    privateKey,
    cose: Buffer.from(cose).toString("base64"),
  };
}

async function enrol(m: Member, key: Passkey): Promise<void> {
  await db.exec`
    INSERT INTO passkey (id, name, "publicKey", "userId", "credentialID", counter, "deviceType",
                         "backedUp", transports, "createdAt")
    VALUES (${randomBytes(12).toString("hex")}, 'own-session test', ${key.cose}, ${m.uuid},
            ${key.credentialID}, 0, 'singleDevice', false, 'internal', now())`;
}

/** A WebAuthn assertion made with `key` over `challenge`, as a browser on our own host sends it. */
function assertion(key: Passkey, challenge: string, counter: number): NativePasskeyAssertionWire {
  const rpId = envConfig().passkeyRpId;
  const clientData = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge,
      origin: `https://${rpId}`,
      crossOrigin: false,
    }),
  );
  const count = Buffer.alloc(4);
  count.writeUInt32BE(counter);
  // rpIdHash, flags (user present), signature counter.
  const authenticatorData = Buffer.concat([
    createHash("sha256").update(rpId).digest(),
    Buffer.from([0x01]),
    count,
  ]);
  const signature = createSign("SHA256")
    .update(Buffer.concat([authenticatorData, createHash("sha256").update(clientData).digest()]))
    .sign(key.privateKey);
  return {
    id: key.credentialID,
    rawId: key.credentialID,
    type: "public-key",
    response: {
      clientDataJSON: clientData.toString("base64url"),
      authenticatorData: authenticatorData.toString("base64url"),
      signature: signature.toString("base64url"),
    },
  };
}

describe("own-session writes: the caller's own session, never another member's (ACA-2654)", () => {
  let owner: Member;
  let other: Member;
  let keyless: Member;
  const ownerKey = newPasskey();
  const otherKey = newPasskey();

  beforeAll(async () => {
    owner = await signedIn("ownses-a", "Amal Owner");
    other = await signedIn("ownses-b", "Badr Other");
    keyless = await signedIn("ownses-c", "Carim Keyless");
    await enrol(owner, ownerKey);
    await enrol(other, otherKey);
  });

  afterEach(async () => {
    for (const m of [owner, other, keyless]) await forgetSessionLock(m.sessionId);
  });

  it("lockMySession: another member, a staff grant or a support session never locks the owner's session; the owner's own call does", async () => {
    expect(
      await identity.lockMySession(
        { idempotencyKey: idem(), reason: "manual" },
        { authData: await auth(other) },
      ),
    ).toEqual({ locked: true });
    expect((await auth(other)).sessionLocked).toBe(true);
    expect((await auth(owner)).sessionLocked ?? false).toBe(false);

    // The other member holding an academy owner grant still reaches only their own session.
    await forgetSessionLock(other.sessionId);
    const staff: AuthData = { ...(await auth(other)), grants: [grant("owner", "root")] };
    await answerOf(identity.lockMySession({ idempotencyKey: idem() }, { authData: staff }));
    expect((await auth(owner)).sessionLocked ?? false).toBe(false);

    // An operator acting for the owner has nothing to lock: answered locked: false or refused.
    const support = await answerOf(
      identity.lockMySession(
        { idempotencyKey: idem() },
        { authData: await supportSessionFor(owner) },
      ),
    );
    expect(support?.locked ?? false).toBe(false);
    expect((await auth(owner)).sessionLocked ?? false).toBe(false);

    // The rightful caller.
    expect(
      await identity.lockMySession({ idempotencyKey: idem() }, { authData: await auth(owner) }),
    ).toEqual({ locked: true });
    expect((await auth(owner)).sessionLocked).toBe(true);
  });

  it("passkeyStepUpOptions offers only the caller's own passkeys; another member's never appear", async () => {
    const mine = await identity.passkeyStepUpOptions({ authData: await auth(owner) });
    expect((mine.options.allowCredentials ?? []).map((c) => c.id)).toEqual([ownerKey.credentialID]);
    const theirs = await identity.passkeyStepUpOptions({ authData: await auth(other) });
    expect((theirs.options.allowCredentials ?? []).map((c) => c.id)).toEqual([
      otherKey.credentialID,
    ]);
    // A member with no passkey is refused although others have one: nobody else's key is offered.
    expect(await refusal(identity.passkeyStepUpOptions({ authData: await auth(keyless) }))).toBe(
      "identity_step_up_no_passkey",
    );
    // An operator in a support session never asks for the member's factor.
    expect(
      await refusal(identity.passkeyStepUpOptions({ authData: await supportSessionFor(owner) })),
    ).not.toBeNull();
  });

  it("passkeyStepUpVerify: another member presenting the owner's credential stamps nobody; the owner's own assertion stamps only the owner's session", async () => {
    const ownerBefore = await secondFactorAt(owner.sessionId);
    const otherBefore = await secondFactorAt(other.sessionId);
    const ownerChallenge = (await identity.passkeyStepUpOptions({ authData: await auth(owner) }))
      .options.challenge;
    const otherChallenge = (await identity.passkeyStepUpOptions({ authData: await auth(other) }))
      .options.challenge;

    // The other member signs with the owner's own key over their own challenge: the credential is
    // looked up by the caller's user id and the credential id together, so it is not theirs.
    expect(
      await refusal(
        identity.passkeyStepUpVerify(
          { idempotencyKey: idem(), response: assertion(ownerKey, otherChallenge, 1) },
          { authData: await auth(other) },
        ),
      ),
    ).toBe("identity_step_up_bad_passkey");
    // The owner's challenge belongs to the owner's session: replayed into another session it fails.
    expect(
      await refusal(
        identity.passkeyStepUpVerify(
          { idempotencyKey: idem(), response: assertion(ownerKey, ownerChallenge, 1) },
          { authData: await auth(other) },
        ),
      ),
    ).toBe("identity_step_up_bad_passkey");
    // An operator acting for the owner is refused before the challenge is touched.
    expect(
      await refusal(
        identity.passkeyStepUpVerify(
          { idempotencyKey: idem(), response: assertion(ownerKey, ownerChallenge, 1) },
          { authData: await supportSessionFor(owner) },
        ),
      ),
    ).not.toBeNull();
    expect(await secondFactorAt(owner.sessionId)).toEqual(ownerBefore);
    expect(await secondFactorAt(other.sessionId)).toEqual(otherBefore);

    // The rightful caller: the owner's own assertion over the owner's own challenge.
    const done = await identity.passkeyStepUpVerify(
      { idempotencyKey: idem(), response: assertion(ownerKey, ownerChallenge, 1) },
      { authData: await auth(owner) },
    );
    expect(typeof done.confirmedAt).toBe("string");
    expect(await secondFactorAt(owner.sessionId)).not.toBeNull();
    expect(await secondFactorAt(owner.sessionId)).not.toEqual(ownerBefore);
    expect(await secondFactorAt(other.sessionId)).toEqual(otherBefore);
  });
});
