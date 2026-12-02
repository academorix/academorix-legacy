import { describe, expect, it } from "vitest";

import {
  admitStep,
  assembleStep,
  budgetTokens,
  CACHED_CONTEXT_HEADER,
  CACHED_CONTEXT_MAX,
  checkTurnFrame,
  checkWebCall,
  WEB_STEP_CAPABILITY,
  isServerToolUse,
  MAX_CACHE_BREAKPOINTS,
  parseCachedContext,
  outPart,
  parseStepCall,
  STEP_MAX_OUTPUT,
  StepCallError,
  stepModeOf,
  stepProviderOptions,
  stepUsage,
  supportsFallbacks,
  NO_PROMPT_CACHE_PROVIDERS,
  turnBudgetOf,
  turnTokenCapFrom,
  TURN_BUDGET_SPENT,
  TURN_REAL_TOKEN_FACTOR,
  WEB_FETCH_TOOL_ID,
  WEB_OFF,
  WEB_SEARCH_TOOL_ID,
  webTools,
  type StepStreamPart,
} from "../functions/step-call.function";

/*
 * ai.step's allow-list (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.1): what a product tool
 * loop may send the provider through the engine, how every text is redacted (tool results
 * included), the question's budget, and which stream parts go back.
 */

const call = (o: Record<string, unknown>) =>
  JSON.stringify({
    prompt: [
      { role: "system", content: "You are Academorix AI." },
      { role: "user", content: [{ type: "text", text: "Who is in my team?" }] },
    ],
    ...o,
  });

const tool = (name: string) => ({
  type: "function",
  name,
  description: "Reads something",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
});

