import { describe, expect, it } from "vitest";

import {
  MCP_SESSION_HEADER,
  SSE_KEEPALIVE,
  acceptsEventStream,
  clientSupportsElicitation,
  elicitationAnswerOf,
  elicitationIdShape,
  elicitationParams,
  mcpSessionIdShape,
  newElicitationId,
  newMcpSessionId,
  rpcResponseMessage,
  sseEvent,
} from "../../modules/ai_consent/functions/approvals/elicitation-rule";

/*
 * ACA-2723: the MCP elicitation the host shows the person. Only the host's `accept` with
 * `approve: true` exactly approves; the form carries the server's card, never model words.
 */

describe("elicitation ids and sessions", () => {
  it("are server-issued, random and shaped", () => {
    const a = newElicitationId();
    const b = newElicitationId();
    expect(a).not.toBe(b);
    expect(elicitationIdShape(a)).toBe(true);
    expect(mcpSessionIdShape(newMcpSessionId())).toBe(true);
    for (const bad of ["el.", "el.short", "tok_123", 5, null, `el.${"a".repeat(23)}`])
      expect(elicitationIdShape(bad)).toBe(false);
    expect(mcpSessionIdShape("mcps.x")).toBe(false);
    expect(MCP_SESSION_HEADER).toBe("mcp-session-id");
  });
});

describe("what the client declared", () => {
  it("supports elicitation only when initialize names the capability", () => {
    expect(clientSupportsElicitation({ capabilities: { elicitation: {} } })).toBe(true);
    for (const p of [
      undefined,
      null,
      {},
      { capabilities: {} },
      { capabilities: { elicitation: true } },
      { capabilities: { elicitation: [] } },
      { capabilities: "elicitation" },
    ])
      expect(clientSupportsElicitation(p)).toBe(false);
  });

  it("accepts an event stream only when Accept names it", () => {
    expect(acceptsEventStream("application/json, text/event-stream")).toBe(true);
    expect(acceptsEventStream("text/event-stream;q=0.9")).toBe(true);
    expect(acceptsEventStream("application/json")).toBe(false);
    expect(acceptsEventStream(undefined)).toBe(false);
  });
});

describe("the host's answer", () => {
  const answer = (result: unknown) => {
    const m = rpcResponseMessage({ jsonrpc: "2.0", id: "el.x", result });
    if (!m) throw new Error("not a response");
    return elicitationAnswerOf(m);
  };

  it("is a JSON-RPC response: no method, an id and a result or error", () => {
    expect(rpcResponseMessage({ jsonrpc: "2.0", id: "el.x", result: {} })).not.toBeNull();
    expect(rpcResponseMessage({ jsonrpc: "2.0", id: 3, error: { code: 1 } })).not.toBeNull();
    for (const bad of [
      { jsonrpc: "2.0", id: "el.x", method: "tools/call", result: {} },
      { jsonrpc: "2.0", result: {} },
      { jsonrpc: "1.0", id: "el.x", result: {} },
      { jsonrpc: "2.0", id: null, result: {} },
      { jsonrpc: "2.0", id: "el.x" },
      [],
      "x",
    ])
      expect(rpcResponseMessage(bad)).toBeNull();
  });

  it("approves only on accept with approve: true exactly", () => {
    expect(answer({ action: "accept", content: { approve: true } })).toBe("approve");
    for (const content of [{ approve: "true" }, { approve: 1 }, { approve: false }, {}, null])
      expect(answer({ action: "accept", content })).toBe("decline");
    expect(answer({ action: "decline" })).toBe("decline");
    expect(answer({ action: "cancel" })).toBe("cancel");
    expect(answer({ action: "ACCEPT", content: { approve: true } })).toBe("invalid");
    expect(answer("yes")).toBe("invalid");
    const err = rpcResponseMessage({ jsonrpc: "2.0", id: "el.x", error: { code: -1 } });
    expect(err && elicitationAnswerOf(err)).toBe("cancel");
  });
});

describe("the form", () => {
  it("shows the server's card and asks for one required tick, unticked by default", () => {
    const p = elicitationParams({
      title: "Cancel Sam's booking?",
      lines: ["Free cancellation until Fri 10:00"],
      amount: { amountMinor: 5000, currency: "AED" },
    });
    expect(p.message).toContain("Cancel Sam's booking?");
    expect(p.message).toContain("Free cancellation until Fri 10:00");
    expect(p.message).toMatch(/50/);
    expect(p.requestedSchema.required).toEqual(["approve"]);
    expect(p.requestedSchema.properties.approve).toMatchObject({ type: "boolean", default: false });
  });

  it("travels as a server-sent event", () => {
    expect(sseEvent({ a: 1 })).toBe('event: message\ndata: {"a":1}\n\n');
    expect(SSE_KEEPALIVE.startsWith(":")).toBe(true);
  });
});
