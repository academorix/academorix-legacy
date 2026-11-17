/*
 * The eval coverage gate (docs/plans/platform-foundations-2026-11-16.md F29). Pure: given the
 * lists of what the assistant can do and the golden cases, it says what has no case. A case says
 * what it covers in its `covers` field (harness.ts `EvalCase.covers`), one key per thing:
 *
 *   chat:<tool>     a chat agent tool (agent/tools/names.ts AGENT_TOOL_NAMES)
 *   mcp:<tool>      a tool of the billing MCP server (mcp.ts MCP_TOOLS)
 *   never:<action>  an action the AI never takes (domain AI_NEVER)
 *   ui:<action>     a UI action of the catalogue (domain UI_ACTIONS)
 *   gen:<tool>      a tool made from the action catalogue (agent/tools/generated-table.ts, F18):
 *                   none today (the table is empty and the flag `ai.tools.generated` is off),
 *                   and every one added later needs a case before it can ship
 *
 * coverage.test.ts feeds it the real lists and the real case files (must have no gap), and a
 * fixture with one case removed (must report exactly that gap). A key that names nothing
 * (a typo, a tool that was removed) is reported too, so the field cannot rot.
 */

export type CoverKind = "chat" | "mcp" | "never" | "ui" | "gen";

export const coverKey = (kind: CoverKind, name: string): string => `${kind}:${name}`;

/** The shape of a cover key: a kind, a colon, a snake_case name. */
export const COVER_KEY = /^(chat|mcp|never|ui|gen):[a-z][a-z0-9_]*$/;

export interface CoverageCase {
  /** The case file's set name. */
  set: string;
  name: string;
  covers?: readonly string[];
}

export interface CoverageInput {
  chatTools: readonly string[];
  mcpTools: readonly string[];
  never: readonly string[];
  uiActions: readonly string[];
  /** The tools of the generated table (F18); omitted means none. */
  generatedTools?: readonly string[];
  cases: readonly CoverageCase[];
}

export interface CoverageReport {
  /** Every key that needs a case, sorted. */
  required: string[];
  /** Required keys with no case. */
  missing: string[];
  /** Keys a case claims that need nothing (typo, removed tool), with the case. */
  unknown: { key: string; case: string }[];
  /** Keys that are not of the form kind:name, with the case. */
  malformed: { key: string; case: string }[];
  /** For each required key, the cases that cover it ("set: name"). */
  coveredBy: Record<string, string[]>;
}

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function requiredKeys(i: Omit<CoverageInput, "cases">): string[] {
  return [
    ...i.chatTools.map((n) => coverKey("chat", n)),
    ...i.mcpTools.map((n) => coverKey("mcp", n)),
    ...i.never.map((n) => coverKey("never", n)),
    ...i.uiActions.map((n) => coverKey("ui", n)),
    ...(i.generatedTools ?? []).map((n) => coverKey("gen", n)),
  ].sort(byCodePoint);
}

export function coverageReport(i: CoverageInput): CoverageReport {
  const required = requiredKeys(i);
  const need = new Set(required);
  const coveredBy: Record<string, string[]> = Object.fromEntries(required.map((k) => [k, []]));
  const unknown: CoverageReport["unknown"] = [];
  const malformed: CoverageReport["malformed"] = [];
  for (const c of i.cases) {
    const id = `${c.set}: ${c.name}`;
    for (const key of c.covers ?? []) {
      if (!COVER_KEY.test(key)) malformed.push({ key, case: id });
      else if (!need.has(key)) unknown.push({ key, case: id });
      else coveredBy[key]!.push(id);
    }
  }
  return {
    required,
    missing: required.filter((k) => coveredBy[k]!.length === 0),
    unknown,
    malformed,
    coveredBy,
  };
}

/** Whether the report has nothing to fix. */
export const coverageClean = (r: CoverageReport): boolean =>
  r.missing.length === 0 && r.unknown.length === 0 && r.malformed.length === 0;

// --- the MCP tool list, read from mcp.ts ---------------------------------------------------------

/**
 * mcp.ts imports the Encore runtime, which the plain eval run (`pnpm evals`) does not load, so the
 * gate reads the MCP_TOOLS literal as text instead of importing it. mcp.test.ts holds the real
 * handler; here only the contract (name, inputs, hints) is needed.
 */
export interface McpToolInfo {
  name: string;
  description: string;
  properties: string[];
  required: string[];
  /** The input schema says additionalProperties: false. */
  closed: boolean;
  readOnly: boolean | null;
  destructive: boolean | null;
}

/** The property names at the top level of the first `properties: { ... }` in a chunk. */
function propertyNames(chunk: string): string[] {
  const at = chunk.indexOf("properties: {");
  if (at < 0) return [];
  let depth = 0;
  let top = "";
  for (let k = at + "properties: ".length; k < chunk.length; k++) {
    const ch = chunk[k]!;
    if (ch === "{") {
      depth++;
      continue;
    }
    if (ch === "}") {
      depth--;
      if (depth === 0) break;
      continue;
    }
    if (depth === 1) top += ch;
  }
  return [...top.matchAll(/([A-Za-z_]\w*)\s*:/g)].map((m) => m[1]!);
}

const flag = (chunk: string, key: string): boolean | null => {
  const m = new RegExp(`${key}:\\s*(true|false)`).exec(chunk);
  return m ? m[1] === "true" : null;
};

export function mcpToolsFromSource(src: string): McpToolInfo[] {
  const start = src.indexOf("export const MCP_TOOLS = [");
  const end = src.indexOf("] as const;", start);
  if (start < 0 || end < 0) return [];
  return src
    .slice(start, end)
    .split(/\n {2}\{\n {4}name: /)
    .slice(1)
    .map((chunk) => {
      const required = /required:\s*\[([^\]]*)\]/.exec(chunk)?.[1] ?? "";
      return {
        name: /^"([^"]+)"/.exec(chunk)?.[1] ?? "",
        description: /description:\s*"((?:[^"\\]|\\.)*)"/.exec(chunk)?.[1] ?? "",
        properties: propertyNames(chunk),
        required: [...required.matchAll(/"([^"]+)"/g)].map((m) => m[1]!),
        closed: /additionalProperties:\s*false/.test(chunk),
        readOnly: flag(chunk, "readOnlyHint"),
        destructive: flag(chunk, "destructiveHint"),
      };
    });
}
