import { newPublicId, withTenant } from "@academorix/db";
import { GUIDE_MANIFEST } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assistant, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../platform/service-kit/testing";
import { AssistantSavedGuideRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * A saved guide is the academy's (ACA-2649, CTO 28 Nov): it is curated with
 * `settings.tenant.edit` on the academy root, so an admin of the North branch (who holds it on
 * North only) is refused and nothing is written; the academy's owner still saves one.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const openAnchor = Object.entries(GUIDE_MANIFEST).find(
  ([, e]) => e.apps.includes("console") && !e.permission,
)?.[0];

let tenantId = "";
let owner: AuthData;
let northAdmin: AuthData;

const flag = (value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key: "ai.guides", value, reason: "test" },
    { authData: operator },
  );

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "guides node group",
    slug: testSlug("gnode"),
    name: "guides node academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  tenantId = t.tenantId;
  owner = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  const north = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "North" },
    { authData: owner },
  );
  northAdmin = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("admin", north.path)],
  });
  await flag(true);
});
afterAll(async () => {
  await flag(null);
});

const guide = () => ({
  title: "Find your way",
  steps: [
    { kind: "navigate", route: "finance.invoices" },
    ...(openAnchor ? [{ kind: "spotlight", route: null, anchor: openAnchor, text: "Here" }] : []),
  ],
});

const count = async () =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.count(AssistantSavedGuideRow, {}));

describe("saved guides on the academy root", () => {
  it("a North branch admin is refused and nothing is written", async () => {
    const before = await count();
    await expect(
      assistant.saveGuide(
        { idempotencyKey: idem(), app: "console", guide: guide() },
        { authData: northAdmin },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    expect(await count()).toBe(before);
  });

  it("the academy's owner saves one", async () => {
    const r = await assistant.saveGuide(
      { idempotencyKey: idem(), app: "console", guide: guide() },
      { authData: owner },
    );
    expect(r.guide.id).toBeTruthy();
  });
});
