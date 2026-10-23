import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { MAX_HELD_SLUGS } from "./workspace-slug";

/*
 * Workspace address change (ADR 0014 §2, row 20.37): the new slug follows the sign-up rules, the
 * old slug redirects to the academy for 90 days and nobody else can claim it meanwhile, taking an
 * own old slug back works, only `settings.tenant.edit` may change it, and the change is capped.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const slug = testSlug(tag);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug,
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    ...t,
    slug,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    coach: { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) },
  };
}

const change = (who: { authData: ReturnType<typeof authAs> }, slug: string) =>
  tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug }, who);

describe("workspace address change", () => {
  it("moves the academy and keeps the old slug redirecting to it", async () => {
    const A = await academy("wsa");
    const next = testSlug("wsn");
    const r = await change(A.owner, next);
    expect(r.slug).toBe(next);
    expect(r.previousSlug).toBe(A.slug);
    const days = (Date.parse(r.redirectUntil!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89);
    expect(days).toBeLessThanOrEqual(90);
    expect(await tenancy.workspaceSlugMove({ slug: A.slug })).toEqual({ slug: next });
    expect(await tenancy.workspaceSlugMove({ slug: next })).toEqual({ slug: null });
  });

  it("the old slug can't be claimed by another academy, at sign-up or by a change", async () => {
    const A = await academy("wsb");
    const B = await academy("wsc");
    await change(A.owner, testSlug("wsd"));
    expect(await code(change(B.owner, A.slug))).toBe("already_exists");
    expect((await tenancy.workspaceSlugAvailability({ slug: A.slug })).reason).toBe("taken");
    expect(
      await code(
        tenancy.provisionTenant({
          accountId: null,
          accountName: "x",
          slug: A.slug,
          name: "x",
          businessType: "academy",
          brandColor: "#123456",
          reportingCurrency: "AED",
          sports: [],
          flags: {},
          scopeConfig: { enabled: ["academy"] },
        }),
      ),
    ).toBe("already_exists");
  });

  it("taking an own old slug back drops its redirect", async () => {
    const A = await academy("wse");
    const next = testSlug("wsf");
    await change(A.owner, next);
    const back = await change(A.owner, A.slug);
    expect(back.slug).toBe(A.slug);
    expect(await tenancy.workspaceSlugMove({ slug: A.slug })).toEqual({ slug: null });
    expect(await tenancy.workspaceSlugMove({ slug: next })).toEqual({ slug: A.slug });
  });

  it("the same slug is a no-op; invalid, reserved and taken slugs are refused", async () => {
    const A = await academy("wsg");
    const B = await academy("wsh");
    expect(await change(A.owner, A.slug)).toEqual({
      slug: A.slug,
      previousSlug: null,
      redirectUntil: null,
    });
    expect(await code(change(A.owner, "ab"))).toBe("invalid_argument");
    expect(await code(change(A.owner, "auth"))).toBe("invalid_argument");
    expect(await code(change(A.owner, `${A.slug}-sandbox`))).toBe("invalid_argument");
    expect(await code(change(A.owner, B.slug))).toBe("already_exists");
  });

  it("needs settings.tenant.edit", async () => {
    const A = await academy("wsi");
    expect(await code(change(A.coach, testSlug("wsj")))).toBe("permission_denied");
  });

  it(`caps an academy at ${MAX_HELD_SLUGS} old slugs at once`, async () => {
    const A = await academy("wsk");
    for (let i = 0; i < MAX_HELD_SLUGS; i++) await change(A.owner, testSlug("wsl"));
    expect(await code(change(A.owner, testSlug("wsm")))).toBe("failed_precondition");
  });

  it("an unknown or malformed slug has no move", async () => {
    expect(await tenancy.workspaceSlugMove({ slug: testSlug("wsz") })).toEqual({ slug: null });
    expect(await tenancy.workspaceSlugMove({ slug: "-" })).toEqual({ slug: null });
  });
});