describe("parseStepCall", () => {
  it("keeps system, user, assistant tool calls and tool results; drops product provider options", () => {
    const p = parseStepCall(
      JSON.stringify({
        prompt: [
          { role: "system", content: "rules", providerOptions: { anthropic: { x: 1 } } },
          {
            role: "user",
            content: [{ type: "text", text: "hi", providerOptions: { anthropic: { y: 2 } } }],
          },
          {
            role: "assistant",
            content: [
              { type: "reasoning", text: "thinking" },
              { type: "tool-call", toolCallId: "c1", toolName: "my_teams", input: {} },
            ],
          },
          {
            role: "tool",
            content: [
              {
                type: "tool-result",
                toolCallId: "c1",
                toolName: "my_teams",
                output: { type: "json", value: { teams: [{ name: "U10 Falcons", athletes: 14 }] } },
              },
            ],
          },
        ],
        tools: [tool("my_teams")],
        providerOptions: { anthropic: { inferenceGeo: "global" } },
        temperature: 2,
        headers: { "x-api-key": "nope" },
      }),
    );
    expect(p.prompt).toEqual([
      { role: "system", content: "rules" },
      { role: "user", content: [{ type: "text", text: "hi" }] },
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "c1", toolName: "my_teams", input: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "c1",
            toolName: "my_teams",
            output: { type: "json", value: { teams: [{ name: "U10 Falcons", athletes: 14 }] } },
          },
        ],
      },
    ]);
    expect(p.tools.map((t) => t.name)).toEqual(["my_teams"]);
    expect(p).not.toHaveProperty("providerOptions");
    expect(p).not.toHaveProperty("temperature");
    expect(p).not.toHaveProperty("headers");
    expect(p.toolChoice).toEqual({ type: "auto" });
  });

  it("redacts every text the provider reads: user text, tool inputs and tool results", () => {
    const p = parseStepCall(
      JSON.stringify({
        prompt: [
          { role: "user", content: [{ type: "text", text: "mail sara@example.com" }] },
          {
            role: "assistant",
            content: [
              {
                type: "tool-call",
                toolCallId: "c1",
                toolName: "lookup",
                input: { phone: "+971 50 123 4567", amountMinor: 123456789012 },
              },
            ],
          },
          {
            role: "tool",
            content: [
              {
                type: "tool-result",
                toolCallId: "c1",
                toolName: "lookup",
                output: { type: "json", value: { iban: "AE07 0331 2345 6789 0123 456", n: 5 } },
              },
              {
                type: "tool-result",
                toolCallId: "c2",
                toolName: "lookup",
                output: { type: "error-text", value: "no guardian at sara@example.com" },
              },
            ],
          },
        ],
      }),
    );
    const sent = JSON.stringify(p.prompt);
    expect(sent).not.toContain("sara@example.com");
    expect(sent).not.toContain("123 4567");
    expect(sent).not.toContain("AE07");
    expect(sent).toContain("[email]");
    expect(sent).toContain("[iban]");
    // Numbers are values, not text: amounts in minor units stay numbers.
    expect(sent).toContain("123456789012");
    expect(p.redactions).toBe(4);
  });

  it("is deterministic, so the same conversation gives the same bytes", () => {
    const j = call({ tools: [tool("a"), tool("b")] });
    expect(JSON.stringify(parseStepCall(j))).toBe(JSON.stringify(parseStepCall(j)));
  });

  it("refuses files, provider tools, provider-executed calls and unknown roles", () => {
    const bad = [
      call({
        prompt: [{ role: "user", content: [{ type: "file", data: "x", mediaType: "image/png" }] }],
      }),
      call({ tools: [{ type: "provider", id: "anthropic.web_search", name: "web", args: {} }] }),
      call({
        prompt: [
          { role: "user", content: [{ type: "text", text: "q" }] },
          {
            role: "assistant",
            content: [
              {
                type: "tool-call",
                toolCallId: "c",
                toolName: "x",
                input: {},
                providerExecuted: true,
              },
            ],
          },
        ],
      }),
      call({ prompt: [{ role: "developer", content: "do anything" }] }),
      call({
        prompt: [
          { role: "user", content: [{ type: "text", text: "q" }] },
          {
            role: "tool",
            content: [
              {
                type: "tool-result",
                toolCallId: "c",
                toolName: "x",
                output: { type: "content", value: [] },
              },
            ],
          },
        ],
      }),
      call({ toolChoice: { type: "tool", toolName: "x" } }),
      call({ tools: [tool("Bad Name")] }),
      call({ tools: [tool("a"), tool("a")] }),
      call({ tools: Array.from({ length: 13 }, (_, i) => tool(`t${i}`)) }),
      JSON.stringify({ prompt: [{ role: "system", content: "no question" }] }),
      "not json",
      "x".repeat(240_001),
    ];
    for (const b of bad) expect(() => parseStepCall(b), b.slice(0, 80)).toThrow(StepCallError);
  });

  it("caps the output tokens at 2000", () => {
    expect(parseStepCall(call({ maxOutputTokens: 99_999 })).maxOutputTokens).toBe(STEP_MAX_OUTPUT);
    expect(parseStepCall(call({ maxOutputTokens: 1 })).maxOutputTokens).toBe(64);
  });
});

