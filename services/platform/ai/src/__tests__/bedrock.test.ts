import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION, errorCodeOf } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { bufferedStepSocket, remoteModel, type RemoteStepDone } from "#lib/ai/remote-model";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm as configOrm } from "../../../config/src/database/orm";
import { AI_PLATFORM_OFF, BEDROCK_OFF } from "../modules/ai/actions/api.action";
import { AiUsageRow } from "../database/entities/entities";
import { athleteDataGateForFile, setAthleteDataGate } from "./test-fixtures";
import { fakeAi } from "./fake-ai";
import { getOrm } from "../database/orm";
import { NOT_WITH_PROVIDER } from "../modules/provider/functions/provider-features.function";
import { ATHLETE_DATA_REFUSED } from "../modules/provider/functions/provider-policy.function";

/*
 * Amazon Bedrock (Z.ai GLM-5 in eu-north-1) as the second provider, through the real endpoints
 * and the REAL `@ai-sdk/amazon-bedrock/mantle` model over a Mantle-shaped fake (fakeAi().scriptBedrock,
 * platform/service-kit/ai/bedrock-mantle-fake.ts): what reaches Bedrock is recorded exactly as Mantle would read
 * it. Covers the provider switch, the GLM-5 / eu-north-1 lock, tool calling and streaming through
 * ai.step, the capability matrix (web search, vision and caching are the Claude API's), the Region
 * on each ai_usage row, redaction before either provider and the kill switch on both.
 */

/*
 * Bedrock is used only under an AI notice that names it (provider-policy.ts `noticeNamesBedrock`):
 * pin the first two-provider notice here so this file covers Bedrock whatever the constant is.
 * bedrock-notice.test.ts pins the older US-only notice and checks Bedrock stays off under it.
 */
vi.mock("@academorix/domain", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  AI_NOTICE_VERSION: "2026-11-13.1",
}));

/*
 * The ACA-2554 athlete-data gate, set explicitly (CTO 2 Dec 2026, g2; never the environment's
 * default): on for the file, so the academy that chose the Claude API keeps it; the operator
 * override cases run in both states.
 */
athleteDataGateForFile(true);
const GATE_STATES = [false, true] as const;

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
/**
 * Store a flag value straight into config's table, past the format check: the rows an operator
 * saved before the formats existed. The server must still refuse them (second line of defence).
 */
