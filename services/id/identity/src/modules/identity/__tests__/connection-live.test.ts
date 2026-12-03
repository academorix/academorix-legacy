/**
 * `identity.connectionLive` (ACA-2769) through the real handlers, RLS and the authHandler: a
 * socket's credential, judged after it opened. For each trigger the sync sockets refuse on
 * (services/platform/service-kit/realtime/sync-socket.ts closes them with `signed_out` on this verdict):
 *
 *   - account deletion: the session, its JWT and the member's API key are all refused;
 *   - API key revocation (keys can open `/website/sync` and `/studio/sync/:boardId`: any
 *     credential the authHandler accepts can) and rotation (the old key is revoked);
 *   - sign-out: the session and the JWT minted from it;
 *   - member removal (endAccess): the session, the JWT, the key, and AuthData with no session
 *     (the membership alone);
 *   - ACA-2769 v1 (the promo2 train's fail-closed rule, narrowed): a sealed session handle that does
 *     not open (tampered, another key, made up) and a JWT whose session's refresh family ended are
 *     refused; credentials with no session (a JWT without `sid`, member AuthData built with no
 *     sign-in: member-auth, OAuth standing) are judged by their own facts, never waved through;
 *
 * while a valid member's session, JWT and key stay live, the answer reaches the endpoint as the
 * caller, and with `identity.socketRevocationCheck` off nothing is checked.
 */

import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { academyRemovalGate, readAcademyRemovalFlag } from "../actions/academy-removal";
import { resolveAuth } from "../services/auth.service";
import { completeStepUp } from "../../../__tests__/step-up/testing";
import { getAuth } from "../services/better-auth.service";
import {
  connectionLiveFor,
  connectionLiveGate,
  readSocketRevocationFlag,
} from "../actions/connection-live";
import { db } from "../../../database/database";
import { memberAuthFor } from "../actions/oauth/standing";
import { startRefreshFamily } from "../actions/refresh-token-store";
import { openSessionRef } from "../actions/session-ref";
import { sealSessionRefWith } from "../actions/session-ref-core";
import { sessionRotationGate } from "../actions/session-rotation";
import { revokeTokensBefore } from "../actions/token-revocation";

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");

/** AuthData that proved a second factor just now (the step-up removal and deletion ask for). */
const fresh = (a: AuthData): AuthData => ({ ...a, secondFactorAt: new Date().toISOString() });
/** AuthData that proved an authenticator app just now (what managing API keys asks for). */
const proved = (a: AuthData): AuthData => ({ ...fresh(a), secondFactor: "totp" });

const rotationFlag = sessionRotationGate.flag;
beforeAll(() => {
  // A grant given right before a session is made marks it for rotation (session-rotation.ts),
  // racing this file's sessions; session-rotation.test.ts covers that.
  sessionRotationGate.flag = async () => false;
  connectionLiveGate.flag = async () => true;
  academyRemovalGate.read = async () => true;
});
afterAll(() => {
  sessionRotationGate.flag = rotationFlag;
  connectionLiveGate.flag = readSocketRevocationFlag;
  academyRemovalGate.read = readAcademyRemovalFlag;
});

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: `${tag} Person`,
    password,
    givenName: tag,
    familyName: "Person",
  });
  return { userId: u.userId, email };
}

async function academy(tag: string) {
  const owner = await person(`${tag}o`);
  const made = await tenancy.createAcademy(
    {
      idempotencyKey: idem(),
      name: `Academy ${tag}`,
      sports: ["football"],
      country: "AE",
      language: "en",
      slug: testSlug(tag),
    },
    { authData: authAs({ tenantID: null, userID: owner.userId, name: tag }) },
  );
  const root = await tenancy.rootScope({ authData: authAs({ tenantID: made.tenantId }) });
  // Server-built and named (a fixed label): the step-up rule (step-up-rule.ts stepUpCallerKind)
  // reads it as the server's own AuthData, so giving admin through it passes as before the
  // always-asked privilegedRole act (ACA-3565). Unnamed, a member's id reads as delegated.
  const ownerAuth = authAs({
    tenantID: made.tenantId,
    userID: owner.userId,
    name: "Test owner",
    grants: [grant("owner", root.path)],
  });
  return { tenantId: made.tenantId, root, owner, ownerAuth };
}

