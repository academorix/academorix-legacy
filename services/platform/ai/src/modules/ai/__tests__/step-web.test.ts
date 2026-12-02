import { newPublicId, withTenant } from "@academorix/db";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { bufferedStepSocket, remoteModel } from "#lib/ai/remote-model";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { flagStoreUnreachableForTest } from "../../../../../config/src/modules/flags/services/store.service";
import { AI_PLATFORM_OFF } from "../actions/api.action";
import { AiUsageRow } from "../../../database/entities/entities";
import { fakeAi } from "../../../__tests__/fake-ai";
import { getOrm } from "../../../database/orm";
import {
  TURN_BUDGET_SPENT,
  WEB_FETCH_TOOL_ID,
  WEB_OFF,
  WEB_SEARCH_TOOL_ID,
} from "../functions/step-call.function";
import { athleteDataGateForFile } from "../../../__tests__/test-fixtures";

// ACA-2554 (CTO 2 Dec 2026, g2): the athlete-data gate set explicitly, never the environment's
// default: on, so the academy's own Claude API choice carries athlete data as these cases expect.
athleteDataGateForFile(true);

/*
 * ai.step's web mode (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 11), through the real
 * endpoint with the scripted fake model: off unless the academy's `ai.webSearch` is on AND the
 * operator listed domains; a web step carries instructions and one question only (no function
 * tool, no history, no tool result); the provider's web tools are limited to the operator's
 * domains; sources come back; server tool uses are metered. Records mode is unchanged. Also the
 * question's budget: steps in order, read from the question's own `ai_usage` rows.
 * `encore test` can't open the authenticated `ai.step` stream, so each step goes to its buffered
 * twin `ai.stepOnce`: the same `runStep` (step.ts), its frames returned together.
 */

const llm = fakeAi();
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
let tenantId = "";
let coach: AuthData;

const globalFlag = (key: string, value: boolean | string | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "global", key, value, reason: "test" },
    { authData: operator },
  );
const tenantFlag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const turn = () => crypto.randomUUID();

/** One web (or records) step through ai.step; returns the text, sources and the error, if any. */
async function step(o: {
  mode?: "web";
  prompt: unknown[];
  tools?: unknown[];
  /** The question's id and the steps it already used (default: a new question, step 1). */
  turnId?: string;
  stepsUsed?: number;
}): Promise<{ text: string; sources: string[]; error: string | null }> {
  const model = remoteModel({
    open: async () => bufferedStepSocket((req) => ai.stepOnce(req, { authData: coach })),
    capability: o.mode === "web" ? "assistant.web" : "assistant.chat",
    turnId: o.turnId ?? turn(),
    ...(o.stepsUsed ? { stepsUsed: o.stepsUsed } : {}),
    ...(o.mode ? { mode: o.mode } : {}),
  });
  const res = await model.doStream({
    prompt: o.prompt as never,
    ...(o.tools ? { tools: o.tools as never } : {}),
  });
  const reader = res.stream.getReader();
  const out = { text: "", sources: [] as string[], error: null as string | null };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === "text-delta") out.text += value.delta;
    if (value.type === "source" && value.sourceType === "url") out.sources.push(value.url);
    if (value.type === "error") out.error = (value.error as Error).message;
  }
  return out;
}

const question = (q = "What does the offside rule say?") => [
  { role: "system", content: "Answer from the public web only." },
  { role: "user", content: [{ type: "text", text: q }] },
];

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "web group",
    slug: testSlug("aiweb"),
    name: "web academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  tenantId = t.tenantId;
  const owner = authAs({
    tenantID: tenantId,
    userID: newPublicId("user"),
    grants: [grant("owner", t.rootPath)],
  });
  coach = authAs({
    tenantID: tenantId,
    userID: newPublicId("user"),
    grants: [grant("coach", t.rootPath)],
  });
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: owner },
  );
});

afterEach(() => llm.restore());
afterAll(async () => {
  await tenantFlag("ai.webSearch", null);
  await globalFlag("ai.webSearch.allowedDomains", null);
});