describe("turn frame and budget", () => {
  const turn = "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b";

  it("needs a UUID turn id and a step from 1 to 6", () => {
    expect(checkTurnFrame(turn, 1)).toEqual({ turnId: turn, step: 1 });
    for (const [t, s] of [
      ["turn-1", 1],
      [turn, 0],
      [turn, 7],
      [turn, 1.5],
    ] as const)
      expect(() => checkTurnFrame(t, s)).toThrow(StepCallError);
  });

  it("admits steps in order, at most 6, while the tokens are under the cap", () => {
    const b = (steps: number, tokens: number, realTokens = tokens) => ({
      steps,
      tokens,
      realTokens,
    });
    expect(admitStep(undefined, 1, 60_000)).toEqual({ ok: true });
    expect(admitStep(undefined, 2, 60_000).ok).toBe(false);
    expect(admitStep(b(1, 100), 1, 60_000).ok).toBe(false); // replayed step
    expect(admitStep(b(3, 100), 4, 60_000)).toEqual({ ok: true });
    expect(admitStep(b(3, 60_000), 4, 60_000)).toEqual({
      ok: false,
      message: TURN_BUDGET_SPENT,
    });
    expect(admitStep(b(6, 0), 7, 60_000)).toEqual({
      ok: false,
      message: TURN_BUDGET_SPENT,
    });
  });

  it("refuses at the hard ceiling: real tokens under 3x the cap, whatever the discount", () => {
    expect(TURN_REAL_TOKEN_FACTOR).toBe(3);
    const ok = { steps: 3, tokens: 10_000, realTokens: 179_999 };
    expect(admitStep(ok, 4, 60_000)).toEqual({ ok: true });
    expect(admitStep({ ...ok, realTokens: 180_000 }, 4, 60_000)).toEqual({
      ok: false,
      message: TURN_BUDGET_SPENT,
    });
  });

  it("knows which providers have no prompt cache from the capability matrix", () => {
    expect(NO_PROMPT_CACHE_PROVIDERS).toEqual(["bedrock"]);
  });

  it("adds up a question's steps; a provider with a cache keeps today's count", () => {
    expect(turnBudgetOf([])).toBeUndefined();
    const cached = [
      { step: 1, inputTokens: 30_000, outputTokens: 300, cacheReadTokens: 0 },
      { step: 2, inputTokens: 31_000, outputTokens: 300, cacheReadTokens: 30_000 },
      { step: 3, inputTokens: 32_000, outputTokens: 300, cacheReadTokens: 31_000 },
    ].map((r) => ({ ...r, provider: "anthropic" }));
    expect(turnBudgetOf(cached)).toEqual({
      steps: 3,
      tokens: 30_300 + (1_000 + 3_000 + 300) + (1_000 + 3_100 + 300),
      realTokens: 93_900,
    });
    // The same as the sum of budgetTokens when every later step reports cache reads.
    const zero = { cacheWriteTokens: 0, serverToolUses: 0 };
    expect(turnBudgetOf(cached)!.tokens).toBe(
      cached.reduce((n, r) => n + budgetTokens({ ...r, ...zero }), 0),
    );
  });

  // Staging, 26 Nov: Bedrock GLM-5 re-sent the help block on every step, 0 cache reads.
  const staging = (provider: string) =>
    [
      { step: 1, inputTokens: 29_700, outputTokens: 200, cacheReadTokens: 0 },
      { step: 2, inputTokens: 29_750, outputTokens: 200, cacheReadTokens: 0 },
      { step: 3, inputTokens: 29_800, outputTokens: 200, cacheReadTokens: 0 },
    ].map((r) => ({ ...r, provider }));

  it("counts the re-sent prompt as a cache read on a provider with no cache (ACA-2435)", () => {
    const bedrock = staging("bedrock");
    const b = turnBudgetOf(bedrock)!;
    expect(b).toEqual({
      steps: 3,
      tokens: 29_900 + (50 + 2_970 + 200) + (50 + 2_975 + 200),
      realTokens: 89_850,
    });
    // Before: 89 850 tokens refused step 4; now it runs, as it would on a provider with a cache.
    expect(admitStep(b, 4, 60_000)).toEqual({ ok: true });
    // Equal to a caching provider that read the previous step's input from its cache.
    const cachedTwin = bedrock.map((r, i) => ({
      ...r,
      provider: "anthropic",
      cacheReadTokens: i === 0 ? 0 : bedrock[i - 1]!.inputTokens,
    }));
    expect(turnBudgetOf(cachedTwin)!.tokens).toBe(b.tokens);
  });

  it("gives a provider that has a cache no discount when it reports no cache reads", () => {
    // Claude with caching off, a prompt under the cache minimum, or a cache that expired during
    // an approval pause: every token counts, and step 4 is refused as before.
    for (const provider of ["anthropic", "test"]) {
      const b = turnBudgetOf(staging(provider))!;
      expect(b).toEqual({ steps: 3, tokens: 89_850, realTokens: 89_850 });
      expect(admitStep(b, 4, 60_000)).toEqual({ ok: false, message: TURN_BUDGET_SPENT });
    }
    // A provider switch mid-question re-sent everything to the new one: no discount either.
    const switched = staging("bedrock").map((r, i) =>
      i === 1 ? { ...r, provider: "anthropic" } : r,
    );
    expect(turnBudgetOf(switched)!.tokens).toBe(29_900 + 29_950 + 30_000);
  });

  it("stops a constant Bedrock prompt at the hard ceiling", () => {
    // 40 000 tokens re-sent each step: the budget stays under 60 000, the real tokens don't.
    const rows = [1, 2, 3, 4, 5].map((step) => ({
      step,
      provider: "bedrock",
      inputTokens: 40_000,
      outputTokens: 200,
      cacheReadTokens: 0,
    }));
    const four = turnBudgetOf(rows.slice(0, 4))!;
    expect(four.tokens).toBe(40_200 + 3 * 4_200);
    expect(admitStep(four, 5, 60_000)).toEqual({ ok: true });
    const five = turnBudgetOf(rows)!;
    expect(five.tokens).toBe(40_200 + 4 * 4_200);
    expect(five.tokens).toBeLessThan(60_000);
    expect(five.realTokens).toBe(201_000);
    expect(admitStep(five, 6, 60_000)).toEqual({ ok: false, message: TURN_BUDGET_SPENT });
  });

  it("never treats a side task or a smaller prompt as re-sent", () => {
    const row = (step: number, inputTokens: number, outputTokens = 0) => ({
      step,
      provider: "bedrock",
      inputTokens,
      outputTokens,
      cacheReadTokens: 0,
    });
    // Step 0 (the help classifier) is not the prefix of step 1.
    expect(turnBudgetOf([row(0, 100, 2), row(1, 4_000, 100)])!.tokens).toBe(102 + 4_100);
    // Only step 0 so far: step 1 comes next.
    const side = turnBudgetOf([row(0, 100, 2)]);
    expect(side).toEqual({ steps: 0, tokens: 102, realTokens: 102 });
    expect(admitStep(side, 1, 60_000)).toEqual({ ok: true });
    // The title call (a short prompt of its own) after a long step pays its full input.
    expect(turnBudgetOf([row(1, 4_000, 100), row(2, 300, 10)])).toEqual({
      steps: 2,
      tokens: 4_100 + 310,
      realTokens: 4_410,
    });
    // A gap (or a repeated step number) is never a prefix; rows may arrive in any order.
    expect(turnBudgetOf([row(3, 5_000), row(1, 4_000)])!.tokens).toBe(9_000);
    expect(turnBudgetOf([row(1, 4_000), row(1, 4_000)])!.tokens).toBe(8_000);
    // A step that failed before the provider counted anything leaves no prefix to discount.
    expect(turnBudgetOf([row(1, 0), row(2, 4_000)])!.tokens).toBe(4_000);
  });

  it("still refuses a question that keeps growing past the cap", () => {
    // Each step adds 12 000 new tokens (large tool results): new input is never discounted.
    const rows = [1, 2, 3, 4, 5].map((step) => ({
      step,
      provider: "bedrock",
      inputTokens: 12_000 * step,
      outputTokens: 0,
      cacheReadTokens: 0,
    }));
    const b = turnBudgetOf(rows)!;
    // 12 000 + 4 × (12 000 new + a tenth of the re-sent part).
    expect(b.tokens).toBe(12_000 + 4 * 12_000 + (1_200 + 2_400 + 3_600 + 4_800));
    expect(admitStep(b, 6, 60_000)).toEqual({ ok: false, message: TURN_BUDGET_SPENT });
  });

  it("reads the cap from the flag text, 60 000 when unset or out of range", () => {
    expect(turnTokenCapFrom("40000")).toBe(40_000);
    for (const v of ["", "abc", "10", "99999999"]) expect(turnTokenCapFrom(v)).toBe(60_000);
  });
});