/** Sign in and switch into `tenantId`: the (rotated) session token and its AuthData. */
async function sessionIn(email: string, tenantId: string) {
  const { token: signInToken } = await getAuth().api.signInEmail({ body: { email, password } });
  const signedIn = await resolveAuth({ authorization: `Bearer ${signInToken}` });
  const switched = await identity.switchTenant(
    { idempotencyKey: idem(), tenantId },
    { authData: signedIn },
  );
  const token = switched.sessionToken ?? signInToken;
  return { token, auth: await resolveAuth({ authorization: `Bearer ${token}` }) };
}

async function member(a: Awaited<ReturnType<typeof academy>>, tag: string, role: string) {
  const p = await person(tag);
  await identity.addMembership({ userId: p.userId, tenantId: a.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: p.userId, role, scopeId: a.root.id },
    { authData: a.ownerAuth },
  );
  return p;
}

/** A member's open sockets: session, the JWT minted from it, and an API key they made. */
async function sockets(a: Awaited<ReturnType<typeof academy>>, tag: string) {
  const p = await member(a, tag, "admin");
  const s = await sessionIn(p.email, a.tenantId);
  const { token: jwt } = await getAuth().api.getToken({
    headers: new Headers({ authorization: `Bearer ${s.token}` }),
  });
  const jwtAuth = await resolveAuth({ authorization: `Bearer ${jwt}` });
  // A real "Confirm it's you" on the member's session (ACA-3565): the ledger then holds the proof
  // the key's `apiAccess` act claims, which a rotation below reuses inside its ten minutes.
  const made = await identity.createApiKey(
    { idempotencyKey: idem(), name: "Socket", permissions: { athletes: "full" } },
    { authData: await completeStepUp(s.auth, { password }) },
  );
  const keyAuth = await resolveAuth({ authorization: `Bearer ${made.secret}` });
  const bare = authAs({ tenantID: a.tenantId, userID: p.userId });
  const openedAt = Date.now();
  return { p, s, jwtAuth, keyAuth, keyId: made.key.id, bare, openedAt };
}

const verdict = async (a: AuthData, openedAt: number) => connectionLiveFor(a, { openedAt });

