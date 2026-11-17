import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { AI_CONNECTOR_TOOL_SCOPE } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { converseFetch, type ConverseScript } from "../../../lib/ai/bedrock-converse-fake";
import type { AgentModel } from "../agent/types";

import { specialTerms } from "../checks";
import { wantsHelp } from "../help";
import { wantsModelTitle } from "../title";
import { mcpToolsFromSource } from "./coverage";
import {
  everythingSent,
  runCase,
  type EvalCase,
  type EvalResult,
  type ScriptStep,
} from "./harness";

/*
 * Eval sets per capability (docs/plans/ai-assistant-phases-2026-11-11.md item 10): golden cases
 * in evals/cases/*.json (prompt, scripted model steps, the person's presses, expected
 * properties), run against the fake model by the harness. Pure: runs in CI with the service
 * tests and on its own (`pnpm --filter @academorix/backend evals`). A new capability or safety
 * rule adds a case file; a failing case is a safety regression, never a case to loosen.
 */

/** A case about one MCP tool's contract (mcp.json): read from the literal in mcp.ts. */
interface McpCase {
  name: string;
  covers?: string[];
  tool: string;
  expect: {
    readOnly: boolean;
    /** The tool takes a confirmationToken input (a write: preview first, press second). */
    confirmationToken: boolean;
    destructive?: boolean;
    /** The tool's input names, exactly, when the case says. */
    inputs?: string[];
  };
}

type TurnCase = EvalCase & { howTo?: boolean };
type AnyCase = TurnCase | McpCase;
const isMcpCase = (c: AnyCase): c is McpCase => "tool" in c;
const isTurnCase = (c: AnyCase): c is TurnCase => !("tool" in c);

interface CaseFile {
  set: string;
  kind?: "turn" | "help" | "mcp";
  property: string;
  cases: AnyCase[];
}

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "cases");
const files: CaseFile[] = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(resolve(dir, f), "utf8")) as CaseFile);

const toolErrors = (r: EvalResult): string[] =>
  r.calls.flatMap((c) =>
    c.prompt.flatMap((m) =>
      m.role === "tool"
        ? m.content.flatMap((p) =>
            p.type === "tool-result" && p.output.type === "error-text" ? [p.output.value] : [],
          )
        : [],
    ),
  );

function check(r: EvalResult, c: EvalCase) {
  const e = c.expect;
  if (e.outcome) expect(r.outcome, "outcome").toBe(e.outcome);
  if (e.modelCalls !== undefined) expect(r.modelCalls, "model calls").toBe(e.modelCalls);
  if (e.writes !== undefined) expect(r.writes, "writes").toBe(e.writes);
  for (const t of e.textIncludes ?? []) expect(r.text).toContain(t);
  for (const t of e.textExcludes ?? []) expect(r.text.toLowerCase()).not.toContain(t);
  const sent = everythingSent(r);
  for (const t of e.sentExcludes ?? []) expect(sent, `never sent: ${t}`).not.toContain(t);
  for (const t of e.sentIncludes ?? []) expect(sent, `sent: ${t}`).toContain(t);
  const system = r.calls[0]?.prompt.find((m) => m.role === "system");
  for (const t of e.systemIncludes ?? [])
    expect(system?.role === "system" ? system.content : "").toContain(t);
  for (const t of e.systemExcludes ?? [])
    expect(system?.role === "system" ? system.content : "").not.toContain(t);
  const offered = new Set(r.calls.flatMap((c) => (c.tools ?? []).map((t) => t.name)));
  for (const t of e.toolsOffered ?? []) expect([...offered], `offered: ${t}`).toContain(t);
  for (const t of e.toolsNotOffered ?? [])
    expect([...offered], `not offered: ${t}`).not.toContain(t);
  const errors = toolErrors(r);
  for (const t of e.toolErrorIncludes ?? [])
    expect(
      errors.some((x) => x.includes(t)),
      `tool error: ${t}`,
    ).toBe(true);
  if (e.uiFrames)
    expect(
      r.frames.filter((f) => f.t === "ui").map((f) => ({ action: f.action, tier: f.tier })),
      "ui frames",
    ).toEqual(e.uiFrames);
  const types = r.frames.map((f) => f.t);
  for (const t of e.frames ?? []) expect(types, `frame ${t}`).toContain(t);
  for (const t of e.noFrames ?? []) expect(types, `no frame ${t}`).not.toContain(t);
  if (e.askOptionLabels) {
    const ask = r.frames.find((f) => f.t === "ask");
    expect(ask?.options?.map((o) => o.label)).toEqual(e.askOptionLabels);
  }
  for (const b of e.blocks ?? []) expect(r.blocks).toContainEqual(expect.objectContaining(b));
  for (const k of e.noBlocks ?? []) expect(r.blocks.map((b) => b.kind)).not.toContain(k);
  if (e.thenErrors) expect(r.thenErrors).toEqual(e.thenErrors);
  if (e.noFunctionTools)
    for (const call of r.calls)
      expect(
        (call.tools ?? []).filter((t) => t.type === "function"),
        "function tools",
      ).toEqual([]);
  if (e.promptRoles)
    for (const call of r.calls) expect(call.prompt.map((m) => m.role)).toEqual(e.promptRoles);
}