describe("provider options (C8) and what goes back", () => {
  it("pins the inference location; fallbacks only for models that have one", () => {
    expect(stepProviderOptions("anthropic", "us", "claude-sonnet-5-5")).toEqual({
      anthropic: { inferenceGeo: "us", fallbacks: "default" },
    });
    expect(stepProviderOptions("anthropic", "us", "claude-haiku-5-5")).toEqual({
      anthropic: { inferenceGeo: "us" },
    });
    expect(supportsFallbacks("claude-haiku-5-5")).toBe(false);
    expect(stepProviderOptions("bedrock", "us", "zai.glm-5")).toBeUndefined();
  });

  it("forwards text and tool calls; drops reasoning, raw chunks, sources and provider metadata", () => {
    const parts: StepStreamPart[] = [
      { type: "stream-start", warnings: [{ type: "other", message: "x" }] },
      { type: "reasoning-delta", id: "r", delta: "secret thoughts" },
      { type: "raw", rawValue: { anything: true } },
      { type: "text-delta", id: "t", delta: "Hello", providerMetadata: { anthropic: { a: 1 } } },
      {
        type: "tool-call",
        toolCallId: "c1",
        toolName: "my_teams",
        input: "{}",
        providerMetadata: { anthropic: { b: 2 } },
      },
      { type: "tool-call", toolCallId: "c2", toolName: "web", input: "{}", providerExecuted: true },
      { type: "source", sourceType: "url", id: "s", url: "https://example.com" },
    ];
    expect(parts.map((p) => outPart(p))).toEqual([
      { type: "stream-start", warnings: [] },
      null,
      null,
      { type: "text-delta", id: "t", delta: "Hello" },
      { type: "tool-call", toolCallId: "c1", toolName: "my_teams", input: "{}" },
      null,
      null,
    ]);
  });

  it("reads usage with cache tokens", () => {
    expect(
      stepUsage({
        inputTokens: { total: 120, noCache: 20, cacheRead: 100, cacheWrite: 0 },
        outputTokens: { total: 30, text: 30, reasoning: 0 },
      }),
    ).toEqual({
      inputTokens: 120,
      outputTokens: 30,
      cacheReadTokens: 100,
      cacheWriteTokens: 0,
      serverToolUses: 0,
    });
  });
});

