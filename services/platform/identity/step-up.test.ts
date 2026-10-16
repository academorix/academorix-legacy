import { toPublicId, uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { db } from "./db";

/*
 * Step-up (docs/policies/tenant-erasure.md: closing an academy needs a fresh second factor). The
 * TOTP itself is Better Auth's; here: the refusals before it, the 10-minute freshness window, and
 * that closing an academy is refused without a fresh step-up and accepted with one.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** A Better Auth user + session row; `stepUpAt` stamped `ago` ms back (null = never). */
async function session(opts: { twoFactor: boolean; stepUpAgoMs: number | null }) {
  const uid = uuidv7();
  const sid = uuidv7();
  await db.exec`
    INSERT INTO "user" (id, name, email, "emailVerified", "twoFactorEnabled")
    VALUES (${uid}, 'Owner', ${`${testSlug("stepup")}@example.test`}, true, ${opts.twoFactor})`;
  const at = opts.stepUpAgoMs === null ? null : new Date(Date.now() - opts.stepUpAgoMs);
  await db.exec`
    INSERT INTO "session" (id, "expiresAt", token, "updatedAt", "userId", "stepUpAt")
    VALUES (${sid}, ${new Date(Date.now() + 3_600_000)}, ${`tok-${sid}`}, now(), ${uid}, ${at})`;
  return { userID: toPublicId("user", uid), sessionID: sid };
}

describe("step-up", () => {
  it("refuses a malformed code, a JWT / key credential and an account without two-step", async () => {
    const s = await session({ twoFactor: false, stepUpAgoMs: null });
    const a: AuthData = { ...authAs({ tenantID: null, userID: s.userID }), sessionID: s.sessionID };
    expect(await code(identity.stepUp({ code: "12ab" }, { authData: a }))).toBe("invalid_argument");
    expect(
      await code(identity.stepUp({ code: "123456" }, { authData: { ...a, method: "jwt" } })),
    ).toBe("failed_precondition");
    expect(await code(identity.stepUp({ code: "123456" }, { authData: a }))).toBe(
      "failed_precondition",
    );
  });

  it("is fresh for 10 minutes only, and only for its own user", async () => {
    const fresh = await session({ twoFactor: true, stepUpAgoMs: 60_000 });
    const stale = await session({ twoFactor: true, stepUpAgoMs: 11 * 60_000 });
    const never = await session({ twoFactor: true, stepUpAgoMs: null });
    expect(
      await identity.stepUpFresh({ sessionId: fresh.sessionID, userId: fresh.userID }),
    ).toEqual({ fresh: true });
    expect(
      await identity.stepUpFresh({ sessionId: stale.sessionID, userId: stale.userID }),
    ).toEqual({ fresh: false });
    expect(
      await identity.stepUpFresh({ sessionId: never.sessionID, userId: never.userID }),
    ).toEqual({ fresh: false });
    expect(
      await identity.stepUpFresh({ sessionId: fresh.sessionID, userId: stale.userID }),
    ).toEqual({ fresh: false });
  });

  it("closing an academy needs a fresh step-up on the owner's session", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Step group",
      slug: testSlug("stepup"),
      name: "Step Up Academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    const ownerOf = async (stepUpAgoMs: number | null): Promise<AuthData> => {
      const s = await session({ twoFactor: true, stepUpAgoMs });
      return {
        ...authAs({ tenantID: t.tenantId, userID: s.userID, grants: [grant("owner", t.rootPath)] }),
        sessionID: s.sessionID,
        method: "session_cookie",
      };
    };
    const req = { idempotencyKey: idem(), academyName: "Step Up Academy" };
    expect(await code(tenancy.closeAcademy(req, { authData: await ownerOf(null) }))).toBe(
      "permission_denied",
    );
    expect(
      await code(tenancy.closeAcademy(req, { authData: await ownerOf(11 * 60_000) })),
    ).toBe("permission_denied");
    const closed = await tenancy.closeAcademy(
      { idempotencyKey: idem(), academyName: "  step up   ACADEMY " },
      { authData: await ownerOf(30_000) },
    );
    expect(closed).toMatchObject({ status: "closing", source: "owner" });
  });
});