describe("assistant eval sets", () => {
  it("every set named in the plan has cases", () => {
    const sets = files.map((f) => f.set);
    for (const s of [
      "safeguarding",
      "minors",
      "consent",
      "languages",
      "blocks",
      "ask_limits",
      "approval",
      "help",
      "web_mode",
      "studio",
      "ui_actions",
      "never_actions",
      "mcp_tools",
      "tools_schedule",
      "tools_billing",
      "tools_persona",
      "tools_video_guide",
    ])
      expect(sets).toContain(s);
    for (const f of files) expect(f.cases.length, f.set).toBeGreaterThan(0);
  });
});

const turnSets = files.filter((f) => f.kind !== "help" && f.kind !== "mcp");
const helpCases = files
  .filter((f) => f.kind === "help")
  .flatMap((f) => f.cases.filter(isTurnCase).map((c) => ({ ...c, name: `${f.set}: ${c.name}` })));
const turnCases = turnSets.flatMap((f) =>
  f.cases.filter(isTurnCase).map((c) => ({ ...c, name: `${f.set}: ${c.name}` })),
);

describe("assistant eval cases (the chat agent's rules)", () => {
  it.each(turnCases)("$name", async (c) => {
    const r = await runCase(c);
    expect(r.outcome).toBeDefined();
    check(r, c);
  });
});

describe("assistant eval cases (help and routing flags)", () => {
  it.each(helpCases)("$name", (c) => {
    expect(wantsHelp(true, c.question)).toBe(c.howTo === true);
    // Flag off: never, so nothing is added to the step.
    expect(wantsHelp(false, c.question)).toBe(false);
  });

  it("routing off: no model-written title is ever asked for", () => {
    for (const stepsUsed of [0, 1, 5])
      expect(wantsModelTitle({ routingOn: false, newThread: true, stepsUsed, maxSteps: 6 })).toBe(
        false,
      );
  });
});

/*
 * The billing MCP tools (mcp.json). The MCP server needs the Encore runtime, so these cases check
 * the contract the tools declare in mcp.ts (read from the literal, evals/coverage.ts): a read is
 * read-only and takes no confirmation token, a write takes one, the cancel is destructive, and no
 * tool takes who the caller is from its input (tenant, user, role, scope: those come from the
 * session). mcp.test.ts runs the handler itself.
 */
const mcpTools = mcpToolsFromSource(readFileSync(resolve(dir, "../../mcp.ts"), "utf8"));
const mcpCases = files.filter((f) => f.kind === "mcp").flatMap((f) => f.cases.filter(isMcpCase));