describe("cached context and prompt caching (items 7 and 8)", () => {
  const parsed = () =>
    parseStepCall(
      call({
        prompt: [
          { role: "system", content: "You are Academorix AI." },
          { role: "user", content: [{ type: "text", text: "How do I invite a family?" }] },
          { role: "assistant", content: [{ type: "text", text: "Let me check." }] },
          { role: "user", content: [{ type: "text", text: "Thanks" }] },
        ],
        tools: [tool("a_tool"), tool("b_tool")],
      }),
    );
  const marks = (x: { providerOptions?: unknown }) => x.providerOptions !== undefined;

  it("with caching off and no reference text, sends exactly what was parsed", () => {
    const p = parsed();
    const out = assembleStep(p, null, false);
    expect(out.prompt).toEqual(p.prompt);
    expect(out.tools).toEqual(p.tools);
    expect(out.breakpoints).toBe(0);
    expect(JSON.stringify(out)).not.toContain("cacheControl");
  });

  it("puts the reference block right after the instructions, labelled as reference", () => {
    const out = assembleStep(parsed(), "Help: Families → Invite.", false);
    expect(out.prompt.map((m) => m.role)).toEqual([
      "system",
      "system",
      "user",
      "assistant",
      "user",
    ]);
    expect(out.prompt[1]).toEqual({
      role: "system",
      content: `${CACHED_CONTEXT_HEADER}\n\nHelp: Families → Invite.`,
    });
    expect(out.breakpoints).toBe(0);
  });

  it("marks the last tool, the system blocks and the last message — at most four", () => {
    const out = assembleStep(parsed(), "Help text", true);
    expect(out.tools.map(marks)).toEqual([false, true]);
    expect(out.prompt.map(marks)).toEqual([true, true, false, false, true]);
    expect(out.breakpoints).toBe(4);
    expect(out.breakpoints).toBeLessThanOrEqual(MAX_CACHE_BREAKPOINTS);
    expect(out.tools[1]!.providerOptions).toEqual({
      anthropic: { cacheControl: { type: "ephemeral" } },
    });
  });

  it("never exceeds four markers, whatever the number of system blocks", () => {
    const p = parsed();
    const many = {
      ...p,
      prompt: [
        { role: "system" as const, content: "one" },
        { role: "system" as const, content: "two" },
        { role: "system" as const, content: "three" },
        ...p.prompt,
      ],
    };
    const out = assembleStep(many, "Help", true);
    expect(out.breakpoints).toBe(MAX_CACHE_BREAKPOINTS);
    expect([...out.tools, ...out.prompt].filter(marks)).toHaveLength(MAX_CACHE_BREAKPOINTS);
    expect(marks(out.prompt.at(-1)!)).toBe(true);
  });

  it("refuses reference text that is too long or not text, and redacts it", () => {
    expect(parseCachedContext(undefined)).toEqual({ text: null, redactions: 0 });
    expect(parseCachedContext("")).toEqual({ text: null, redactions: 0 });
    expect(() => parseCachedContext("x".repeat(CACHED_CONTEXT_MAX + 1))).toThrow(StepCallError);
    expect(() => parseCachedContext({ text: "x" })).toThrow(StepCallError);
    const r = parseCachedContext("Write to help@example.com");
    expect(r.text).not.toContain("help@example.com");
    expect(r.redactions).toBe(1);
  });

  it("counts cache reads at a tenth of the question's budget", () => {
    const u = { inputTokens: 10_000, outputTokens: 200, cacheWriteTokens: 0, serverToolUses: 0 };
    expect(budgetTokens({ ...u, cacheReadTokens: 0 })).toBe(10_200);
    expect(budgetTokens({ ...u, cacheReadTokens: 9_000 })).toBe(1_000 + 900 + 200);
    // A malformed count never makes a step cheaper than its uncached input.
    expect(budgetTokens({ ...u, cacheReadTokens: 50_000 })).toBe(1_000 + 200);
  });
});

