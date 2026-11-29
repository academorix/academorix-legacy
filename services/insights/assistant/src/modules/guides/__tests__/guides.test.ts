import { newPublicId, withTenant } from "@academorix/db";
import { GUIDE_MANIFEST, missingAnchors, type GuideManifestEntry } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assistant, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { AssistantSavedGuideRow } from "../../../database/entities/entities";
import { checkSavedGuide, guideFor } from "../actions/guides";
import { getOrm } from "../../../database/orm";

/*
 * Saved AI guides (plan ai-full-scope §15, `ai.guides`): flag off = not_found; owners / admins save
 * a reviewed guide whose anchors are all in the manifest; every member reads the academy's guides
 * narrowed to what they may follow; a guide whose anchor left the manifest reads as stale; another
 * academy sees nothing (RLS), and without the tenant set no row is visible.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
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
  const as = (role: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      grants: [grant(role, t.rootPath)],
    });
  return { ...t, owner: as("owner"), guardian: as("guardian") };
}

const flag = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key: "ai.guides", value, reason: "test" },
    { authData: operator },
  );

/** A console anchor anyone may follow (no permission), from the generated manifest. */
const openAnchor = Object.entries(GUIDE_MANIFEST).find(
  ([, e]) => e.apps.includes("console") && !e.permission,
)![0];
/** A console anchor that needs a permission a guardian doesn't hold. */
const staffAnchor = Object.entries(GUIDE_MANIFEST).find(
  ([, e]) => e.apps.includes("console") && e.permission === "finance.manage",
)![0];

const guide = (anchors: string[]) => ({
  title: "Find your way",
  steps: [
    { kind: "navigate", route: "finance.invoices" },
    ...anchors.map((anchor) => ({ kind: "spotlight", route: null, anchor, text: "Here" })),
  ],
});

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("guides");
  B = await academy("guidesb");
});
afterAll(async () => {
  await flag(A.tenantId, null);
  await flag(B.tenantId, null);
});

describe("saved guides (flag-off path)", () => {
  it("ai.guides off: both endpoints answer not_found", async () => {
    await expect(
      assistant.savedGuides({ app: "console" }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      assistant.saveGuide(
        { idempotencyKey: idem(), app: "console", guide: guide([openAnchor]) },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("saved guides (on)", () => {
  let savedId = "";
  beforeAll(async () => {
    await flag(A.tenantId, true);
    await flag(B.tenantId, true);
  });

  it("an owner saves a reviewed guide; a guardian may not", async () => {
    const r = await assistant.saveGuide(
      { idempotencyKey: idem(), app: "console", guide: guide([openAnchor, staffAnchor]) },
      { authData: A.owner },
    );
    savedId = r.guide.id;
    expect(r.guide.stale).toBe(false);
    expect(r.guide.guide.steps.map((s) => s.anchor ?? s.route)).toEqual([
      "finance.invoices",
      openAnchor,
      staffAnchor,
    ]);
    await expect(
      assistant.saveGuide(
        { idempotencyKey: idem(), app: "console", guide: guide([openAnchor]) },
        { authData: A.guardian },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("an anchor the manifest doesn't have, or a health word, is refused on save", async () => {
    await expect(
      assistant.saveGuide(
        { idempotencyKey: idem(), app: "console", guide: guide(["invoices.madeUp"]) },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      assistant.saveGuide(
        {
          idempotencyKey: idem(),
          app: "console",
          guide: { title: "Log an injury here", steps: [{ kind: "navigate", route: "home" }] },
        },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("each member reads the guide narrowed to what they may follow", async () => {
    const owner = await assistant.savedGuides({ app: "console" }, { authData: A.owner });
    expect(owner.guides.find((g) => g.id === savedId)?.guide.steps).toHaveLength(3);
    const fam = await assistant.savedGuides({ app: "console" }, { authData: A.guardian });
    expect(fam.guides.find((g) => g.id === savedId)?.guide.steps.map((s) => s.anchor)).toEqual([
      undefined,
      openAnchor,
    ]);
  });

  it("isolation: another academy (same person) lists nothing; RLS fails closed without a tenant", async () => {
    const sameUserInB = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID!,
      grants: [grant("owner", B.rootPath)],
    });
    expect(
      (await assistant.savedGuides({ app: "console" }, { authData: sameUserInB })).guides,
    ).toEqual([]);
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: string }[]>("SELECT count(*)::text AS n FROM assistant_saved_guides");
    expect(rows[0]!.n).toBe("0");
    const fromB = await withTenant(orm, { tenantID: B.tenantId }, async (em) => ({
      seen: await em.count(AssistantSavedGuideRow, { id: savedId }),
      deleted: await em.nativeDelete(AssistantSavedGuideRow, { id: savedId }),
    }));
    expect(fromB).toEqual({ seen: 0, deleted: 0 });
  });

  it("CI check: every saved guide's anchors exist in the manifest (a gone one reads stale)", async () => {
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(AssistantSavedGuideRow, {}),
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(missingAnchors(r.plan as never)).toEqual([]);
    // When the code drops an anchor, the read marks the guide stale and leaves the step out.
    const without: Record<string, GuideManifestEntry> = { ...GUIDE_MANIFEST };
    delete without[openAnchor];
    const read = guideFor(rows[0]!.plan as never, "console", () => true, without);
    expect(read.stale).toBe(true);
    expect(read.guide.steps.map((s) => s.anchor)).not.toContain(openAnchor);
    expect(() => checkSavedGuide(rows[0]!.plan, "console", without)).toThrow(
      /unknown guide anchors/,
    );
  });
});
