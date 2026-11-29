import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { BEDROCK_NOTICE_FIRST } from "../actions/api";
import { fakeAi } from "../../../__tests__/fake-ai";
import { saveAiConfig } from "../actions/settings-read";

/*
 * Bedrock stays off until the AI notice names it (ai-consent-texts.md A9, DPIA addendum
 * section 5). This file pins the platform to the last notice that said only "Anthropic's Claude
 * API, in the United States" (2026-11-11.3), whatever the real constant is today, and turns every
 * Bedrock switch on: the operator flag, the platform default, a per-capability override and an
 * academy's stored choice. Nothing may reach Bedrock, Settings → AI must not offer it and a save
 * of "bedrock" is refused. bedrock.test.ts pins the two-provider notice and covers Bedrock itself.
 */
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-11.3",
}));

const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const globalFlag = (key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );

async function academy(slug: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${slug} group`,
    slug: testSlug(slug),
    name: `${slug} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  const coach = authAs({
    tenantID: t.tenantId,
    userID: newPublicId("user"),
    grants: [grant("coach", t.rootPath)],
  });
  await ai.updateAiSettings(
    { idempotencyKey: idem(), acceptedNotice: AI_NOTICE_VERSION, enabled: true, monthlyCap: null },
    { authData: owner },
  );
  return { tenantId: t.tenantId, owner, coach };
}

const gen = (a: AuthData) =>
  ai.generate(
    { capability: "coach.brief", system: "You help coaches.", prompt: "Plan Tuesday's warm-up" },
    { authData: a },
  );

let B: Awaited<ReturnType<typeof academy>>; // a stored Bedrock choice
let D: Awaited<ReturnType<typeof academy>>; // follows the platform default

beforeAll(async () => {
  B = await academy("aibn");
  D = await academy("aidn");
  // A Bedrock choice already stored (e.g. saved before this check existed), in the Settings
  // Service where the academy's AI switches live.
  await saveAiConfig(B.tenantId, B.owner.userID, {
    enabled: true,
    provider: "bedrock",
    monthlyCap: null,
    noticeAccepted: AI_NOTICE_VERSION,
  });
  await globalFlag("ai.provider.bedrock", true);
  await globalFlag("ai.provider.default", "bedrock");
  await globalFlag("ai.provider.byCapability", '{"coach.brief":"bedrock"}');
});

afterEach(() => llm.restore());
afterAll(async () => {
  for (const k of ["ai.provider.bedrock", "ai.provider.default", "ai.provider.byCapability"])
    await globalFlag(k, null);
});

describe("Bedrock while the AI notice names only the Claude API (2026-11-11.3)", () => {
  it("runs under the pinned US-only notice", () => {
    expect(AI_NOTICE_VERSION).toBe("2026-11-11.3");
  });

  it("every call runs on the Claude API, whatever the flag, default, override or academy say", async () => {
    llm.scriptBedrock([{ text: "should not run" }]);
    // The Claude API path (the fake engine under test answers as "test"), never Bedrock.
    expect((await gen(B.coach)).provider).not.toBe("bedrock");
    expect((await gen(D.coach)).provider).not.toBe("bedrock");
    expect(llm.bedrockCalls()).toHaveLength(0);
    const f = await ai.providerFeatures({ capability: "coach.brief" }, { authData: B.coach });
    expect(f.provider).toBe("anthropic");
  });

  it("Settings → AI does not offer Bedrock and a save of 'bedrock' is refused on the server", async () => {
    const s = await ai.aiSettings({ authData: B.owner });
    expect(s).toMatchObject({ provider: "anthropic", canChooseProvider: false, choices: [] });
    expect(s.providers.map((p) => p.id)).toEqual(["anthropic"]);
    await expect(
      ai.updateAiSettings(
        { idempotencyKey: idem(), enabled: true, provider: "bedrock", monthlyCap: null },
        { authData: D.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: BEDROCK_NOTICE_FIRST });
    const d = await ai.aiSettings({ authData: D.owner });
    expect(d.providerChoice).toBe("default");
  });
});
