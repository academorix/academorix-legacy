import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { athleteDataGateForFile, setAthleteDataGate } from "../../../__tests__/test-fixtures";
import { fakeAi } from "../../../__tests__/fake-ai";
import { ATHLETE_DATA_REFUSED } from "../../provider/functions/provider-policy.function";
import { saveAiConfig } from "../actions/settings-read.action";

/*
 * Bedrock stays off until the AI notice names it (ai-consent-texts.md A9, DPIA addendum
 * section 5). This file pins the platform to the last notice that said only "Anthropic's Claude
 * API, in the United States" (2026-11-11.3), whatever the real constant is today, and turns every
 * Bedrock switch on: the operator flag, the platform default, a per-capability override and an
 * academy's stored choice (kept in the store, never read since ACA-4070). Nothing may reach
 * Bedrock, Settings → AI must not offer it and a save of "bedrock" is refused (no academy chooses
 * a provider since ACA-4070, owner 9 Dec 2026). bedrock.test.ts pins the two-provider notice and covers Bedrock itself.
 * Since ACA-2892 a call with athlete data is refused here (Bedrock is not allowed and neither
 * academy chose the Claude API); a call without athlete data runs on the Claude API. The ACA-2554
 * athlete-data gate is set explicitly (CTO 2 Dec 2026, g2): off for the file, and the routing case
 * runs in both states (neither academy chose the Claude API, so the gate changes nothing here).
 */
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-11.3",
}));

athleteDataGateForFile(false);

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

const gen = (a: AuthData, capability = "coach.brief") =>
  ai.generate(
    { capability, system: "You help coaches.", prompt: "Plan Tuesday's warm-up" },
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

  it("no call reaches Bedrock, whatever the flag, default, override or academy say (gate off and on)", async () => {
    try {
      for (const on of [false, true] as const) {
        await setAthleteDataGate(on);
        llm.scriptBedrock([{ text: "should not run" }]);
        // A coach brief carries athlete data: gate off, refused (ACA-2892); gate on, the Claude API
        // takes it (ACA-4070, the gate alone decides). Never Bedrock.
        for (const who of [B.coach, D.coach])
          if (on) expect((await gen(who)).provider).not.toBe("bedrock");
          else
            await expect(gen(who)).rejects.toMatchObject({
              code: "failed_precondition",
              message: ATHLETE_DATA_REFUSED,
            });
        // A call without athlete data runs on the Claude API path (the fake engine), never Bedrock.
        expect((await gen(B.coach, "onboarding.structure")).provider).not.toBe("bedrock");
        expect((await gen(D.coach, "onboarding.structure")).provider).not.toBe("bedrock");
        expect(llm.bedrockCalls()).toHaveLength(0);
        const f = await ai.providerFeatures({ capability: "coach.brief" }, { authData: B.coach });
        expect(f.provider).toBe("anthropic");
      }
    } finally {
      await setAthleteDataGate(false); // back to the file's explicit state
    }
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
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringContaining("Academorix chooses the AI provider"),
    });
    const d = await ai.aiSettings({ authData: D.owner });
    expect(d.providerChoice).toBe("default");
  });
});
