import { describe, expect, it } from "vitest";

import {
  MCP_AI_OFF,
  MCP_CLIENT_BLOCKED,
  MCP_CONSENT_REQUIRED,
  MCP_PROTOCOL_VERSION,
  MCP_RATE_LIMITED,
  mcpAdapter,
  mcpToolResult,
  RPC_CODE,
  toolOutcome,
  type RpcRequest,
  type ToolInbound,
  type ToolReply,
} from "./mcp-adapter";

/*
 * ACA-2717 — the MCP adapter translates JSON-RPC to the brain's tool messages and back, and decides
 * nothing: every method maps to one message, every reply to MCP's words and codes, a notification
 * gets no response. The engine's behaviour (gates, tools, approvals) is mcp.test.ts, unchanged.
 */

const rpc = (method: string, extra: Partial<RpcRequest> = {}): RpcRequest => ({
  jsonrpc: "2.0",
  id: 7,
  method,
  ...extra,
});

describe("mcp adapter: parse", () => {
  it("maps each method to one message", () => {
    expect(mcpAdapter.parse(rpc("initialize"))).toEqual({ kind: "initialize" });
    // What the client declares travels to the engine (elicitation, ACA-2723); nothing else does.
    expect(
      mcpAdapter.parse(rpc("initialize", { params: { capabilities: { elicitation: {} } } })),
    ).toEqual({ kind: "initialize", params: { capabilities: { elicitation: {} } } });
    expect(mcpAdapter.parse(rpc("ping"))).toEqual({ kind: "ping" });
    expect(mcpAdapter.parse(rpc("tools/list"))).toEqual({ kind: "list_tools" });
    expect(
      mcpAdapter.parse(
        rpc("tools/call", { params: { name: "child_balances", arguments: { a: 1 } } }),
      ),
    ).toEqual({ kind: "call_tool", name: "child_balances", args: { a: 1 } });
    expect(mcpAdapter.parse(rpc("tools/call", { params: { name: "x" } }))).toEqual({
      kind: "call_tool",
      name: "x",
      args: {},
    });
    expect(mcpAdapter.parse(rpc("notifications/initialized"))).toEqual({ kind: "notification" });
    expect(mcpAdapter.parse(rpc("resources/list"))).toEqual({
      kind: "other",
      method: "resources/list",
    });
  });

  it("anything that isn't JSON-RPC 2.0 with a method is invalid", () => {
    expect(mcpAdapter.parse(JSON.parse('{"jsonrpc":"1.0","id":1,"method":"ping"}'))).toEqual({
      kind: "invalid",
    });
    expect(mcpAdapter.parse(JSON.parse('{"jsonrpc":"2.0","id":1}'))).toEqual({ kind: "invalid" });
    expect(mcpAdapter.parse(JSON.parse("null"))).toEqual({ kind: "invalid" });
  });

  it("copies the call's name and arguments as they are (the engine checks them)", () => {
    expect(
      mcpAdapter.parse(
        rpc("tools/call", { params: { name: "book_session", arguments: { tenantId: "t" } } }),
      ),
    ).toEqual({ kind: "call_tool", name: "book_session", args: { tenantId: "t" } });
  });
});

describe("mcp adapter: render", () => {
  const one = (reply: ToolReply, raw: RpcRequest | null = rpc("x")) =>
    mcpAdapter.render(reply, raw);

  it("initialize answers MCP's server description", () => {
    expect(one({ kind: "session" })).toEqual([
      {
        jsonrpc: "2.0",
        id: 7,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "academorix-billing", version: "1.0.0" },
          instructions: expect.stringContaining("approves it in Academorix"),
        },
      },
    ]);
  });

  it("ping, the tool list and a tool's answer", () => {
    expect(one({ kind: "pong" })).toEqual([{ jsonrpc: "2.0", id: 7, result: {} }]);
    expect(one({ kind: "tools", tools: [{ name: "a" }] })).toEqual([
      { jsonrpc: "2.0", id: 7, result: { tools: [{ name: "a" }] } },
    ]);
    expect(
      one({
        kind: "tool_result",
        answer: { text: "ok", structured: { n: 1 }, approval: { token: "t" } },
      }),
    ).toEqual([
      {
        jsonrpc: "2.0",
        id: 7,
        result: { content: [{ type: "text", text: "ok" }], structuredContent: { n: 1 } },
      },
    ]);
  });

  it("a tool error and a plain answer keep MCP's shape", () => {
    expect(mcpToolResult({ text: "no", isError: true })).toEqual({
      content: [{ type: "text", text: "no" }],
      isError: true,
    });
    expect(mcpToolResult({ text: "yes" })).toEqual({ content: [{ type: "text", text: "yes" }] });
  });

  it("each refusal has its JSON-RPC code", () => {
    expect(RPC_CODE).toEqual({
      invalid_request: -32600,
      not_signed_in: -32001,
      ai_off: MCP_AI_OFF,
      consent_required: MCP_CONSENT_REQUIRED,
      rate_limited: MCP_RATE_LIMITED,
      client_blocked: MCP_CLIENT_BLOCKED,
      invalid_params: -32602,
      method_not_found: -32601,
      internal: -32603,
    });
    expect(one({ kind: "refused", reason: "ai_off", message: "off" })).toEqual([
      { jsonrpc: "2.0", id: 7, error: { code: -32003, message: "off" } },
    ]);
  });

  it("an allowance refusal carries the seconds to wait (ACA-2746); a blocked app its own code", () => {
    expect(
      one({ kind: "refused", reason: "rate_limited", message: "slow down", retryAfter: 12 }),
    ).toEqual([
      {
        jsonrpc: "2.0",
        id: 7,
        error: { code: -32005, message: "slow down", data: { retryAfter: 12 } },
      },
    ]);
    expect(one({ kind: "refused", reason: "client_blocked", message: "blocked" })).toEqual([
      { jsonrpc: "2.0", id: 7, error: { code: -32006, message: "blocked" } },
    ]);
  });

  it("a notification (no id) and a silent reply get no response", () => {
    expect(one({ kind: "pong" }, { jsonrpc: "2.0", method: "ping" })).toEqual([]);
    expect(one({ kind: "refused", reason: "invalid_request", message: "x" }, null)).toEqual([]);
    expect(one({ kind: "silent" })).toEqual([]);
  });

  it("an id of null is answered with null", () => {
    expect(one({ kind: "pong" }, rpc("ping", { id: null }))).toEqual([
      { jsonrpc: "2.0", id: null, result: {} },
    ]);
  });
});

describe("every MCP tool call records its outcome with the channel", () => {
  const call: ToolInbound = { kind: "call_tool", name: "x", args: {} };
  it("answered, paused on an approval, refused; nothing for other methods", () => {
    expect(toolOutcome(call, { kind: "tool_result", answer: { text: "ok" } })).toBe("answered");
    expect(
      toolOutcome(call, {
        kind: "tool_result",
        answer: { text: "wait", approval: { token: "t" } },
      }),
    ).toBe("paused");
    expect(toolOutcome(call, { kind: "tool_result", answer: { text: "no", isError: true } })).toBe(
      "refused",
    );
    expect(toolOutcome(call, { kind: "refused", reason: "ai_off", message: "off" })).toBe(
      "refused",
    );
    expect(toolOutcome({ kind: "ping" }, { kind: "pong" })).toBeNull();
  });
});
