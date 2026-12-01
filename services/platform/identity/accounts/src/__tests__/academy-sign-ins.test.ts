import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import { db } from "../infra/database";

/*
 * Settings → Security → academy sign-ins (row 12.33): an owner / admin (`audit.view`) sees the
 * sign-ins of their own academy's members only; another academy sees none of them, and a member
 * without `audit.view` is refused.
 */

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("identity: academy sign-ins", () => {
  let A: Awaited<ReturnType<typeof provision>>;
  let B: Awaited<ReturnType<typeof provision>>;
  let member: { userId: string };

  beforeAll(async () => {
    A = await provision("sia");
    B = await provision("sib");
    member = await identity.createUser({
      email: `${testSlug("si")}@example.test`,
      name: "Layla Haddad",
      password: randomBytes(18).toString("base64url"),
      givenName: "Layla",
      familyName: "Haddad",
    });
    await identity.addMembership({
      userId: member.userId,
      tenantId: A.tenantId,
      personas: [],
      requireVerified: false,
    });
    const uid = fromPublicId("user", member.userId);
    await db.exec`
      INSERT INTO sign_in_events (user_id, occurred_at, browser, os, new_device, session_id)
      VALUES (${uid}, now() - interval '1 hour', 'Chrome', 'macOS', true, 'si-1'),
             (${uid}, now(), 'Safari', 'iOS', false, 'si-2')`;
  });

  it("shows the academy's members' sign-ins, newest first, with coarse labels", async () => {
    const r = await identity.academySignIns({}, { authData: A.owner });
    const mine = r.items.filter((e) => e.userId === member.userId);
    expect(mine.map((e) => [e.browser, e.os, e.newDevice, e.name])).toEqual([
      ["Safari", "iOS", false, "Layla Haddad"],
      ["Chrome", "macOS", true, "Layla Haddad"],
    ]);
  });

  it("pages with a cursor", async () => {
    const first = await identity.academySignIns({ limit: 1 }, { authData: A.owner });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const next = await identity.academySignIns(
      { limit: 1, cursor: first.nextCursor! },
      { authData: A.owner },
    );
    expect(next.items[0]?.at).not.toBe(first.items[0]?.at);
  });

  it("never shows another academy's members", async () => {
    const r = await identity.academySignIns({}, { authData: B.owner });
    expect(r.items.some((e) => e.userId === member.userId)).toBe(false);
  });

  it("refuses a member without audit.view", async () => {
    const coach = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    expect(await code(identity.academySignIns({}, { authData: coach }))).toBe("permission_denied");
  });

  it("rejects a malformed cursor", async () => {
    expect(
      await code(identity.academySignIns({ cursor: "not-a-date" }, { authData: A.owner })),
    ).toBe("invalid_argument");
  });
});
