import { beforeAll, describe, expect, it } from "vitest";
import { withGlobal } from "@academorix/db";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { redirectUntilFrom, SLUG_REDIRECT_DAYS } from "../actions/workspace-slug";

/*
 * Workspace address change (row 20.15, ADR 0014 §2): owners only, sign-up's slug rules, a
 * taken / redirecting slug is refused, the old slug still brands the academy (with its new slug)
 * for 90 days and is then free, and sign-up treats a live redirect as taken.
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
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const row = await withGlobal(await getOrm(), (em) =>
    em.findOneOrFail(TenantRow, { id: t.tenantId as never }),
  );
  return {
    ...t,
    slug: row.slug,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    coach: { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) },
  };
}

const change = (slug: string, who: Awaited<ReturnType<typeof academy>>["owner"]) =>
  tenancy.changeWorkspaceSlug({ idempotencyKey: idem(), slug }, who);

describe("workspace slug change", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;

  beforeAll(async () => {
    A = await academy("wsa");
    B = await academy("wsb");
  });

  it("keeps the redirect window at 90 days", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(SLUG_REDIRECT_DAYS).toBe(90);
    expect(redirectUntilFrom(now).toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });

  it("is for owners / admins only and follows the sign-up rules", async () => {
    expect(await code(change(testSlug("wsc"), A.coach))).toBe("permission_denied");
    expect(await code(change("admin", A.owner))).toBe("invalid_argument");
    expect(await code(change("no", A.owner))).toBe("invalid_argument");
    expect(await code(change(`${testSlug("wsd")}-sandbox`, A.owner))).toBe("invalid_argument");
    expect(await code(change(B.slug, A.owner))).toBe("already_exists");
  });

  it("moves the academy; the old slug brands it with the new slug and is held for 90 days", async () => {
    const old = A.slug;
    const next = testSlug("wsn");
    const r = await change(` ${next.toUpperCase()} `, A.owner);
    expect(r.slug).toBe(next);
    expect(r.previousSlug).toBe(old);
    const until = new Date(r.redirectUntil!).getTime();
    expect(until - Date.now()).toBeGreaterThan(89 * 86_400_000);
    expect(until - Date.now()).toBeLessThanOrEqual(90 * 86_400_000);

    // Old host → same academy, carrying the new slug (the console moves the browser there).
    const byOld = (await tenancy.academyProfile({ slug: old })).academy;
    expect(byOld).toMatchObject({ id: A.tenantId, slug: next });
    expect((await tenancy.academyProfile({ slug: next })).academy?.id).toBe(A.tenantId);

    // The console Worker's lookup: old host → new slug (a 301), the live slug → nothing.
    expect(await tenancy.workspaceSlugMove({ slug: old })).toEqual({ slug: next });
    expect(await tenancy.workspaceSlugMove({ slug: next })).toEqual({ slug: null });
    expect(await tenancy.workspaceSlugMove({ slug: "-" })).toEqual({ slug: null });

    // Held while the redirect lives: sign-up and another academy can't take it.
    expect(await tenancy.workspaceSlugAvailability({ slug: old })).toMatchObject({
      available: false,
      reason: "taken",
    });
    expect(await code(change(old, B.owner))).toBe("already_exists");

    // The academy itself may move back to it.
    const back = await change(old, A.owner);
    expect(back).toMatchObject({ slug: old, previousSlug: next });
    expect(await tenancy.workspaceSlugMove({ slug: old })).toEqual({ slug: null });
    expect(await tenancy.workspaceSlugMove({ slug: next })).toEqual({ slug: old });
    A.slug = old;
  });

  it("answers the same slug as a no-op", async () => {
    const r = await change(A.slug, A.owner);
    expect(r.slug).toBe(A.slug);
  });

  it("frees the old slug once the window has passed", async () => {
    const old = A.slug;
    const next = testSlug("wse");
    await change(next, A.owner);
    await withGlobal(await getOrm(), (em) =>
      em.nativeUpdate(
        TenantRow,
        { id: A.tenantId as never },
        { previousSlugUntil: new Date(Date.now() - 1000) },
      ),
    );
    expect((await tenancy.academyProfile({ slug: old })).academy).toBeNull();
    expect(await tenancy.workspaceSlugMove({ slug: old })).toEqual({ slug: null });
    expect((await tenancy.workspaceSlugAvailability({ slug: old })).available).toBe(true);
    const taken = await change(old, B.owner);
    expect(taken.slug).toBe(old);
    expect((await tenancy.academyProfile({ slug: old })).academy?.id).toBe(B.tenantId);
  });
});
