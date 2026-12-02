import { RecordHandle } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  CHAT_HANDLE_PATTERN,
  HANDLE_TOKEN,
  handleTokensIn,
  mcpDescription,
  mcpInputSchema,
  replaceStrings,
  structured,
  toolTitle,
  WRITE_APPROVAL_NOTE,
} from "../../modules/ai_consent/functions/mcp/agent-tools-rule";

/*
 * ACA-2725: the chat agent's tools, shown to an outside assistant. Record ids never leave the
 * server: records go out as sealed handles and come back translated to a fresh per-call map.
 */

describe("sealed handles", () => {
  it("finds every distinct sealed handle at any depth, nothing else", () => {
    const a = "h_AAAAAAAAAAAAAAAA";
    const b = "h_BBBBBBBBBBBBBBBB";
    expect(
      handleTokensIn({ session: a, athletes: [b, a], nested: { x: "r1", y: "h_short", z: 3 } }),
    ).toEqual([a, b]);
    expect(HANDLE_TOKEN.test("h_AAAAAAAAAAAAAAAA")).toBe(true);
    for (const v of ["r1", "h_AAAA", "h_AAAAAAAAAAAAAAAAA", "ath_123", "h_AAAAAAAA AAAAAAA"])
      expect(HANDLE_TOKEN.test(v), v).toBe(false);
  });

  it("replaces exact strings only, keeping everything else", () => {
    const map = new Map([
      ["r1", "h_AAAAAAAAAAAAAAAA"],
      ["r2", "h_BBBBBBBBBBBBBBBB"],
    ]);
    expect(
      replaceStrings(
        { sessions: [{ handle: "r1", title: "r1 practice" }, { handle: "r2" }], n: 2 },
        map,
      ),
    ).toEqual({
      sessions: [
        { handle: "h_AAAAAAAAAAAAAAAA", title: "r1 practice" },
        { handle: "h_BBBBBBBBBBBBBBBB" },
      ],
      n: 2,
    });
  });
});

describe("input schemas", () => {
  const json = z.toJSONSchema(
    z.object({ session: RecordHandle, note: z.string().max(10).optional() }).strict(),
    { io: "input", unrepresentable: "any" },
  );

  it("takes sealed handles where the chat takes rN handles", () => {
    const s = mcpInputSchema(json, false);
    expect(s.type).toBe("object");
    expect(s.additionalProperties).toBe(false);
    expect(s.required).toEqual(["session"]);
    const session = s.properties.session;
    expect(session).toMatchObject({ type: "string", pattern: HANDLE_TOKEN.source });
    expect(JSON.stringify(s)).not.toContain(CHAT_HANDLE_PATTERN.replace(/\\/g, "\\\\"));
  });

  it("a write also takes the confirmation token, never required", () => {
    const s = mcpInputSchema(json, true);
    expect(s.properties.confirmationToken).toMatchObject({ type: "string" });
    expect(s.required ?? []).not.toContain("confirmationToken");
  });

  it("anything that isn't an object schema becomes an empty object", () => {
    expect(mcpInputSchema("nope", false)).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
  });
});

describe("listing text", () => {
  it("titles a tool from its name", () => {
    expect(toolTitle("my_schedule")).toBe("My schedule");
    expect(toolTitle("overdue_invoices")).toBe("Overdue invoices");
  });

  it("a write says the person approves in Academorix, never in the chat (threat SA)", () => {
    const d = mcpDescription("Draft a session plan for a team (handle).", true);
    expect(d).toContain(WRITE_APPROVAL_NOTE);
    expect(d).toMatch(/approve it in Academorix, never in this chat/);
    expect(d).toContain("h_");
    expect(mcpDescription("Today's sessions.", false)).toBe("Today's sessions.");
  });

  it("structured content is always an object", () => {
    expect(structured({ a: 1 })).toEqual({ a: 1 });
    expect(structured([1, 2])).toEqual({ result: [1, 2] });
    expect(structured("x")).toEqual({ result: "x" });
  });
});
