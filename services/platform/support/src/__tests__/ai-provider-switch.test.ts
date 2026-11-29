import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ai, support } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, idem } from "../../../../lib/testing";
import type { OpsProviderSwitch } from "../../../ai/src/modules/provider/functions/provider-switch";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * ACA-1386: the Ops provider switch. Operators only (the roster's `platform_config` and a fresh
 * second factor for a change), every change in the operator trail with ids and enums only, the
 * ACA-1383 allow-list enforced on save, and Amazon Bedrock off by default. The notice rule
 * (Bedrock can't be switched on while the AI notice does not name it) is pinned in
 * ai-provider-switch-notice.test.ts (an older notice) and ai/provider-switch.test.ts (pure): the
 * notice in force here already names Bedrock. These tests never switch Bedrock on: they change
 * only what is ignored while it is off, and put it back.
 */

const opts = (a: AuthData) => ({ authData: a });
const reason = "Provider switch test change";

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const code = e instanceof Error && "code" in e ? String(e.code) : "unknown";
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return `${code}/${errorCodeOf(details) ?? "-"}`;
  }
};

let W: SupportWorld;
let configOnly: AuthData;
let supportOnly: AuthData;
let staleFactor: AuthData;
beforeAll(async () => {
  [W, configOnly, supportOnly, staleFactor] = await Promise.all([
    supportWorld("aps"),
    operatorWithCapabilities(["platform_config"], { name: "Cora Config" }),
    operatorWithCapabilities(["support"], { name: "Sami Support" }),
    operatorWithCapabilities(["platform_config"], { name: "Stan Stale", fresh: false }),
  ]);
});

const write = (
  a: AuthData,
  version: string,
  s: OpsProviderSwitch,
  extra: { idempotencyKey?: string } = {},
) =>
  support.setOperatorAiProviderSwitch(
    { idempotencyKey: extra.idempotencyKey ?? idem(), version, reason, ...s },
    opts(a),
  );

