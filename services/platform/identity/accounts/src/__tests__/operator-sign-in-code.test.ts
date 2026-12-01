import { createHash, randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, support } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { getAuth } from "../modules/identity/services/better-auth.service";
import { db } from "../infra/database";
import {
  issueOperatorSignIn,
  OPERATOR_CODE_MAX_ATTEMPTS,
} from "../modules/operator/services/operator-sign-in.service";

/*
 * The wired Ops code route (`POST /auth/operator-sign-in/code`) after the code check moved into the
 * pure `verifyEmailCode` (ACA-1050, CN-12): the same answers as before for a right, wrong, expired,
 * reused and other-browser code, the five-try void, and the row's try count and use in the database.
 */

const OPS = "http://localhost:3300";
const sha = (v: string) => createHash("sha256").update(v).digest("base64url");
const browser = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: sha(verifier) };
};

type Api = Record<string, (input: unknown) => Promise<unknown>>;
const api = () => getAuth().api as unknown as Api;
/** Call the route as a browser would; a refusal is read as the answer it would be over HTTP. */
const typeCode = async (body: { email: string; code: string; verifier: string }) => {
  try {
    const r = (await api().operatorSignInWithCode!({ body, asResponse: true })) as Response;
    const cookie = r.headers.getSetCookie().some((x) => /session_token=/.test(x));
    // With `asResponse` Better Auth answers a refusal as a Response (its JSON body carries the code).
    const code = r.ok ? null : (((await r.json()) as { code?: string }).code ?? null);
    return { status: r.status, code, cookie };
  } catch (e) {
    const err = e as { statusCode?: number; body?: { code?: string } };
    if (typeof err.statusCode !== "number") throw e;
    return { status: err.statusCode, code: err.body?.code ?? null, cookie: false };
  }
};
const INVALID = { status: 403, code: "OPERATOR_SIGN_IN_INVALID_CODE", cookie: false };
const VOID = { status: 403, code: "OPERATOR_SIGN_IN_VOID", cookie: false };

const rowOf = (id: string) =>
  db.queryRow<{ attempts: number; used: boolean }>`
    SELECT attempts, used_at IS NOT NULL AS used FROM operator_sign_in_requests WHERE id = ${id}`;

describe("Ops code route after the verifyEmailCode extraction", () => {
  let email = "";
  const issue = (challenge: string) =>
    issueOperatorSignIn({ email, challenge, opsOrigin: OPS }).then((r) => r!);

  beforeAll(async () => {
    email = `${testSlug("opcode")}@example.test`;
    const u = await identity.createUser({
      email,
      name: "Cora Code",
      password: null,
      givenName: "Cora",
      familyName: "Code",
    });
    await support.ensurePreviewOperator({ userId: u.userId });
  });

  it("the right code from the asking browser signs in once and uses up the row", async () => {
    const b = browser();
    const r = await issue(b.challenge);
    expect(await typeCode({ email, code: r.code, verifier: b.verifier })).toEqual({
      status: 200,
      code: null,
      cookie: true,
    });
    expect(await rowOf(r.requestId)).toEqual({ attempts: 0, used: true });
    // Reused: the same code again is refused.
    expect(await typeCode({ email, code: r.code, verifier: b.verifier })).toEqual(INVALID);
  });

  it("a wrong code is refused and counted; the fifth voids the row, even for the right code after", async () => {
    const b = browser();
    const r = await issue(b.challenge);
    const wrong = r.code === "000000" ? "111111" : "000000";
    for (let i = 1; i <= OPERATOR_CODE_MAX_ATTEMPTS; i++) {
      expect(await typeCode({ email, code: wrong, verifier: b.verifier })).toEqual(
        i < OPERATOR_CODE_MAX_ATTEMPTS ? INVALID : VOID,
      );
      expect(await rowOf(r.requestId)).toEqual({
        attempts: i,
        used: i >= OPERATOR_CODE_MAX_ATTEMPTS,
      });
    }
    expect(await typeCode({ email, code: r.code, verifier: b.verifier })).toEqual(INVALID);
  });

  it("another browser typing the right code is refused, and the asker's row is untouched", async () => {
    const b = browser();
    const r = await issue(b.challenge);
    expect(await typeCode({ email, code: r.code, verifier: browser().verifier })).toEqual(INVALID);
    expect(await rowOf(r.requestId)).toEqual({ attempts: 0, used: false });
    expect((await typeCode({ email, code: r.code, verifier: b.verifier })).status).toBe(200);
  });

  it("an expired code is refused and nothing is counted", async () => {
    const b = browser();
    const r = await issue(b.challenge);
    await db.exec`
      UPDATE operator_sign_in_requests SET expires_at = now() - interval '1 second'
      WHERE id = ${r.requestId}`;
    expect(await typeCode({ email, code: r.code, verifier: b.verifier })).toEqual(INVALID);
    expect(await rowOf(r.requestId)).toEqual({ attempts: 0, used: false });
  });

  it("a newer request voids the earlier code", async () => {
    const b = browser();
    const first = await issue(b.challenge);
    const second = await issue(b.challenge);
    expect(await typeCode({ email, code: first.code, verifier: b.verifier })).toEqual(
      first.code === second.code ? { status: 200, code: null, cookie: true } : INVALID,
    );
    expect(await rowOf(first.requestId)).toMatchObject({ used: true });
  });

  it("an unknown address and a malformed code get the same refusal", async () => {
    const b = browser();
    const r = await issue(b.challenge);
    expect(
      await typeCode({ email: "nobody@example.test", code: r.code, verifier: b.verifier }),
    ).toEqual(INVALID);
    expect(await typeCode({ email, code: "12345", verifier: b.verifier })).toEqual(INVALID);
    expect(await rowOf(r.requestId)).toEqual({ attempts: 0, used: false });
  });
});
