import { describe, expect, it } from "vitest";
import { identity, tenancy, wallet } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * FA-9a (ACA-1283): POST /wallet/passes/own. A staff ID is for staff only; a loyalty card for any
 * member; the subject is always the caller; issuing again revokes the previous one of that kind.
 */
async function memberAs(prefix: string, role: string): Promise<AuthData> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const u = await identity.createUser({
    email: `${testSlug("walo")}@example.test`,
    name: "Sara Haddad",
    password: null,
    givenName: "Sara",
    familyName: "Haddad",
  });
  return authAs({
    tenantID: t.tenantId,
    userID: u.userId,
    name: "Sara Haddad",
    grants: [grant(role, t.rootPath)],
  });
}

describe("wallet own passes", () => {
  it("a guardian is refused a staff ID with a stable code", async () => {
    const g = await memberAs("walg", "guardian");
    await expect(
      wallet.issueOwnPass(
        { idempotencyKey: idem(), kind: "staff_id", locale: "en" },
        { authData: g },
      ),
    ).rejects.toMatchObject({
      code: "permission_denied",
      details: { fields: [{ field: "code", message: "wallet_staff_only" }] },
    });
  });

  it("an unknown kind is refused", async () => {
    const g = await memberAs("walk", "guardian");
    await expect(
      wallet.issueOwnPass(
        { idempotencyKey: idem(), kind: "membership", locale: "en" },
        { authData: g },
      ),
    ).rejects.toMatchObject({
      code: "invalid_argument",
      details: { fields: [{ field: "code", message: "wallet_kind_unsupported" }] },
    });
  });

  it("a coach gets a staff ID naming themself; issuing again revokes the old one", async () => {
    const c = await memberAs("walc", "coach");
    const first = await wallet.issueOwnPass(
      { idempotencyKey: idem(), kind: "staff_id", locale: "en" },
      { authData: c },
    );
    expect(first.pass).toMatchObject({ kind: "staff_id", subjectId: c.userID, status: "active" });
    expect(first.token).toMatch(/^awp1\./);
    const second = await wallet.issueOwnPass(
      { idempotencyKey: idem(), kind: "staff_id", locale: "en" },
      { authData: c },
    );
    const items = (await wallet.listPasses({ authData: c })).items;
    expect(items.find((p) => p.id === first.pass.id)?.status).toBe("revoked");
    expect(items.find((p) => p.id === second.pass.id)?.status).toBe("active");
    // The desk resolves it to the holder.
    expect(await wallet.resolvePass({ token: second.token }, { authData: c })).toMatchObject({
      kind: "staff_id",
      subjectId: c.userID,
      holderUserId: c.userID,
    });
  });

  it("a guardian gets a loyalty card naming themself", async () => {
    const g = await memberAs("wall", "guardian");
    const r = await wallet.issueOwnPass(
      { idempotencyKey: idem(), kind: "loyalty", locale: "ar" },
      { authData: g },
    );
    expect(r.pass).toMatchObject({ kind: "loyalty", subjectId: g.userID, status: "active" });
  });
});
