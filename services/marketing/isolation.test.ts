import { emptyAudience } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, people } from "~encore/clients";

import { idem } from "../lib/testing";
import { buildTestWorld, draft, type TestWorld } from "../people/testing";
import { getOrm } from "./orm";

/*
 * Tenant isolation: academy B gets not_found / zero rows for academy A's campaigns, audiences,
 * templates and a person's consent; RLS is fail-closed (a query outside `withTenant` sees no
 * rows at all).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: TestWorld;
let B: TestWorld;
let campaignId: string;
let audienceId: string;
let templateId: string;
let guardianA: string;

const content = { default: { en: { body: "Hello {{first_name}}" } } };

beforeAll(async () => {
  A = await buildTestWorld("mia");
  B = await buildTestWorld("mib");
  guardianA = (
    await people.createAthlete(draft(A.teams.u10.id) as never, { authData: A.frontDesk })
  ).guardians[0]!.userId;
  const s = await marketing.marketingSettings({ authData: A.owner });
  await marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId: guardianA,
      channels: ["email"],
      value: "opt_in",
      source: "console_staff",
      textVersion: s.consentTextVersion,
    },
    { authData: A.owner },
  );
  campaignId = (
    await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "A only",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["email"],
        content,
      },
      { authData: A.owner },
    )
  ).id;
  audienceId = (
    await marketing.createAudience(
      { idempotencyKey: idem(), name: "A families", filters: emptyAudience() },
      { authData: A.owner },
    )
  ).id;
  templateId = (
    await marketing.createMarketingTemplate(
      { idempotencyKey: idem(), name: "A template", channels: ["email"], content },
      { authData: A.owner },
    )
  ).id;
});

describe("marketing isolation", () => {
  it("list: B sees none of A's campaigns, audiences or templates", async () => {
    expect((await marketing.campaigns({}, { authData: A.owner })).items.map((c) => c.id)).toContain(
      campaignId,
    );
    expect(
      (await marketing.campaigns({}, { authData: B.owner })).items.map((c) => c.id),
    ).not.toContain(campaignId);
    expect((await marketing.audiences({ authData: B.owner })).items.map((x) => x.id)).not.toContain(
      audienceId,
    );
    expect(
      (await marketing.marketingTemplates({ authData: B.owner })).items.map((x) => x.id),
    ).not.toContain(templateId);
  });

  it("get / update / cancel: A's campaign is not found for B", async () => {
    expect(await code(marketing.campaign({ campaignId }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        marketing.updateCampaign(
          { idempotencyKey: idem(), campaignId, version: 1, name: "Hijack" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        marketing.cancelCampaign(
          { idempotencyKey: idem(), campaignId, version: 1 },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        marketing.updateAudience(
          { idempotencyKey: idem(), audienceId, name: "Hijack" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("consent: A's guardian is not found in B, and B's audiences never include them", async () => {
    expect(
      await code(marketing.personMarketingConsent({ userId: guardianA }, { authData: B.owner })),
    ).toBe("not_found");
    const p = await marketing.previewMarketingAudience(
      { filters: { ...emptyAudience(), userIds: [guardianA] }, channels: ["email"] },
      { authData: B.owner },
    );
    expect(p.recipients).toBe(0);
  });

  it("RLS is fail-closed: a query without withTenant sees no rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of [
      "campaigns",
      "audiences",
      "templates",
      "consent_records",
      "sends",
      "marketing_settings",
    ]) {
      const rows = await conn.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`);
      expect(rows[0]!.n, t).toBe(0);
    }
  });
});