describe("ai.step web mode (item 11)", () => {
  it("flag off: a web step is refused before any model call and costs nothing", async () => {
    llm.scriptSteps([{ text: "should not run" }]);
    const before = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.count(AiUsageRow, {}),
    );
    const r = await step({ mode: "web", prompt: question() });
    expect(r.error).toBe(WEB_OFF);
    expect(llm.stepCalls()).toHaveLength(0);
    const after = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.count(AiUsageRow, {}),
    );
    expect(after).toBe(before);
  });

  it("flag on but no domains: still off (never 'any domain')", async () => {
    await tenantFlag("ai.webSearch", true);
    await globalFlag("ai.webSearch.allowedDomains", "");
    llm.scriptSteps([{ text: "should not run" }]);
    expect((await step({ mode: "web", prompt: question() })).error).toBe(WEB_OFF);
    expect(llm.stepCalls()).toHaveLength(0);
  });

  it("on: the provider gets its web tools for the operator's domains only, and nothing else", async () => {
    await tenantFlag("ai.webSearch", true);
    await globalFlag("ai.webSearch.allowedDomains", "theifab.com");
    llm.scriptSteps([
      {
        text: "A player is offside when nearer the goal line than the ball and the second-last opponent.",
        searches: 2,
        sources: [{ url: "https://www.theifab.com/laws/latest/offside", title: "Law 11" }],
      },
    ]);
    const r = await step({ mode: "web", prompt: question() });
    expect(r.error).toBeNull();
    expect(r.sources).toEqual(["https://www.theifab.com/laws/latest/offside"]);
    const sent = llm.stepCalls()[0]!;
    const tools = (sent.tools ?? []) as {
      type: string;
      id?: string;
      args?: { allowedDomains?: string[] };
    }[];
    expect(tools.every((t) => t.type === "provider")).toBe(true);
    expect(tools.map((t) => t.id).sort()).toEqual([WEB_FETCH_TOOL_ID, WEB_SEARCH_TOOL_ID].sort());
    for (const t of tools) expect(t.args?.allowedDomains).toEqual(["theifab.com"]);
    // Instructions and the question: nothing else reached the provider.
    expect(sent.prompt.map((m) => m.role)).toEqual(["system", "user"]);
    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(AiUsageRow, { capability: "assistant.web" }, { orderBy: { createdAt: "desc" } }),
    );
    expect(row?.serverToolUses).toBe(2);
  });

  it("on: a web step with a record tool, history or a tool result is refused (no model call)", async () => {
    await tenantFlag("ai.webSearch", true);
    await globalFlag("ai.webSearch.allowedDomains", "theifab.com");
    llm.scriptSteps([{ text: "should not run" }]);
    const withTool = await step({
      mode: "web",
      prompt: question(),
      tools: [
        {
          type: "function",
          name: "children",
          description: "The caller's children",
          inputSchema: { type: "object", properties: {} },
        },
      ],
    });
    expect(withTool.error).toMatch(/no function tools/);
    const withHistory = await step({
      mode: "web",
      prompt: [
        { role: "user", content: [{ type: "text", text: "Who is in my team?" }] },
        { role: "assistant", content: [{ type: "text", text: "Sami and Lena." }] },
        { role: "user", content: [{ type: "text", text: "Rules?" }] },
      ],
    });
    expect(withHistory.error).toMatch(/one question/);
    expect(llm.stepCalls()).toHaveLength(0);
  });

  it("records mode is unchanged with web search on: no web tools, no sources", async () => {
    await tenantFlag("ai.webSearch", true);
    await globalFlag("ai.webSearch.allowedDomains", "theifab.com");
    llm.scriptSteps([{ text: "ok", sources: [{ url: "https://www.theifab.com/" }] }]);
    const r = await step({ prompt: question() });
    expect(r.sources).toEqual([]);
    expect(llm.stepCalls()[0]!.tools ?? []).toEqual([]);
  });
});