describe("fallbacks for the small tier (C8)", () => {
  it("leaves fallbacks out for a Haiku-class model and keeps inference_geo", () => {
    expect(stepProviderOptions("anthropic", "us", "claude-haiku-5-5")).toEqual({
      anthropic: { inferenceGeo: "us" },
    });
    expect(stepProviderOptions("anthropic", "us", "claude-sonnet-5-5")).toEqual({
      anthropic: { inferenceGeo: "us", fallbacks: "default" },
    });
  });
});

describe("web mode (item 11)", () => {
  const question = (q = "What are the offside rules?") =>
    parseStepCall(
      JSON.stringify({
        prompt: [
          { role: "system", content: "Answer from the web." },
          { role: "user", content: [{ type: "text", text: q }] },
        ],
      }),
    );

  const web = { capability: WEB_STEP_CAPABILITY, contextRecords: 0 };

  it("mode is records unless the product says web; anything else is refused", () => {
    expect(stepModeOf(undefined)).toBe("records");
    expect(stepModeOf("records")).toBe("records");
    expect(stepModeOf("web")).toBe("web");
    expect(() => stepModeOf("browse")).toThrow(StepCallError);
  });

  it("the web tools are the provider's search + fetch, limited to the operator's domains", () => {
    const tools = webTools(["fifa.com"]);
    expect(tools.map((t) => t.id).sort()).toEqual([WEB_FETCH_TOOL_ID, WEB_SEARCH_TOOL_ID].sort());
    for (const t of tools) {
      expect(t.type).toBe("provider");
      expect(t.args.allowedDomains).toEqual(["fifa.com"]);
    }
    expect(tools.find((t) => t.id === WEB_SEARCH_TOOL_ID)!.args.maxUses).toBe(3);
    expect(tools.find((t) => t.id === WEB_FETCH_TOOL_ID)!.args.maxUses).toBe(2);
    // No domains: web mode is off, never "any domain".
    expect(() => webTools([])).toThrow(WEB_OFF);
  });

  it("a web step carries instructions and one question only", () => {
    expect(() => checkWebCall(question(), null, web)).not.toThrow();
    // A function tool (a record reader or a write) never shares a step with web pages.
    expect(() =>
      checkWebCall({ ...question(), tools: [tool("my_teams") as never] }, null, web),
    ).toThrow(/no function tools/);
    // Nor the help block, earlier turns or tool results.
    expect(() => checkWebCall(question(), "help text", web)).toThrow(/no reference block/);
    const withHistory = parseStepCall(
      JSON.stringify({
        prompt: [
          { role: "system", content: "x" },
          { role: "user", content: [{ type: "text", text: "Who is in my team?" }] },
          { role: "assistant", content: [{ type: "text", text: "Sami and Lena." }] },
          { role: "user", content: [{ type: "text", text: "Rules?" }] },
        ],
      }),
    );
    expect(() => checkWebCall(withHistory, null, web)).toThrow(/one question/);
    const withResult = parseStepCall(
      JSON.stringify({
        prompt: [
          { role: "user", content: [{ type: "text", text: "Rules?" }] },
          {
            role: "assistant",
            content: [{ type: "tool-call", toolCallId: "c1", toolName: "children", input: {} }],
          },
          {
            role: "tool",
            content: [
              {
                type: "tool-result",
                toolCallId: "c1",
                toolName: "children",
                output: { type: "json", value: [{ name: "Sami" }] },
              },
            ],
          },
        ],
      }),
    );
    expect(() => checkWebCall(withResult, null, web)).toThrow(/one question/);
  });

  it("a web step has exactly one system message, reads no records and runs as assistant.web", () => {
    const twoSystems = parseStepCall(
      JSON.stringify({
        prompt: [
          { role: "system", content: "Answer from the web." },
          { role: "system", content: "Facts about the record on screen: Sami, U10." },
          { role: "user", content: [{ type: "text", text: "Rules?" }] },
        ],
      }),
    );
    expect(() => checkWebCall(twoSystems, null, web)).toThrow(/exactly one system message/);
    const noSystem = parseStepCall(
      JSON.stringify({ prompt: [{ role: "user", content: [{ type: "text", text: "Rules?" }] }] }),
    );
    expect(() => checkWebCall(noSystem, null, web)).toThrow(/exactly one system message/);
    expect(() => checkWebCall(question(), null, { ...web, contextRecords: 2 })).toThrow(
      /no records/,
    );
    expect(() => checkWebCall(question(), null, { capability: "assistant.chat" })).toThrow(
      /assistant.web only/,
    );
    expect(WEB_STEP_CAPABILITY).toBe("assistant.web");
  });

  it("sources pass as checked links; server tool calls and results never reach the product", () => {
    const src = (url: string, title?: string): StepStreamPart => ({
      type: "source",
      sourceType: "url",
      id: "s1",
      url,
      ...(title ? { title } : {}),
      providerMetadata: { anthropic: { encrypted: "x" } },
    });
    // Records mode never forwards a source (the existing allow-list, unchanged).
    expect(outPart(src("https://www.fifa.com/laws"))).toBeNull();
    expect(outPart(src("https://www.fifa.com/laws", " Laws "), "web")).toEqual({
      type: "source",
      sourceType: "url",
      id: "s1",
      url: "https://www.fifa.com/laws",
      title: "Laws",
    });
    expect(outPart(src("javascript:alert(1)"), "web")).toBeNull();
    expect(outPart(src("https://user:pw@fifa.com/"), "web")).toBeNull();
    const serverCall: StepStreamPart = {
      type: "tool-call",
      toolCallId: "srv1",
      toolName: "web_search",
      input: "{}",
      providerExecuted: true,
    };
    expect(isServerToolUse(serverCall)).toBe(true);
    expect(outPart(serverCall, "web")).toBeNull();
    expect(
      outPart(
        {
          type: "tool-result",
          toolCallId: "srv1",
          toolName: "web_search",
          result: [],
        } as StepStreamPart,
        "web",
      ),
    ).toBeNull();
  });
});
