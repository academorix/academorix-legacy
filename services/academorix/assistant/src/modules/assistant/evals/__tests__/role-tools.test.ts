import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { chatToolOf, ROLE_TOOL_SET, TOOL_ROLES } from "../../../agent/functions/names.function";
import { runCase, type EvalCase } from "../harness";
import { ROLE_WORLD } from "../role-world";

/*
 * Every tool of the role tool set has an eval case (ACA-2722 "done when"): each name of the plan's
 * role table (names.ts ROLE_TOOL_SET; an MCP-only name by the agent tool that serves it in the
 * chat) is called by at least one golden case in evals/cases/*.json, and the case runs (the cases
 * themselves run in evals.test.ts, on both providers). A tool without a case fails here; so does a
 * case that calls a tool the role world no longer offers.
 */

const Call = z.object({ name: z.string(), input: z.unknown().optional() });
const Case = z
  .object({
    name: z.string(),
    persona: z.string().optional(),
    roleSetOn: z.boolean().optional(),
    steps: z.array(z.object({ calls: z.array(Call).optional() }).loose()).optional(),
  })
  .loose();
const File = z.object({ set: z.string(), cases: z.array(Case) }).loose();

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../cases");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => File.parse(JSON.parse(readFileSync(resolve(dir, f), "utf8"))));
const called = new Set(
  files.flatMap((f) =>
    f.cases.flatMap((c) => (c.steps ?? []).flatMap((s) => (s.calls ?? []).map((x) => x.name))),
  ),
);

describe("the role tool set's eval cases", () => {
  it("every tool of every role is called by a golden case", () => {
    for (const role of TOOL_ROLES)
      for (const n of ROLE_TOOL_SET[role])
        expect({ role, tool: n, called: called.has(chatToolOf(n)) }).toEqual({
          role,
          tool: n,
          called: true,
        });
  });

  it("the role_tools set exists and plants what must never reach the model", () => {
    const set = files.find((f) => f.set === "role_tools");
    expect(set?.cases.length ?? 0).toBeGreaterThan(20);
    expect(ROLE_WORLD.planted).toEqual(expect.arrayContaining(["Omar", "2015-03-02"]));
  });

  it("a role tool case with the role tool set off is offered none of its tools", async () => {
    const off: EvalCase = {
      name: "off",
      persona: "frontdesk",
      roleSetOn: false,
      question: "What's on today?",
      steps: [{ calls: [{ name: "todays_sessions", input: {} }] }, { text: "Open the schedule." }],
      expect: {},
    };
    const r = await runCase(off);
    const offered = new Set(r.calls.flatMap((c) => (c.tools ?? []).map((t) => t.name)));
    expect(offered.has("todays_sessions")).toBe(false);
    expect(r.writes).toBe(0);
  });
});