describe("ai.step question budget (C17)", () => {
  it("steps come in order, read from the question's metered steps (no cache to lose)", async () => {
    const id = turn();
    llm.scriptSteps([{ text: "one" }, { text: "two" }]);
    // A step 2 before any step 1 is refused before the model.
    expect((await step({ prompt: question(), turnId: id, stepsUsed: 1 })).error).toBe(
      "steps must come in order",
    );
    expect(llm.stepCalls()).toHaveLength(0);
    expect((await step({ prompt: question(), turnId: id })).text).toBe("one");
    expect((await step({ prompt: question(), turnId: id, stepsUsed: 1 })).text).toBe("two");
    // Replaying a step that already ran is refused too.
    expect((await step({ prompt: question(), turnId: id, stepsUsed: 1 })).error).toBe(
      "steps must come in order",
    );
    expect(llm.stepCalls()).toHaveLength(2);
  });

  /** Metered rows of one question, as if earlier steps ran (step 0 = the classifier side task). */
  async function meteredSteps(
    turnId: string,
    rows: { step: number; provider: string; inputTokens: number; outputTokens: number }[],
  ) {
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      for (const r of rows)
        em.create(AiUsageRow, {
          id: newPublicId("aiCall"),
          tenantId,
          userId: coach.userID,
          capability: r.step === 0 ? "assistant.classify" : "assistant.chat",
          provider: r.provider,
          model: "test-steps",
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          redactions: 0,
          contextRecords: 0,
          outcome: "ok",
          createdAt: new Date(),
          turnId,
          step: r.step,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          serverToolUses: 0,
        });
      await em.flush();
    });
  }

  // ACA-2435: the real `ai_usage` query, step-0 rows next to the loop's, through ai.step.
  const staging = (provider: string) => [
    { step: 0, provider, inputTokens: 120, outputTokens: 2 },
    { step: 1, provider, inputTokens: 29_700, outputTokens: 200 },
    { step: 2, provider, inputTokens: 29_750, outputTokens: 200 },
    { step: 3, provider, inputTokens: 29_800, outputTokens: 200 },
  ];

  it("a provider with no prompt cache: the re-sent prompt counts at a tenth, step 4 runs", async () => {
    const id = turn();
    await meteredSteps(id, staging("bedrock"));
    llm.scriptSteps([{ text: "four" }]);
    expect((await step({ prompt: question(), turnId: id, stepsUsed: 3 })).text).toBe("four");
  });

  it("a provider with a cache that read none: every token counts, step 4 is refused", async () => {
    const id = turn();
    await meteredSteps(id, staging("anthropic"));
    llm.scriptSteps([{ text: "should not run" }]);
    expect((await step({ prompt: question(), turnId: id, stepsUsed: 3 })).error).toBe(
      TURN_BUDGET_SPENT,
    );
    expect(llm.stepCalls()).toHaveLength(0);
  });

  it("the hard ceiling stops a constant prompt with no cache at 3x the cap", async () => {
    const id = turn();
    await meteredSteps(
      id,
      [1, 2, 3, 4, 5].map((s) => ({
        step: s,
        provider: "bedrock",
        inputTokens: 40_000,
        outputTokens: 200,
      })),
    );
    llm.scriptSteps([{ text: "should not run" }]);
    expect((await step({ prompt: question(), turnId: id, stepsUsed: 5 })).error).toBe(
      TURN_BUDGET_SPENT,
    );
    expect(llm.stepCalls()).toHaveLength(0);
  });
});

describe("ai.step and the platform kill switch (ai.engine)", () => {
  // Every agent model call (chat, help answers, Coach Studio in chat, web questions, titles) is
  // an ai.step: with the switch off, or the flag store unreadable, no step reaches the model.
  it("off: refused before the model, nothing metered", async () => {
    llm.scriptSteps([{ text: "should not run" }]);
    const usage = () =>
      getOrm().then((orm) =>
        withTenant(orm, { tenantID: tenantId }, (em) => em.count(AiUsageRow, {})),
      );
    const before = await usage();
    await globalFlag("ai.engine", false);
    try {
      expect((await step({ prompt: question() })).error).toBe(AI_PLATFORM_OFF);
    } finally {
      await globalFlag("ai.engine", null);
    }
    flagStoreUnreachableForTest(true);
    try {
      expect((await step({ prompt: question() })).error).toBe(AI_PLATFORM_OFF);
    } finally {
      flagStoreUnreachableForTest(false);
    }
    expect(llm.stepCalls()).toHaveLength(0);
    expect(await usage()).toBe(before);
  });
});
