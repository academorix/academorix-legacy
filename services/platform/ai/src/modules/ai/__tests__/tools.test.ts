import { describe, expect, it } from "vitest";

import { parseTools } from "../actions/api.action";
import { fakeToolCalls } from "../functions/engine.function";

/*
 * Row 12.12: product-defined tools on ai.generate. Definitions are validated here (names,
 * size, a JSON Schema object); nothing is executed — the product validates the call's input.
 */

const def = (over: Partial<{ name: string; description: string; inputSchema: string }> = {}) => ({
  name: "propose_board_changes",
  description: "Propose edits",
  inputSchema: JSON.stringify({ type: "object", properties: {} }),
  ...over,
});

describe("parseTools", () => {
  it("is undefined without tools", () => {
    expect(parseTools(undefined)).toBeUndefined();
    expect(parseTools([])).toBeUndefined();
  });

  it("parses the schema", () => {
    expect(parseTools([def()])).toEqual([
      {
        name: "propose_board_changes",
        description: "Propose edits",
        inputSchema: { type: "object", properties: {} },
      },
    ]);
  });

  it.each([
    ["a bad name", def({ name: "Bad-Name" })],
    ["no description", def({ description: " " })],
    ["a non-JSON schema", def({ inputSchema: "{nope" })],
    ["an array schema", def({ inputSchema: "[]" })],
    ["an oversized schema", def({ inputSchema: `"${"x".repeat(16_001)}"` })],
  ])("rejects %s", (_, t) => {
    expect(() => parseTools([t])).toThrow();
  });

  it("rejects duplicate names and too many tools", () => {
    expect(() => parseTools([def(), def()])).toThrow();
    expect(() => parseTools(Array.from({ length: 9 }, (_, i) => def({ name: `t${i}` })))).toThrow();
  });
});

describe("fake engine tool calls", () => {
  const tools = [{ name: "propose", description: "d", inputSchema: {} }];
  const req = (prompt: string) => ({ system: "", prompt, maxOutputTokens: 100, tools });

  it("calls the first tool with a scripted JSON last line", () => {
    expect(fakeToolCalls(req('Move the winger\n{"summary":"x","ops":[]}'))).toEqual([
      { name: "propose", input: '{"summary":"x","ops":[]}' },
    ]);
  });

  it("falls back to {} and makes no call without tools", () => {
    expect(fakeToolCalls(req("just words"))).toEqual([{ name: "propose", input: "{}" }]);
    expect(fakeToolCalls({ system: "", prompt: "{}", maxOutputTokens: 100 })).toEqual([]);
  });
});