const legacyGlobalFlag = async (key: string, value: string) =>
  withGlobal(await configOrm(), (em) =>
    em.execute(
      `INSERT INTO flag_overrides_global (key, value, updated_by, updated_at)
       VALUES (?, ?::jsonb, ?, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value), fromPublicId("user", operator.userID)],
      "run",
    ),
  );
const tenantFlag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

interface Academy {
  tenantId: string;
  owner: AuthData;
  coach: AuthData;
}

async function academy(slug: string, provider: "default" | "anthropic" | "bedrock" | null) {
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
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      ...(provider ? { provider } : {}),
      monthlyCap: null,
    },
    { authData: owner },
  );
  return { tenantId: t.tenantId, owner, coach } satisfies Academy;
}

const gen = (
  a: AuthData,
  prompt = "Plan Tuesday's warm-up",
  extra: Partial<Parameters<typeof ai.generate>[0]> = {},
) =>
  ai.generate(
    { capability: "coach.brief", system: "You help coaches.", prompt, ...extra },
    { authData: a },
  );

let orm: Awaited<ReturnType<typeof getOrm>>;

const lastRow = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOne(AiUsageRow, {}, { orderBy: { createdAt: "desc" } }),
  );

const rows = (tenantId: string) =>
  withTenant(orm, { tenantID: tenantId }, (em) => em.count(AiUsageRow, {}));

/** One ai.step through the product's remote model adapter (buffered twin under encore test). */
async function step(
  a: AuthData,
  o: { prompt: unknown[]; tools?: unknown[]; mode?: "web"; turnId?: string; stepsUsed?: number },
) {
  const done: RemoteStepDone[] = [];
  const model = remoteModel({
    open: async () => bufferedStepSocket((req) => ai.stepOnce(req, { authData: a })),
    capability: o.mode === "web" ? "assistant.web" : "assistant.chat",
    turnId: o.turnId ?? crypto.randomUUID(),
    ...(o.stepsUsed ? { stepsUsed: o.stepsUsed } : {}),
    ...(o.mode ? { mode: o.mode } : {}),
    onStepDone: (d) => done.push(d),
  });
  const res = await model.doStream({
    prompt: o.prompt as never,
    ...(o.tools ? { tools: o.tools as never } : {}),
    maxOutputTokens: 300,
  });
  const reader = res.stream.getReader();
  const out = {
    text: "",
    calls: [] as { id: string; name: string; input: string }[],
    finish: "",
    error: null as string | null,
    done,
  };
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    if (value.type === "text-delta") out.text += value.delta;
    if (value.type === "tool-call")
      out.calls.push({ id: value.toolCallId, name: value.toolName, input: value.input });
    if (value.type === "finish") out.finish = value.finishReason.unified;
    if (value.type === "error") out.error = (value.error as Error).message;
  }
  return out;
}

const childrenTool = {
  type: "function",
  name: "children",
  description: "The guardian's children (AI-consented only)",
  inputSchema: { type: "object", properties: { term: { type: "string" } }, required: [] },
};

let B: Academy; // chose Bedrock
let D: Academy; // follows the platform default

beforeAll(async () => {
  orm = await getOrm();
  await globalFlag("ai.provider.bedrock", true);
  B = await academy("aibr", "bedrock");
  D = await academy("aibd", "default");
});

afterEach(() => llm.restore());
afterAll(async () => {
  for (const k of [
    "ai.provider.bedrock",
    "ai.provider.default",
    "ai.provider.byCapability",
    "ai.model.main",
    "ai.model.fast",
    "ai.bedrock.region",
    "ai.promptCaching",
    "ai.engine",
    "ai.routing.smallModel",
  ])
    await globalFlag(k, null);
  await tenantFlag(B.tenantId, "ai.webSearch", null);
  await globalFlag("ai.webSearch.allowedDomains", null);
});

describe("Bedrock: a one-shot call runs GLM-5 in eu-north-1 through the Mantle chat API", () => {
  it("sends the redacted request with the bearer key and records the Region on the row", async () => {
    llm.scriptBedrock([{ text: "Start with rondos." }]);
    const r = await gen(B.coach, "Warm-up ideas? Reply to sara.h@example.ae or +971 50 123 4567");
    expect(r).toMatchObject({
      provider: "bedrock",
      model: "zai.glm-5",
      text: "Start with rondos.",
    });
    const sent = llm.bedrockCalls();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      region: "eu-north-1",
      modelId: "zai.glm-5",
      stream: false,
      bearer: true,
    });
    const body = JSON.stringify(sent[0]!.body);
    expect(body).not.toContain("sara.h@example.ae");
    expect(body).not.toContain("123 4567");
    expect(body).toContain("[email]");
    expect(sent[0]!.body.messages?.[0]).toEqual({ role: "system", content: "You help coaches." });
    expect(r.redactions).toBeGreaterThanOrEqual(2);
    // No Anthropic-only options reach Bedrock.
    expect(body).not.toMatch(/inferenceGeo|inference_geo|fallbacks|cache_control|cachePoint/);
    expect(Object.keys(sent[0]!.body).sort()).toEqual(["max_tokens", "messages", "model"]);
    const row = await lastRow(B.tenantId);
    expect(row).toMatchObject({ provider: "bedrock", model: "zai.glm-5", region: "eu-north-1" });
  });

  it("the Claude API row has no Region (its location is inference_geo)", async () => {
    llm.scriptBedrock([{ text: "should not run" }]); // any Bedrock call would be recorded
    await globalFlag("ai.provider.default", "anthropic");
    // A call without athlete data: the Ops default on the Claude API takes it (ACA-2892 fix round).
    await gen(D.coach, "Plan the setup", { capability: "onboarding.structure" });
    const row = await lastRow(D.tenantId);
    expect(row?.provider).not.toBe("bedrock");
    expect(row?.region).toBeNull();
    expect(llm.bedrockCalls()).toHaveLength(0);
  });

  it("maps a GLM-5 Mantle tool_calls entry back to the product's tool call", async () => {
    llm.scriptBedrock([{ toolCalls: [{ name: "propose_plan", input: { minutes: 15 } }] }]);
    const r = await gen(B.coach, "Draft a plan", {
      tools: [
        {
          name: "propose_plan",
          description: "Propose a session plan",
          inputSchema: JSON.stringify({
            type: "object",
            properties: { minutes: { type: "number" } },
          }),
        },
      ],
    });
    expect(r.toolCalls).toEqual([{ name: "propose_plan", input: '{"minutes":15}' }]);
    const tools = llm.bedrockCalls()[0]!.body.tools ?? [];
    expect(tools.map((t) => t.function?.name)).toEqual(["propose_plan"]);
  });

  it("a Bedrock refusal (content filtered) is the stable refusal, never an empty answer", async () => {
    llm.scriptBedrock([{ text: "", stopReason: "content_filter" }]);
    await expect(gen(B.coach)).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("Bedrock: tool calling and streaming through the same agent step (ai.step)", () => {
  it("step 1 calls a tool, step 2 reads its result; done frames carry GLM-5 and the caps hold", async () => {
    llm.scriptBedrock([
      { toolCalls: [{ name: "children", input: { term: "autumn" } }] },
      { text: "Maya trains on Tuesdays." },
    ]);
    const turnId = crypto.randomUUID();
    const q = [
      { role: "system", content: "Answer from the tools only." },
      { role: "user", content: [{ type: "text", text: "When does my child train?" }] },
    ];
    const s1 = await step(B.coach, { prompt: q, tools: [childrenTool], turnId });
    expect(s1.error).toBeNull();
    expect(s1.calls).toHaveLength(1);
    expect(s1.calls[0]).toMatchObject({ name: "children", input: '{"term":"autumn"}' });
    expect(s1.finish).toBe("tool-calls");
    expect(s1.done[0]).toMatchObject({ model: "zai.glm-5" });
    const first = llm.bedrockCalls()[0]!;
    expect(first).toMatchObject({ stream: true, region: "eu-north-1", modelId: "zai.glm-5" });
    expect(first.body.tools?.[0]?.function?.name).toBe("children");
    // The engine's output cap reaches Mantle as the Chat Completions max_tokens.
    expect(first.body.max_tokens).toBe(300);

    const s2 = await step(B.coach, {
      prompt: [
        ...q,
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: s1.calls[0]!.id,
              toolName: "children",
              input: { term: "autumn" },
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: s1.calls[0]!.id,
              toolName: "children",
              output: {
                type: "json",
                value: { children: [{ firstName: "Maya", email: "maya.k@example.ae" }] },
              },
            },
          ],
        },
      ],
      tools: [childrenTool],
      turnId,
      stepsUsed: 1,
    });
    expect(s2.error).toBeNull();
    expect(s2.text).toBe("Maya trains on Tuesdays.");
    expect(s2.finish).toBe("stop");
    // The tool result reached Mantle as a `tool` message, redacted like everything else.
    const secondBody = llm.bedrockCalls()[1]!.body;
    expect(secondBody.messages?.some((m) => m.role === "tool")).toBe(true);
    const second = JSON.stringify(secondBody);
    expect(second).not.toContain("maya.k@example.ae");
    const rows2 = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.find(AiUsageRow, { turnId }, { orderBy: { step: "asc" } }),
    );
    expect(rows2.map((r) => [r.step, r.provider, r.region])).toEqual([
      [1, "bedrock", "eu-north-1"],
      [2, "bedrock", "eu-north-1"],
    ]);
  });

  it("prompt caching on: Bedrock gets no cache markers (the Claude API's only)", async () => {
    await globalFlag("ai.promptCaching", true);
    llm.scriptBedrock([{ text: "ok" }]);
    const r = await step(B.coach, {
      prompt: [
        { role: "system", content: "Be brief." },
        { role: "user", content: [{ type: "text", text: "Hello" }] },
      ],
      tools: [childrenTool],
    });
    expect(r.error).toBeNull();
    expect(JSON.stringify(llm.bedrockCalls()[0]!.body)).not.toMatch(/cachePoint|cache_control/);
    await globalFlag("ai.promptCaching", null);
  });
});

describe("Bedrock: the capability matrix is enforced before any call", () => {
  it("web mode answers 'not available with this AI provider', calls nothing, spends nothing", async () => {
    await tenantFlag(B.tenantId, "ai.webSearch", true);
    await globalFlag("ai.webSearch.allowedDomains", "theifab.com");
    llm.scriptBedrock([{ text: "should not run" }]);
    llm.scriptSteps([{ text: "should not run" }]);
    const before = await rows(B.tenantId);
    const r = await step(B.coach, {
      mode: "web",
      prompt: [
        { role: "system", content: "Answer from the public web only." },
        { role: "user", content: [{ type: "text", text: "What is offside?" }] },
      ],
    });
    expect(r.error).toBe(NOT_WITH_PROVIDER.webSearch);
    expect(llm.bedrockCalls()).toHaveLength(0);
    expect(llm.stepCalls()).toHaveLength(0);
    expect(await rows(B.tenantId)).toBe(before);
  });

  it("a call that needs vision runs on Bedrock's vision tier (Kimi K2.5), never a text model", async () => {
    llm.scriptBedrock([{ text: "A keyframe." }]);
    const r = await gen(B.coach, "Describe the keyframe", { needs: ["vision"] });
    expect(r).toMatchObject({ provider: "bedrock", model: "moonshotai.kimi-k2.5" });
    expect(llm.bedrockCalls().map((c) => c.modelId)).toEqual(["moonshotai.kimi-k2.5"]);
    expect((await lastRow(B.tenantId))?.tier).toBe("vision");
    // ACA-2892 fix round: an image is athlete data, so Ops' Claude API default never takes it.
    await globalFlag("ai.provider.default", "anthropic");
    llm.scriptBedrock([{ text: "A keyframe." }]);
    expect(await gen(D.coach, "Describe the keyframe", { needs: ["vision"] })).toMatchObject({
      provider: "bedrock",
      model: "moonshotai.kimi-k2.5",
    });
    await expect(gen(D.coach, "x", { needs: ["teleport"] })).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("the assistant can ask what a capability's provider can do", async () => {
    const f = await ai.providerFeatures({ capability: "assistant.web" }, { authData: B.coach });
    expect(f).toEqual({
      provider: "bedrock",
      webSearch: false,
      vision: true,
      promptCaching: false,
    });
    await globalFlag(
      "ai.provider.byCapability",
      '{"assistant.web":"anthropic","website.section":"anthropic"}',
    );
    // ACA-2892 fix round: the web assistant carries athlete data, so an operator's Claude API
    // override never moves it; a capability without athlete data does move.
    const g = await ai.providerFeatures({ capability: "assistant.web" }, { authData: B.coach });
    expect(g).toMatchObject({ provider: "bedrock", webSearch: false });
    const w = await ai.providerFeatures({ capability: "website.section" }, { authData: B.coach });
    expect(w).toMatchObject({ provider: "anthropic", webSearch: true });
    await globalFlag("ai.provider.byCapability", null);
  });

  it("an operator's Claude API override never takes the web assistant's athlete data: refused (ACA-2892), gate on or off", async () => {
    await tenantFlag(D.tenantId, "ai.webSearch", true);
    await globalFlag("ai.webSearch.allowedDomains", "theifab.com");
    await globalFlag("ai.provider.default", "bedrock");
    await globalFlag("ai.provider.byCapability", '{"assistant.web":"anthropic"}');
    try {
      for (const on of GATE_STATES) {
        await setAthleteDataGate(on);
        llm.scriptBedrock([{ text: "should not run" }]);
        llm.scriptSteps([{ text: "should not run" }]);
        const before = await rows(D.tenantId);
        const r = await step(D.coach, {
          mode: "web",
          prompt: [
            { role: "system", content: "Answer from the public web only." },
            { role: "user", content: [{ type: "text", text: "What is offside?" }] },
          ],
        });
        expect(r.error, `gate ${String(on)}`).toBe(ATHLETE_DATA_REFUSED);
        expect(llm.bedrockCalls()).toHaveLength(0);
        expect(llm.stepCalls()).toHaveLength(0);
        expect(await rows(D.tenantId)).toBe(before);
      }
    } finally {
      await setAthleteDataGate(true);
      await globalFlag("ai.provider.byCapability", null);
      await tenantFlag(D.tenantId, "ai.webSearch", null);
    }
  });
});

describe("the provider switch (ai.provider.default, ai.provider.byCapability)", () => {
  it("an academy on 'Platform default' follows the operator's switch, no deploy", async () => {
    await globalFlag("ai.provider.default", "bedrock");
    llm.scriptBedrock([{ text: "via Bedrock" }]);
    expect((await gen(D.coach)).provider).toBe("bedrock");
    await globalFlag("ai.provider.default", "anthropic");
    // ACA-2892 fix round: the Claude API default takes only calls without athlete data.
    llm.scriptBedrock([{ text: "still Bedrock" }]);
    expect((await gen(D.coach)).provider).toBe("bedrock");
    expect(
      (await gen(D.coach, "Plan the setup", { capability: "onboarding.structure" })).provider,
    ).not.toBe("bedrock");
  });

  it("a per-capability override to the Claude API moves only a call without athlete data (ACA-2892)", async () => {
    await globalFlag(
      "ai.provider.byCapability",
      '{"coach.brief":"anthropic","onboarding.structure":"anthropic"}',
    );
    try {
      for (const on of GATE_STATES) {
        await setAthleteDataGate(on);
        const n = llm.bedrockCalls().length;
        llm.scriptBedrock([{ text: "stays on Bedrock" }]);
        expect((await gen(B.coach)).provider, `gate ${String(on)}`).toBe("bedrock");
        expect(llm.bedrockCalls()).toHaveLength(n + 1);
        expect(
          (await gen(B.coach, "Plan the setup", { capability: "onboarding.structure" })).provider,
          `gate ${String(on)}`,
        ).not.toBe("bedrock");
        expect(llm.bedrockCalls()).toHaveLength(n + 1);
      }
    } finally {
      await setAthleteDataGate(true);
      await globalFlag("ai.provider.byCapability", null);
    }
  });

  it("an override to Bedrock never moves an academy that chose the Claude API (gate on); Settings → AI lists what moves", async () => {
    await setAthleteDataGate(true); // explicit: the academy's own Claude API choice carries athlete data
    const A = await academy("aiba", "anthropic");
    await globalFlag("ai.provider.default", "anthropic");
    await globalFlag(
      "ai.provider.byCapability",
      '{"coach.brief":"bedrock","assistant.web":"anthropic","website.section":"anthropic"}',
    );
    try {
      llm.scriptBedrock([{ text: "should not run" }]);
      expect((await gen(A.coach)).provider).not.toBe("bedrock");
      expect(llm.bedrockCalls()).toHaveLength(0);
      expect(await ai.aiSettings({ authData: A.owner })).toMatchObject({
        provider: "anthropic",
        capabilityProviders: [],
      });
      // Ops' default is the Claude API, but athlete data never follows an operator there (ACA-2892
      // fix round): the academy's features run on Bedrock, and the screen lists the capabilities
      // without athlete data that do follow the Claude API.
      expect(await ai.aiSettings({ authData: D.owner })).toMatchObject({
        provider: "bedrock",
        capabilityProviders: [
          { capability: "facilities.venue-draft", provider: "anthropic" },
          { capability: "onboarding.guide", provider: "anthropic" },
          { capability: "onboarding.structure", provider: "anthropic" },
          { capability: "website.section", provider: "anthropic" },
          { capability: "website.translation", provider: "anthropic" },
        ],
      });
      llm.scriptBedrock([{ text: "via Bedrock" }]);
      expect((await gen(D.coach)).provider).toBe("bedrock");
      // An academy on Bedrock sees what an override keeps on the Claude API (no athlete data).
      expect((await ai.aiSettings({ authData: B.owner })).capabilityProviders).toEqual([
        { capability: "website.section", provider: "anthropic" },
      ]);
      expect((await ai.aiSettings({ authData: D.coach })).capabilityProviders).toEqual([]);
    } finally {
      await globalFlag("ai.provider.byCapability", null);
    }
  });

  it("flag off (ai.provider.bedrock): Bedrock is hidden and refused whatever else says Bedrock", async () => {
    await globalFlag("ai.provider.default", "bedrock");
    await globalFlag("ai.provider.byCapability", '{"coach.brief":"bedrock"}');
    await globalFlag("ai.provider.bedrock", false);
    try {
      llm.scriptBedrock([{ text: "should not run" }]);
      // ACA-2892: a coach brief carries athlete data, so with Bedrock off it is refused, never
      // moved to the Claude API (neither academy chose the Claude API itself).
      for (const who of [B.coach, D.coach])
        await expect(gen(who)).rejects.toMatchObject({
          code: "failed_precondition",
          message: ATHLETE_DATA_REFUSED,
        });
      expect(llm.bedrockCalls()).toHaveLength(0);
      // A call without athlete data still runs on the Claude API, never on Bedrock.
      expect(
        (await gen(D.coach, "Plan the setup", { capability: "onboarding.structure" })).provider,
      ).not.toBe("bedrock");
      expect(llm.bedrockCalls()).toHaveLength(0);
      const s = await ai.aiSettings({ authData: B.owner });
      expect(s.provider).toBe("anthropic");
      expect(s.canChooseProvider).toBe(false);
      expect(s.providers.map((p) => p.id)).toEqual(["anthropic"]);
      await expect(
        ai.updateAiSettings(
          { idempotencyKey: idem(), enabled: true, provider: "bedrock", monthlyCap: null },
          { authData: B.owner },
        ),
      ).rejects.toMatchObject({ code: "failed_precondition", message: BEDROCK_OFF });
      // A save without a provider keeps the stored choice (still Bedrock for when it's back).
      const kept = await ai.updateAiSettings(
        { idempotencyKey: idem(), enabled: true, monthlyCap: 50 },
        { authData: B.owner },
      );
      expect(kept.providerChoice).toBe("bedrock");
    } finally {
      await globalFlag("ai.provider.bedrock", true);
      await globalFlag("ai.provider.default", null);
      await globalFlag("ai.provider.byCapability", null);
    }
  });

  it("Settings → AI shows the choice, model, Region and capability notes while Bedrock is on", async () => {
    const s = await ai.aiSettings({ authData: B.owner });
    expect(s).toMatchObject({
      provider: "bedrock",
      providerChoice: "bedrock",
      // `ai.provider.default` unset: the platform default is the Claude API (ACA-2554).
      defaultProvider: "anthropic",
      canChooseProvider: true,
      choices: ["default", "anthropic", "bedrock"],
    });
    const bedrock = s.providers.find((p) => p.id === "bedrock");
    expect(bedrock).toMatchObject({
      model: "zai.glm-5",
      region: "eu-north-1",
      secretName: "BedrockApiKey",
      features: { webSearch: false, vision: true, promptCaching: false, inferenceGeo: false },
    });
    expect(s.providers.find((p) => p.id === "anthropic")).toMatchObject({
      region: null,
      features: { webSearch: true, vision: true, promptCaching: true, inferenceGeo: true },
    });
    const coachView = await ai.aiSettings({ authData: B.coach });
    expect(coachView.canChooseProvider).toBe(false);
  });
});

describe("Bedrock is locked to its tier allow-lists (GLM-5 on main; eu-north-1 by default)", () => {
  it("any other model id (main or fast) or Region is refused on the server; nothing is called", async () => {
    llm.scriptBedrock([{ text: "should not run" }]);
    const before = await rows(B.tenantId);
    // At the door: config refuses these values now, so nothing new can be stored.
    for (const [key, value] of [
      ["ai.model.main", "eu.anthropic.claude-sonnet-5-5"],
      ["ai.bedrock.region", "eu-west-1"],
      ["ai.model.fast", "zai.glm-4.7"],
    ] as const) {
      const e = await globalFlag(key, value).then(
        () => null,
        (x: { details?: unknown }) => x,
      );
      expect(errorCodeOf(e?.details), key).toBe("config_flag_value_invalid");
    }
    await legacyGlobalFlag("ai.model.main", "eu.anthropic.claude-sonnet-5-5");
    try {
      await expect(gen(B.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: expect.stringContaining("not allowed for the main tier"),
      });
      const s = await ai.aiSettings({ authData: B.owner });
      expect(s.providers.find((p) => p.id === "bedrock")?.modelStatus).toBe("not_callable");
    } finally {
      await globalFlag("ai.model.main", null);
    }
    await legacyGlobalFlag("ai.bedrock.region", "eu-west-1");
    try {
      await expect(gen(B.coach)).rejects.toMatchObject({
        code: "failed_precondition",
        message: expect.stringContaining("Bedrock Region eu-west-1 is not allowed"),
      });
    } finally {
      await globalFlag("ai.bedrock.region", null);
    }
    await globalFlag("ai.routing.smallModel", true);
    await legacyGlobalFlag("ai.model.fast", "zai.glm-4.7");
    try {
      await expect(
        gen(B.coach, "title", { tier: "small", capability: "assistant.title" }),
      ).rejects.toMatchObject({
        code: "failed_precondition",
        message: expect.stringContaining("not allowed for the fast tier"),
      });
      expect(llm.bedrockCalls()).toHaveLength(0); // nothing refused ever reached Bedrock
      // Empty fast model = the fast tier's default, GLM-4.7 Flash.
      await globalFlag("ai.model.fast", "");
      llm.scriptBedrock([{ text: "A title" }]);
      expect(
        (await gen(B.coach, "title", { tier: "small", capability: "assistant.title" })).model,
      ).toBe("zai.glm-4.7-flash");
    } finally {
      await globalFlag("ai.model.fast", null);
      await globalFlag("ai.routing.smallModel", null);
    }
    // Only the last (allowed) call reached Bedrock and was metered.
    expect(llm.bedrockCalls()).toHaveLength(1);
    expect(await rows(B.tenantId)).toBe(before + 1);
  });
});

describe("the kill switch holds on both providers", () => {
  it("ai.engine off: no call to Bedrock or the Claude API, nothing metered", async () => {
    await globalFlag("ai.provider.default", "anthropic");
    llm.scriptBedrock([{ text: "should not run" }]);
    const llmBefore = llm.sent().length;
    const before = [await rows(B.tenantId), await rows(D.tenantId)];
    await globalFlag("ai.engine", false);
    try {
      for (const a of [B.coach, D.coach])
        await expect(gen(a)).rejects.toMatchObject({
          code: "failed_precondition",
          message: AI_PLATFORM_OFF,
        });
      const s = await step(B.coach, {
        prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
      });
      expect(s.error).toBe(AI_PLATFORM_OFF);
    } finally {
      await globalFlag("ai.engine", null);
    }
    expect(llm.bedrockCalls()).toHaveLength(0);
    expect(llm.sent().length).toBe(llmBefore);
    expect([await rows(B.tenantId), await rows(D.tenantId)]).toEqual(before);
  });
});
