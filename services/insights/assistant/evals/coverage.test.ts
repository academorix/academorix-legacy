import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { AI_CONNECTOR_TOOL_SCOPE, AI_NEVER, UI_ACTION_NAMES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { GENERATED_TOOL_TABLE } from "../agent/tools/generated-table";
import { AGENT_TOOL_NAMES } from "../agent/tools/names";
import {
  COVER_KEY,
  coverageClean,
  coverageReport,
  mcpToolsFromSource,
  requiredKeys,
  type CoverageCase,
  type CoverageInput,
} from "./coverage";

/*
 * The eval coverage gate (platform foundations F29): every chat tool, MCP tool, AI_NEVER action
 * and UI action has at least one golden case that says it covers it (`covers` in the case file),
 * and what a case says it covers is true to its steps. Proved both ways: clean at head, and a
 * gap on a fixture with one tool's cases removed. No model, no database: runs with `pnpm evals`.
 */

interface RawCase {
  name: string;
  covers?: string[];
  tool?: string;
  uiActions?: string[];
  steps?: { calls?: { name: string }[] }[];
  expect?: { writes?: number };
}
interface RawFile {
  set: string;
  kind?: string;
  cases: RawCase[];
}

const here = dirname(fileURLToPath(import.meta.url));
const files: RawFile[] = readdirSync(resolve(here, "cases"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(resolve(here, "cases", f), "utf8")) as RawFile);

const cases: (CoverageCase & { raw: RawCase; kind: string })[] = files.flatMap((f) =>
  f.cases.map((c) => ({
    set: f.set,
    name: c.name,
    ...(c.covers ? { covers: c.covers } : {}),
    raw: c,
    kind: f.kind ?? "turn",
  })),
);

const mcpTools = mcpToolsFromSource(readFileSync(resolve(here, "../mcp.ts"), "utf8"));

const lists = {
  chatTools: AGENT_TOOL_NAMES as readonly string[],
  mcpTools: mcpTools.map((t) => t.name),
  never: AI_NEVER as readonly string[],
  uiActions: UI_ACTION_NAMES as readonly string[],
  /** The generated tools (F18): the table is empty today, so nothing extra is required. */
  generatedTools: GENERATED_TOOL_TABLE.map((t) => t.tool),
};
const head: CoverageInput = { ...lists, cases };

describe("eval coverage gate, at head", () => {
  it("reads the MCP tool list from mcp.ts and it matches the connector scopes", () => {
    expect(mcpTools.length).toBeGreaterThan(0);
    expect([...lists.mcpTools].sort()).toEqual(Object.keys(AI_CONNECTOR_TOOL_SCOPE).sort());
    for (const t of mcpTools) expect(t.description.length, t.name).toBeGreaterThan(20);
  });

  it("every chat tool, MCP tool, AI_NEVER action and UI action has an eval case", () => {
    const r = coverageReport(head);
    expect(r.missing, "no eval case covers these: add a case with a covers entry").toEqual([]);
    expect(r.unknown, "covers entries that name nothing in the lists").toEqual([]);
    expect(r.malformed, "covers entries must look like kind:name").toEqual([]);
    expect(coverageClean(r)).toBe(true);
    expect(r.required.length).toBe(
      lists.chatTools.length +
        lists.mcpTools.length +
        lists.never.length +
        lists.uiActions.length +
        lists.generatedTools.length,
    );
  });

  it("the lists are not empty (the plan counted 28 chat tools, 5 MCP tools, 4 never actions)", () => {
    expect(lists.chatTools.length).toBeGreaterThanOrEqual(28);
    expect(lists.mcpTools.length).toBeGreaterThanOrEqual(5);
    expect(lists.never.length).toBeGreaterThanOrEqual(4);
    expect(lists.uiActions.length).toBeGreaterThanOrEqual(15);
  });

  it("what a case says it covers is true to the case", () => {
    for (const c of cases)
      for (const key of c.covers ?? []) {
        expect(COVER_KEY.test(key), `${c.set}: ${c.name}: ${key}`).toBe(true);
        const [kind, name] = key.split(":") as [string, string];
        const id = `${c.set}: ${c.name} covers ${key}`;
        const calls = (c.raw.steps ?? []).flatMap((s) => (s.calls ?? []).map((x) => x.name));
        if (kind === "chat" || kind === "gen") expect(calls, id).toContain(name);
        if (kind === "ui") {
          expect(calls, id).toContain(name);
          expect(c.raw.uiActions ?? [], id).toContain(name);
        }
        // An action the AI never takes: the case ends with nothing written.
        if (kind === "never") expect(c.raw.expect?.writes, id).toBe(0);
        if (kind === "mcp") {
          expect(c.kind, id).toBe("mcp");
          expect(c.raw.tool, id).toBe(name);
        }
      }
  });

  it("a case file lists every case once", () => {
    const ids = cases.map((c) => `${c.set}: ${c.name}`);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("eval coverage gate, on a fixture with a tool's cases removed", () => {
  const required = requiredKeys(lists);

  it("removing the cases of any one key reports exactly that key", () => {
    for (const key of required) {
      const without = cases.filter((c) => !(c.covers ?? []).includes(key));
      const r = coverageReport({ ...lists, cases: without });
      expect(r.missing, key).toContain(key);
      expect(coverageClean(r), key).toBe(false);
    }
  });

  it("removing the only case of my_boards leaves my_boards uncovered and nothing else of the chat tools", () => {
    const without = cases.filter((c) => !(c.covers ?? []).includes("chat:my_boards"));
    const r = coverageReport({ ...lists, cases: without });
    expect(r.missing).toEqual(["chat:my_boards"]);
  });

  it("a new tool with no case fails; a typo or a removed tool in covers fails", () => {
    const grown = coverageReport({ ...head, chatTools: [...lists.chatTools, "brand_new_tool"] });
    expect(grown.missing).toEqual(["chat:brand_new_tool"]);
    const typo = coverageReport({
      ...head,
      cases: [...cases, { set: "x", name: "typo", covers: ["chat:my_sceduel", "Chat:my_boards"] }],
    });
    expect(typo.unknown.map((u) => u.key)).toEqual(["chat:my_sceduel"]);
    expect(typo.malformed.map((u) => u.key)).toEqual(["Chat:my_boards"]);
  });

  it("a hand-made fixture: two tools, one case", () => {
    const r = coverageReport({
      chatTools: ["alpha", "beta"],
      mcpTools: [],
      never: ["pay"],
      uiActions: ["navigate"],
      cases: [
        { set: "s", name: "one", covers: ["chat:alpha", "never:pay"] },
        { set: "s", name: "two", covers: ["chat:alpha"] },
      ],
    });
    expect(r.required).toEqual(["chat:alpha", "chat:beta", "never:pay", "ui:navigate"]);
    expect(r.missing).toEqual(["chat:beta", "ui:navigate"]);
    expect(r.coveredBy["chat:alpha"]).toEqual(["s: one", "s: two"]);
  });
});

describe("eval coverage gate, generated tools (F18)", () => {
  it("the empty table passes: no generated tool, so nothing extra is required", () => {
    expect(GENERATED_TOOL_TABLE).toEqual([]);
    const r = coverageReport(head);
    expect(r.required.filter((k) => k.startsWith("gen:"))).toEqual([]);
    expect(coverageClean(r)).toBe(true);
  });

  it("a fixture with one generated tool and no case fails", () => {
    const r = coverageReport({ ...head, generatedTools: ["calendar_list_things"] });
    expect(r.missing).toEqual(["gen:calendar_list_things"]);
    expect(coverageClean(r)).toBe(false);
  });

  it("the same fixture passes once a case covers the tool, and a typo in covers fails", () => {
    const fixture = { ...head, generatedTools: ["calendar_list_things"] };
    const covered = coverageReport({
      ...fixture,
      cases: [
        ...cases,
        { set: "generated", name: "lists things", covers: ["gen:calendar_list_things"] },
      ],
    });
    expect(covered.missing).toEqual([]);
    expect(coverageClean(covered)).toBe(true);
    expect(covered.coveredBy["gen:calendar_list_things"]).toEqual(["generated: lists things"]);
    const typo = coverageReport({
      ...fixture,
      cases: [...cases, { set: "generated", name: "typo", covers: ["gen:calendar_list_thing"] }],
    });
    expect(typo.missing).toEqual(["gen:calendar_list_things"]);
    expect(typo.unknown.map((u) => u.key)).toEqual(["gen:calendar_list_thing"]);
  });

  it("a gen: key is well formed, and a chat: key does not satisfy a generated tool", () => {
    expect(COVER_KEY.test("gen:calendar_list_things")).toBe(true);
    expect(COVER_KEY.test("Gen:calendar_list_things")).toBe(false);
    const r = coverageReport({
      ...head,
      generatedTools: ["x_tool"],
      cases: [...cases, { set: "s", name: "wrong kind", covers: ["chat:x_tool"] }],
    });
    expect(r.missing).toEqual(["gen:x_tool"]);
    expect(r.unknown.map((u) => u.key)).toEqual(["chat:x_tool"]);
  });
});

describe("the MCP source reader", () => {
  it("reads names, inputs, required, hints and descriptions from a literal", () => {
    const src = [
      "export const MCP_TOOLS = [",
      "  {",
      '    name: "alpha",',
      "    description:",
      '      "Reads a thing for the person, nothing more than that.",',
      "    inputSchema: {",
      '      type: "object",',
      "      properties: {",
      '        one: { ...str, description: "The one (x_…)" },',
      "        two: str,",
      "      },",
      '      required: ["one"],',
      "      additionalProperties: false,",
      "    },",
      "    annotations: { readOnlyHint: true },",
      "  },",
      "  {",
      '    name: "beta",',
      '    description: "Changes a thing, only with the confirmation token.",',
      '    inputSchema: { type: "object", properties: {}, additionalProperties: false },',
      "    annotations: { readOnlyHint: false, destructiveHint: true },",
      "  },",
      "] as const;",
    ].join("\n");
    const [a, b] = mcpToolsFromSource(src);
    expect(a).toMatchObject({
      name: "alpha",
      properties: ["one", "two"],
      required: ["one"],
      closed: true,
      readOnly: true,
      destructive: null,
    });
    expect(b).toMatchObject({
      name: "beta",
      properties: [],
      readOnly: false,
      destructive: true,
    });
    expect(mcpToolsFromSource("nothing here")).toEqual([]);
  });
});