describe("identity.connectionLive", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let ownerA: AuthData;

  beforeAll(async () => {
    A = await academy("cla");
    ownerA = (await sessionIn(A.owner.email, A.tenantId)).auth;
  });

  it("a valid member's session, JWT, key and membership stay live", async () => {
    const t = await sockets(A, "clv");
    for (const a of [t.s.auth, t.jwtAuth, t.keyAuth, t.bare])
      expect(await verdict(a, t.openedAt)).toEqual({
        verdict: "live",
        reason: null,
        checked: true,
      });
    // Through the endpoint, as the caller (the stream's AuthData rides along).
    expect(
      await identity.connectionLive({ openedAt: t.openedAt }, { authData: t.s.auth }),
    ).toMatchObject({ verdict: "live", checked: true });
  });

  it("account deletion: the session, the JWT and the key are refused", async () => {
    const t = await sockets(A, "cld");
    await identity.requestDeletion({ idempotencyKey: idem() }, { authData: fresh(t.s.auth) });
    for (const a of [t.s.auth, t.jwtAuth, t.keyAuth, t.bare])
      expect(await verdict(a, t.openedAt)).toMatchObject({
        verdict: "revoked",
        reason: "account_ended",
      });
  });

  it("key revocation: the key is refused, the session that made it is not", async () => {
    const t = await sockets(A, "clk");
    await identity.revokeApiKey(
      { keyId: t.keyId, idempotencyKey: idem() },
      { authData: proved(t.s.auth) },
    );
    expect(await verdict(t.keyAuth, t.openedAt)).toMatchObject({
      verdict: "revoked",
      reason: "key_revoked",
    });
    expect(await verdict(t.s.auth, t.openedAt)).toMatchObject({ verdict: "live" });
  });

  it("key rotation: the old key is refused, the new one stands", async () => {
    const t = await sockets(A, "clr");
    const rotated = await identity.rotateApiKey(
      { keyId: t.keyId, idempotencyKey: idem() },
      { authData: proved(t.s.auth) },
    );
    expect(await verdict(t.keyAuth, t.openedAt)).toMatchObject({
      verdict: "revoked",
      reason: "key_revoked",
    });
    const next = await resolveAuth({ authorization: `Bearer ${rotated.secret}` });
    expect(await verdict(next, Date.now())).toMatchObject({ verdict: "live" });
  });

  it("sign-out: the session and the JWT minted from it are refused", async () => {
    const t = await sockets(A, "cls");
    await getAuth().api.signOut({
      headers: new Headers({ authorization: `Bearer ${t.s.token}` }),
    });
    for (const a of [t.s.auth, t.jwtAuth])
      expect(await verdict(a, t.openedAt)).toMatchObject({
        verdict: "revoked",
        reason: "session_ended",
      });
    // The key belongs to the academy, not to the sign-in.
    expect(await verdict(t.keyAuth, t.openedAt)).toMatchObject({ verdict: "live" });
  });

  it("member removal: the session, the JWT, the key and the bare membership are refused", async () => {
    const t = await sockets(A, "clm");
    await identity.removeFromAcademy(
      { idempotencyKey: idem(), userId: t.p.userId },
      { authData: fresh(ownerA) },
    );
    for (const a of [t.s.auth, t.jwtAuth, t.keyAuth])
      expect(await verdict(a, t.openedAt)).toMatchObject({ verdict: "revoked" });
    expect(await verdict(t.bare, t.openedAt)).toMatchObject({
      verdict: "revoked",
      reason: "membership_ended",
    });
  });

  it("a stamp written after the socket opened refuses a JWT socket (sign out everywhere)", async () => {
    const t = await sockets(A, "cle");
    // A stamp alone (the rows stay): what "sign out everywhere" writes before deleting them.
    await revokeTokensBefore({ userId: t.p.userId, cause: "sign_out_everywhere" });
    expect(await verdict(t.jwtAuth, t.openedAt)).toMatchObject({
      verdict: "revoked",
      reason: "revoked_before",
    });
    // An academy's own credential is not reached by the every-academy stamp.
    expect(await verdict(t.keyAuth, t.openedAt)).toMatchObject({ verdict: "live" });
  });

  it("with identity.socketRevocationCheck off nothing is checked", async () => {
    const t = await sockets(A, "clf");
    await identity.requestDeletion({ idempotencyKey: idem() }, { authData: fresh(t.s.auth) });
    connectionLiveGate.flag = async () => false;
    try {
      expect(await verdict(t.s.auth, t.openedAt)).toEqual({
        verdict: "live",
        reason: null,
        checked: false,
      });
    } finally {
      connectionLiveGate.flag = async () => true;
    }
  });

  it("a session handle that does not open is refused: tampered, another key, made up", async () => {
    const t = await sockets(A, "clt");
    const ref = t.s.auth.sessionRef;
    const sessionId = openSessionRef(ref);
    expect(sessionId).toBeTruthy();
    // The JWT minted from the session carries the same handle (`sid`, sealed the same way).
    expect(t.jwtAuth.sessionRef).toBe(ref);
    const r = ref as string;
    const bad = [
      r.slice(0, -1) + (r.at(-1) === "A" ? "B" : "A"),
      sealSessionRefWith("another-service-key", sessionId),
      `sr1.${randomBytes(48).toString("base64url")}`,
      "",
    ];
    for (const sessionRef of bad)
      for (const a of [t.s.auth, t.jwtAuth])
        expect(await verdict({ ...a, sessionRef }, t.openedAt)).toMatchObject({
          verdict: "revoked",
          reason: "session_ended",
        });
    // A cookie is a session: one with no handle is refused too.
    expect(
      await verdict({ ...t.s.auth, method: "session_cookie", sessionRef: null }, t.openedAt),
    ).toMatchObject({ verdict: "revoked", reason: "session_ended" });
    // The genuine handle still stands.
    for (const a of [t.s.auth, t.jwtAuth])
      expect(await verdict(a, t.openedAt)).toMatchObject({ verdict: "live" });
  });

  it("a JWT whose session's refresh family ended is refused; while it lives the JWT stands", async () => {
    const p = await member(A, "clq", "admin");
    // The phone app's sign-in (a bearer client), traded for a refresh family (ACA-2783).
    const { token } = await getAuth().api.signInEmail({
      body: { email: p.email, password },
      headers: new Headers({
        "user-agent": "Academorix/1.4.0 CFNetwork/1568.200.51 Darwin/24.1.0",
      }),
    });
    const row = await db.queryRow<{ id: string }>`SELECT id FROM "session" WHERE token = ${token}`;
    if (!row) throw new Error("no session");
    const pair = await startRefreshFamily(row.id, fromPublicId("user", p.userId), {
      method: "bearer",
      impersonated: false,
      realmKind: null,
    });
    if (typeof pair === "string") throw new Error(`start refused: ${pair}`);
    const jwtAuth = await resolveAuth({
      authorization: `Bearer ${pair.accessToken}`,
      tenantHint: A.tenantId,
    });
    expect(jwtAuth).toMatchObject({ method: "jwt", tenantID: A.tenantId });
    expect(openSessionRef(jwtAuth.sessionRef)).toBe(row.id);
    const openedAt = Date.now();
    expect(await verdict(jwtAuth, openedAt)).toMatchObject({ verdict: "live" });
    // The family alone ends (the session row is still there): the JWT goes with it.
    await db.exec`
      UPDATE refresh_families SET ended_at = now(), ended_reason = 'signed_out'
       WHERE session_id = ${row.id}`;
    expect(await verdict(jwtAuth, openedAt)).toMatchObject({
      verdict: "revoked",
      reason: "session_ended",
    });
  });

  it("credentials with no session are judged by their own facts: live while they stand, refused on removal", async () => {
    const t = await sockets(A, "cln");
    // A JWT minted without `sid` (none is today; the authHandler accepts one and checks no session).
    const jwtNoSid: AuthData = { ...t.jwtAuth, sessionRef: null };
    // Member AuthData built with no sign-in (OAuth standing; member-auth.ts builds it the same way).
    const oauth = await memberAuthFor(fromPublicId("user", t.p.userId), A.tenantId);
    expect(oauth).toMatchObject({ method: "bearer", sessionRef: null, tenantID: A.tenantId });
    const noSession = [jwtNoSid, oauth as AuthData, t.bare];
    for (const a of noSession)
      expect(await verdict(a, t.openedAt)).toEqual({
        verdict: "live",
        reason: null,
        checked: true,
      });
    await identity.removeFromAcademy(
      { idempotencyKey: idem(), userId: t.p.userId },
      { authData: fresh(ownerA) },
    );
    for (const a of noSession)
      expect(await verdict(a, t.openedAt)).toMatchObject({
        verdict: "revoked",
        reason: "membership_ended",
      });
  });

  it("credentials with no session: a stamp after the socket opened and a deletion refuse them", async () => {
    const t = await sockets(A, "clw");
    const jwtNoSid: AuthData = { ...t.jwtAuth, sessionRef: null };
    const oauth = (await memberAuthFor(fromPublicId("user", t.p.userId), A.tenantId)) as AuthData;
    await revokeTokensBefore({ userId: t.p.userId, cause: "sign_out_everywhere" });
    for (const a of [jwtNoSid, oauth, t.bare])
      expect(await verdict(a, t.openedAt)).toMatchObject({
        verdict: "revoked",
        reason: "revoked_before",
      });
    const u = await sockets(A, "clx");
    const uNoSid: AuthData = { ...u.jwtAuth, sessionRef: null };
    await identity.requestDeletion({ idempotencyKey: idem() }, { authData: fresh(u.s.auth) });
    for (const a of [uNoSid, u.bare])
      expect(await verdict(a, u.openedAt)).toMatchObject({
        verdict: "revoked",
        reason: "account_ended",
      });
  });
});
