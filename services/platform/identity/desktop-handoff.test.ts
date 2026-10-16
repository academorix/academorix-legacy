import { randomBytes } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, testSlug } from "../../lib/testing";
import { db } from "./db";
import {
  challengeOf,
  codeHashOf,
  CHALLENGE_PATTERN,
  HANDOFF_TTL_SECONDS,
  verifierMatches,
  VERIFIER_PATTERN,
} from "./desktop-handoff";

/*
 * Desktop sign-in handoff: the PKCE maths, then the endpoints — a code is single-use, bound to the
 * verifier it was issued for, short-lived, and only a member's own session can issue one.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const newVerifier = () => randomBytes(32).toString("base64url");

/** A Better Auth user + live session; the AuthData of a browser (cookie) session on it. */
async function browserSession(opts: { tenant?: string | null; secondFactor?: string | null } = {}) {
  const uid = uuidv7();
  const sid = uuidv7();
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified")
    VALUES (${uid}, 'Owner', ${`${testSlug("handoff")}@example.test`}, true)`;
  await db.exec`
    INSERT INTO "session" (id, "expiresAt", token, "updatedAt", "userId", "activeTenantId", "secondFactor")
    VALUES (${sid}, ${new Date(Date.now() + 3_600_000)}, ${`tok-${sid}`}, now(), ${uid},
            ${opts.tenant ?? null}, ${opts.secondFactor ?? null})`;
  const userID = toPublicId("user", uid);
  const authData: AuthData = {
    ...authAs({ tenantID: null, userID }),
    sessionID: sid,
    method: "session_cookie",
  };
  return { uid, sid, userID, authData };
}

describe("PKCE helpers", () => {
  it("S256 of the verifier is a 43-character base64url challenge", () => {
    const v = newVerifier();
    expect(CHALLENGE_PATTERN.test(challengeOf(v))).toBe(true);
    expect(VERIFIER_PATTERN.test(v)).toBe(true);
  });

  it("matches only its own verifier, and refuses malformed input", () => {
    const v = newVerifier();
    const c = challengeOf(v);
    expect(verifierMatches(v, c)).toBe(true);
    expect(verifierMatches(newVerifier(), c)).toBe(false);
    expect(verifierMatches("short", c)).toBe(false);
    expect(verifierMatches(v, "not-a-challenge")).toBe(false);
  });

  it("stores a digest of the code, never the code", () => {
    const c = randomBytes(32).toString("base64url");
    expect(codeHashOf(c)).toMatch(/^[0-9a-f]{64}$/);
    expect(codeHashOf(c)).not.toContain(c);
  });
});

describe("desktop handoff", () => {
  it("issues a code and exchanges it, with the verifier, for the member's own session", async () => {
    const b = await browserSession({ tenant: "ten_example", secondFactor: "totp" });
    const verifier = newVerifier();
    const issued = await identity.desktopHandoff(
      { challenge: challengeOf(verifier) },
      { authData: b.authData },
    );
    expect(issued.expiresInSeconds).toBe(HANDOFF_TTL_SECONDS);
    const { token } = await identity.desktopHandoffExchange({ code: issued.code, verifier });
    const row = await db.queryRow<{
      id: string;
      userId: string;
      activeTenantId: string | null;
      secondFactor: string | null;
      userAgent: string | null;
    }>`SELECT id, "userId", "activeTenantId", "secondFactor", "userAgent" FROM "session" WHERE token = ${token}`;
    expect(row?.userId).toBe(b.uid);
    // A session of its own, carrying the browser's academy and second factor.
    expect(row?.id).not.toBe(b.sid);
    expect(row?.activeTenantId).toBe("ten_example");
    expect(row?.secondFactor).toBe("totp");
    expect(row?.userAgent).toContain("Academorix/desktop");
  });

  it("a code works once", async () => {
    const b = await browserSession();
    const verifier = newVerifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(verifier) },
      { authData: b.authData },
    );
    await identity.desktopHandoffExchange({ code: c, verifier });
    expect(await code(identity.desktopHandoffExchange({ code: c, verifier }))).toBe(
      "unauthenticated",
    );
  });

  it("a wrong verifier is refused and burns the code", async () => {
    const b = await browserSession();
    const verifier = newVerifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(verifier) },
      { authData: b.authData },
    );
    expect(await code(identity.desktopHandoffExchange({ code: c, verifier: newVerifier() }))).toBe(
      "unauthenticated",
    );
    expect(await code(identity.desktopHandoffExchange({ code: c, verifier }))).toBe(
      "unauthenticated",
    );
  });

  it("an expired code is refused", async () => {
    const b = await browserSession();
    const verifier = newVerifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(verifier) },
      { authData: b.authData },
    );
    await db.exec`UPDATE desktop_handoffs SET expires_at = now() - interval '1 second' WHERE code_hash = ${codeHashOf(c)}`;
    expect(await code(identity.desktopHandoffExchange({ code: c, verifier }))).toBe(
      "unauthenticated",
    );
  });

  it("only a member's own browser session can issue one", async () => {
    const b = await browserSession();
    const challenge = challengeOf(newVerifier());
    expect(await code(identity.desktopHandoff({ challenge: "x" }, { authData: b.authData }))).toBe(
      "invalid_argument",
    );
    // A JWT / API key has no session to hand off.
    expect(
      await code(
        identity.desktopHandoff({ challenge }, { authData: { ...b.authData, method: "jwt" } }),
      ),
    ).toBe("failed_precondition");
    // Support access (an Impersonation Session) is not portable.
    expect(
      await code(
        identity.desktopHandoff(
          { challenge },
          {
            authData: {
              ...b.authData,
              actingFor: {
                operatorUserID: "usr_operator",
                operatorName: "Operator",
                grantID: "sag_x",
                grantScope: "account",
                sessionID: "ims_x",
                special: false,
                expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
              },
            },
          },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("a session that has ended can't issue", async () => {
    const b = await browserSession();
    await db.exec`UPDATE "session" SET "expiresAt" = now() - interval '1 minute' WHERE id = ${b.sid}`;
    expect(
      await code(
        identity.desktopHandoff(
          { challenge: challengeOf(newVerifier()) },
          { authData: b.authData },
        ),
      ),
    ).toBe("unauthenticated");
  });

  it("a malformed code or verifier is refused without touching the table", async () => {
    expect(
      await code(identity.desktopHandoffExchange({ code: "nope", verifier: newVerifier() })),
    ).toBe("unauthenticated");
    expect(
      await code(identity.desktopHandoffExchange({ code: newVerifier(), verifier: "short" })),
    ).toBe("unauthenticated");
  });
});
