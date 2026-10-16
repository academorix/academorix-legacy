import { createHash, randomBytes } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, testSlug } from "../../lib/testing";
import {
  challengeOf,
  DESKTOP_USER_AGENT,
  handoffIdentifier,
  HANDOFF_PREFIX,
  verifierMatches,
} from "./desktop-sign-in";
import { db } from "./db";

/*
 * Desktop sign-in (backlog 3D.4): a PKCE-bound, one-time handoff from the system browser's
 * session to a NEW bearer session for the desktop app. Better Auth's session creation is real
 * here (internal adapter); only the browser's session row is seeded.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const verifier = () => randomBytes(32).toString("base64url");

/** A user with a browser (cookie) session; `secondFactor` stamped as the browser sign-in left it. */
async function browser(opts: { secondFactor?: "totp" | null } = {}) {
  const uid = uuidv7();
  const sid = uuidv7();
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified")
    VALUES (${uid}, 'Desk Top', ${`${testSlug("desktop")}@example.test`}, true)`;
  await db.exec`
    INSERT INTO "session" (id, "expiresAt", token, "updatedAt", "userId", "secondFactor")
    VALUES (${sid}, ${new Date(Date.now() + 3_600_000)}, ${`tok-${sid}`}, now(), ${uid},
            ${opts.secondFactor ?? null})`;
  const auth: AuthData = {
    ...authAs({ tenantID: null, userID: toPublicId("user", uid) }),
    sessionID: sid,
    method: "session_cookie",
  };
  return { uid, sid, auth };
}

describe("PKCE helpers", () => {
  it("matches only the verifier the challenge was made from", () => {
    const v = verifier();
    expect(challengeOf(v)).toBe(createHash("sha256").update(v).digest("base64url"));
    expect(challengeOf(v)).toHaveLength(43);
    expect(verifierMatches(v, challengeOf(v))).toBe(true);
    expect(verifierMatches(verifier(), challengeOf(v))).toBe(false);
    // Malformed input never matches (and never throws).
    expect(verifierMatches("short", challengeOf(v))).toBe(false);
    expect(verifierMatches(v, "not-a-challenge")).toBe(false);
  });

  it("stores a code under its hash, never the code itself", () => {
    const c = randomBytes(32).toString("base64url");
    const id = handoffIdentifier(c);
    expect(id.startsWith(HANDOFF_PREFIX)).toBe(true);
    expect(id).not.toContain(c);
  });

  it("records the desktop's sessions as the Academorix app for the new-device alert", () => {
    expect(DESKTOP_USER_AGENT).toMatch(/^Academorix\//);
  });
});

describe("desktop handoff + exchange", () => {
  it("swaps a handoff code and the PKCE verifier for the desktop's own session", async () => {
    const b = await browser({ secondFactor: "totp" });
    const v = verifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(v) },
      { authData: b.auth },
    );
    const { token } = await identity.desktopExchange({ code: c, verifier: v });
    expect(token.length).toBeGreaterThan(20);

    // A new session of the same user — not the browser's — with the browser's factor stamp
    // and without an active academy (that is switchTenant's, after a membership check).
    const rows = await db.queryAll<{
      id: string;
      factor: string | null;
      tenant: string | null;
      ua: string | null;
    }>`
      SELECT id, "secondFactor" AS factor, "activeTenantId" AS tenant, "userAgent" AS ua
        FROM "session" WHERE "userId" = ${b.uid} AND id <> ${b.sid}`;
    const sessions: (typeof rows)[number][] = [];
    for await (const r of rows) sessions.push(r);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ factor: "totp", tenant: null, ua: DESKTOP_USER_AGENT });
  });

  it("is single use: the same code never yields a second session", async () => {
    const b = await browser();
    const v = verifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(v) },
      { authData: b.auth },
    );
    await identity.desktopExchange({ code: c, verifier: v });
    expect(await code(identity.desktopExchange({ code: c, verifier: v }))).toBe("unauthenticated");
  });

  it("refuses a wrong verifier — and burns the code", async () => {
    const b = await browser();
    const v = verifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(v) },
      { authData: b.auth },
    );
    // Another app that intercepted the deep link has the code but not the verifier.
    expect(await code(identity.desktopExchange({ code: c, verifier: verifier() }))).toBe(
      "unauthenticated",
    );
    expect(await code(identity.desktopExchange({ code: c, verifier: v }))).toBe("unauthenticated");
  });

  it("refuses an expired code and one nobody issued", async () => {
    const b = await browser();
    const v = verifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(v) },
      { authData: b.auth },
    );
    await db.exec`UPDATE verification SET "expiresAt" = now() - interval '1 second'
                   WHERE identifier = ${handoffIdentifier(c)}`;
    expect(await code(identity.desktopExchange({ code: c, verifier: v }))).toBe("unauthenticated");
    expect(
      await code(
        identity.desktopExchange({ code: randomBytes(32).toString("base64url"), verifier: v }),
      ),
    ).toBe("unauthenticated");
    expect(await code(identity.desktopExchange({ code: "x", verifier: "y" }))).toBe(
      "unauthenticated",
    );
  });

  it("only a cookie session of a real person can hand off", async () => {
    const b = await browser();
    const challenge = challengeOf(verifier());
    expect(
      await code(
        identity.desktopHandoff({ challenge }, { authData: { ...b.auth, method: "jwt" } }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        identity.desktopHandoff({ challenge }, { authData: { ...b.auth, method: "api_key" } }),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        identity.desktopHandoff({ challenge }, { authData: { ...b.auth, sessionID: null } }),
      ),
    ).toBe("failed_precondition");
    expect(await code(identity.desktopHandoff({ challenge: "nope" }, { authData: b.auth }))).toBe(
      "invalid_argument",
    );
  });

  it("a support (impersonation) session can't hand off", async () => {
    const b = await browser();
    const acting: AuthData = {
      ...b.auth,
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Operator",
        grantID: "sag_1",
        grantScope: "account",
        sessionID: "ims_1",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    expect(
      await code(
        identity.desktopHandoff({ challenge: challengeOf(verifier()) }, { authData: acting }),
      ),
    ).toBe("permission_denied");
  });

  it("the handoff is the caller's own: the user comes from AuthData, not the request", async () => {
    const mine = await browser();
    const other = await browser();
    const v = verifier();
    const { code: c } = await identity.desktopHandoff(
      { challenge: challengeOf(v) },
      { authData: mine.auth },
    );
    await identity.desktopExchange({ code: c, verifier: v });
    const n = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${other.uid}`;
    expect(n?.n).toBe(1); // still only their own browser session
  });
});