describe("the Ops provider switch (ACA-1386)", () => {
  it("is refused to anyone who is not an operator, here and inside ai", async () => {
    const view = await support.operatorAiProviderSwitch(opts(configOnly));
    for (const a of [W.owner, W.admin, W.coach]) {
      expect(await outcome(support.operatorAiProviderSwitch(opts(a)))).toMatch(/^not_found\//);
      expect(await outcome(write(a, view.version, view.current))).toBe(
        "not_found/support_not_found",
      );
      expect(await outcome(ai.aiProviderSwitchPlan({}, opts(a)))).toBe(
        "permission_denied/ai_platform_operators_only",
      );
    }
    // An operator without a second factor on this sign-in.
    const noFactor = authAs({ tenantID: null, name: "Op", operator: true });
    expect(await outcome(support.operatorAiProviderSwitch(opts(noFactor)))).toMatch(
      /^permission_denied\//,
    );
  });

  it("changes only with platform_config and a fresh second factor", async () => {
    const view = await support.operatorAiProviderSwitch(opts(supportOnly));
    expect(view.canEdit).toBe(false);
    expect(await outcome(write(supportOnly, view.version, view.current))).toBe(
      "not_found/support_not_found",
    );
    expect(await outcome(write(staleFactor, view.version, view.current))).toBe(
      "permission_denied/operator_step_up_required",
    );
    expect((await support.operatorAiProviderSwitch(opts(configOnly))).canEdit).toBe(true);
  });

  it("shows Bedrock off by default, the allow-list and the notice", async () => {
    const view = await support.operatorAiProviderSwitch(opts(configOnly));
    expect(view.current.bedrock).toBe(false);
    expect(view.effective).toMatchObject({
      bedrockFlagOn: false,
      bedrockAllowed: false,
      platformProvider: "anthropic",
    });
    expect(view.rules.offers).toContainEqual({
      model: "zai.glm-5",
      region: "eu-north-1",
      area: "eu",
    });
    expect(view.rules.defaultRegion).toBe("eu-north-1");
    // The model tiers (ACA-2616): each tier's allow-list and default, and what runs now.
    expect(view.rules.tiers).toEqual({
      deep: {
        allowed: ["moonshotai.kimi-k2.5", "zai.glm-5"],
        defaultModel: "moonshotai.kimi-k2.5",
      },
      main: {
        allowed: ["zai.glm-5", "minimax.minimax-m2.5", "moonshotai.kimi-k2.5"],
        defaultModel: "zai.glm-5",
      },
      fast: {
        allowed: ["zai.glm-4.7-flash", "minimax.minimax-m2.5", "openai.gpt-oss-20b"],
        defaultModel: "zai.glm-4.7-flash",
      },
      vision: { allowed: ["moonshotai.kimi-k2.5"], defaultModel: "moonshotai.kimi-k2.5" },
    });
    expect(view.effective.tierModels).toEqual({
      deep: "moonshotai.kimi-k2.5",
      main: "zai.glm-5",
      fast: "zai.glm-4.7-flash",
      vision: "moonshotai.kimi-k2.5",
    });
    expect(view.version).toMatch(/^[0-9a-f]{16}$/);
  });

  it("refuses a Region off the allow-list or one that lacks a tier's model, and writes nothing", async () => {
    const view = await support.operatorAiProviderSwitch(opts(configOnly));
    // us-east-1 offers GLM-5 only: the deep tier's Kimi K2.5 is not there.
    expect(
      await outcome(
        write(configOnly, view.version, { ...view.current, bedrockRegion: "us-east-1" }),
      ),
    ).toBe("failed_precondition/ai_bedrock_model_not_in_region");
    expect(
      await outcome(
        write(configOnly, view.version, { ...view.current, bedrockRegion: "me-central-1" }),
      ),
    ).toBe("failed_precondition/ai_bedrock_region_refused");
    expect(
      await outcome(
        write(configOnly, view.version, {
          ...view.current,
          byCapability: { "Not A Capability": "anthropic" },
        }),
      ),
    ).toBe("failed_precondition/ai_provider_switch_capability_invalid");
    expect((await support.operatorAiProviderSwitch(opts(configOnly))).version).toBe(view.version);
  });

  it("makes one audited change, refuses a stale version, and goes back", async () => {
    const before = await support.operatorAiProviderSwitch(opts(configOnly));
    const next: OpsProviderSwitch = {
      ...before.current,
      byCapability: { ...before.current.byCapability, "assistant.web": "anthropic" },
    };
    const after = await write(configOnly, before.version, next);
    expect(after.current.byCapability["assistant.web"]).toBe("anthropic");
    expect(after.current.bedrock).toBe(false);
    expect(after.version).not.toBe(before.version);

    // A change made from the old version is refused: the screen reloads.
    expect(await outcome(write(configOnly, before.version, before.current))).toBe(
      "aborted/ai_provider_switch_stale",
    );

    const { entries } = await support.operatorTrail({}, opts(W.operator));
    const row = entries.find(
      (e) => e.action === "ai.provider_switch.changed" && e.operatorName === "Cora Config",
    );
    expect(row).toMatchObject({ tenantId: null, source: "action" });
    expect(row?.body).toContain("ai.provider.byCapability");
    expect(row?.body).toContain(reason);
    expect(row?.body).not.toContain("usr_");

    // Back as it was (Bedrock was never switched on).
    const back = await write(configOnly, after.version, before.current);
    expect(back.current).toEqual(before.current);
    expect(back.effective.bedrockAllowed).toBe(false);
  });

  it("answers the same change for a replayed Idempotency-Key", async () => {
    const view = await support.operatorAiProviderSwitch(opts(configOnly));
    const key = idem();
    const first = await write(configOnly, view.version, view.current, { idempotencyKey: key });
    const again = await write(configOnly, view.version, view.current, { idempotencyKey: key });
    expect(again).toEqual(first);
  });
});

describe("the model tiers through Ops → Flags (ACA-2616)", () => {
  const setFlag = (key: string, value: string | null) =>
    support.setGlobalFlag({ idempotencyKey: idem(), key, value, reason }, opts(configOnly));

  it("sets a tier to another of its models, audited, and back to the default", async () => {
    expect(await outcome(setFlag("ai.model.main", "minimax.minimax-m2.5"))).toBe("ok");
    const view = await support.operatorAiProviderSwitch(opts(configOnly));
    expect(view.effective.tierModels.main).toBe("minimax.minimax-m2.5");
    expect(await outcome(setFlag("ai.model.main", null))).toBe("ok");
    expect(
      (await support.operatorAiProviderSwitch(opts(configOnly))).effective.tierModels.main,
    ).toBe("zai.glm-5");
  });

  it("refuses a model off the tier's list or with no offer in the Region (gpt-oss-20b: no price yet)", async () => {
    expect(await outcome(setFlag("ai.model.fast", "openai.gpt-oss-20b"))).toBe(
      "failed_precondition/ai_bedrock_model_not_in_region",
    );
    expect(await outcome(setFlag("ai.model.deep", "zai.glm-4.7-flash"))).toBe(
      "failed_precondition/ai_bedrock_model_refused",
    );
    expect((await support.operatorAiProviderSwitch(opts(configOnly))).effective.tierModels).toEqual(
      {
        deep: "moonshotai.kimi-k2.5",
        main: "zai.glm-5",
        fast: "zai.glm-4.7-flash",
        vision: "moonshotai.kimi-k2.5",
      },
    );
  });

  it("needs platform_config and a fresh second factor, like every flag", async () => {
    expect(
      await outcome(
        support.setGlobalFlag(
          { idempotencyKey: idem(), key: "ai.model.main", value: "zai.glm-5", reason },
          opts(supportOnly),
        ),
      ),
    ).toMatch(/^(not_found|permission_denied)\//);
    expect(
      await outcome(
        support.setGlobalFlag(
          { idempotencyKey: idem(), key: "ai.model.main", value: "zai.glm-5", reason },
          opts(staleFactor),
        ),
      ),
    ).toBe("permission_denied/operator_step_up_required");
  });
});