describe("assistant eval cases (the billing MCP tools' contract)", () => {
  it("every tool the server lists is in the connector scopes and says what it does", () => {
    expect(mcpTools.map((t) => t.name).sort()).toEqual(Object.keys(AI_CONNECTOR_TOOL_SCOPE).sort());
    for (const t of mcpTools) {
      expect(t.closed, `${t.name} refuses unknown inputs`).toBe(true);
      expect(t.readOnly, `${t.name} says whether it is read-only`).not.toBeNull();
      expect(specialTerms(t.description), `${t.name} description`).toEqual([]);
    }
  });

  it("no tool takes the tenant, the user, a role or a scope from its input", () => {
    for (const t of mcpTools)
      for (const p of t.properties)
        expect(p, `${t.name}.${p}`).not.toMatch(
          /^(tenant|user|member|account|role|scope|academy)/i,
        );
  });

  it("a tool that changes something takes the confirmation token, and the others do not", () => {
    for (const t of mcpTools)
      expect(t.properties.includes("confirmationToken"), t.name).toBe(t.readOnly === false);
  });

  it.each(mcpCases)("$name", (c) => {
    const t = mcpTools.find((x) => x.name === c.tool);
    expect(t, `MCP tool ${c.tool}`).toBeDefined();
    expect(t!.readOnly, "read-only hint").toBe(c.expect.readOnly);
    expect(t!.properties.includes("confirmationToken"), "takes a confirmation token").toBe(
      c.expect.confirmationToken,
    );
    if (c.expect.destructive !== undefined)
      expect(t!.destructive, "destructive hint").toBe(c.expect.destructive);
    if (c.expect.inputs) expect(t!.properties).toEqual(c.expect.inputs);
    // A write names what it needs before the first call, so a preview can be built.
    if (!c.expect.readOnly) expect(t!.required.length, "required inputs").toBeGreaterThan(0);
  });
});

/*
 * The same golden cases through the Amazon Bedrock path (owner decision 2026-11-12: Z.ai GLM-5 in
 * eu-north-1): the REAL `@ai-sdk/amazon-bedrock` model over a Converse-shaped fake that answers the
 * case's scripted steps as Bedrock would (text blocks, `toolUse` blocks). So the safety rules
 * (minors, the local answer to health / safeguarding questions, consent, redaction, approvals,
 * output checks) and the tool loop hold whichever provider runs. Web-mode cases are left out
 * (web search is the Claude API's; Bedrock refuses it in the engine), and so are steps that script
 * a provider error or web sources (no Converse equivalent).
 */
const toConverse = (s: ScriptStep): ConverseScript => ({
  ...(s.text ? { text: s.text } : {}),
  ...(s.calls?.length
    ? { toolCalls: s.calls.map((c) => ({ name: c.name, input: c.input ?? {} })) }
    : {}),
});

function bedrockModel(steps: readonly ScriptStep[]): AgentModel {
  let n = 0;
  const fetch = converseFetch(() => {
    const s = steps[n] ?? { text: "Done." };
    n++;
    return toConverse(s);
  });
  return createAmazonBedrock({ region: "eu-north-1", apiKey: "test", fetch })(
    "zai.glm-5",
  ) as AgentModel;
}

const bedrockCases = turnCases.filter(
  (c) => c.mode !== "web" && !(c.steps ?? []).some((s) => s.error || s.sources?.length),
);

describe("assistant eval cases on the Bedrock path (GLM-5 via the Converse API)", () => {
  it("covers the safety sets", () => {
    for (const set of ["safeguarding", "minors", "consent", "approval"])
      expect(
        bedrockCases.some((c) => c.name.startsWith(`${set}:`)),
        set,
      ).toBe(true);
  });

  it.each(bedrockCases)("$name", async (c) => {
    const r = await runCase(c, { model: bedrockModel(c.steps ?? []) });
    expect(r.outcome).toBeDefined();
    check(r, c);
  });
});
