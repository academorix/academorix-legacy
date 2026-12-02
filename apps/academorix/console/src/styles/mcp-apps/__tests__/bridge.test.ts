import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MCP_CARD_RESULT_META } from "@academorix/domain/ai-mcp-cards";

import {
  APP_INFO,
  EMPTY_CONTEXT,
  mergeHostContext,
  startBridge,
  stateOfResult,
  type BridgePort,
  type CardState,
  type HostContext,
} from "../bridge";

/*
 * ACA-2727: the card's side of MCP Apps. It speaks the protocol to the parent frame only, draws
 * only the card model in the result's _meta, never reads the tool's arguments, never calls a tool.
 */

function fakeHost() {
  const sent: unknown[] = [];
  let handler: ((m: unknown, fromHost: boolean) => void) | null = null;
  const port: BridgePort = {
    post: (m) => sent.push(m),
    listen: (h) => {
      handler = h;
      return () => {
        handler = null;
      };
    },
  };
  const deliver = (m: unknown, fromHost = true) => handler?.(m, fromHost);
  return { port, sent, deliver, listening: () => handler !== null };
}

function record(): { states: CardState[]; contexts: HostContext[] } {
  return { states: [], contexts: [] };
}

const CARD = {
  kind: "approval",
  state: "waiting",
  title: "Send 1 reminder",
  lines: ["INV-0042"],
};

describe("the card's bridge", () => {
  it("opens with ui/initialize (protocol version and name) and says initialized after the answer", () => {
    const host = fakeHost();
    const seen = record();
    startBridge(host.port, {
      onContext: (c) => seen.contexts.push(c),
      onState: (s) => seen.states.push(s),
    });
    const init = host.sent[0];
    assert.deepEqual(init, {
      jsonrpc: "2.0",
      id: 1,
      method: "ui/initialize",
      params: {
        protocolVersion: "2026-01-26",
        appInfo: APP_INFO,
        appCapabilities: { availableDisplayModes: ["inline"] },
      },
    });
    host.deliver({
      jsonrpc: "2.0",
      id: 1,
      result: { hostContext: { theme: "dark", locale: "ar-AE", timeZone: "Asia/Dubai" } },
    });
    assert.deepEqual(seen.contexts.at(-1), {
      theme: "dark",
      locale: "ar-AE",
      timeZone: "Asia/Dubai",
    });
    assert.deepEqual(host.sent[1], {
      jsonrpc: "2.0",
      method: "ui/notifications/initialized",
      params: {},
    });
  });

  it("draws the card model of a tool result, and nothing for a result without one", () => {
    const host = fakeHost();
    const seen = record();
    startBridge(host.port, { onContext: () => {}, onState: (s) => seen.states.push(s) });
    host.deliver({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: { content: [], _meta: { [MCP_CARD_RESULT_META]: CARD } },
    });
    assert.deepEqual(seen.states.at(-1), { phase: "card", card: CARD });
    host.deliver({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: { content: [], structuredContent: { kind: "approval" } },
    });
    assert.deepEqual(seen.states.at(-1), { phase: "none" });
    host.deliver({ jsonrpc: "2.0", method: "ui/notifications/tool-cancelled", params: {} });
    assert.deepEqual(seen.states.at(-1), { phase: "none" });
  });

  it("never reads the tool's arguments", () => {
    const host = fakeHost();
    const seen = record();
    startBridge(host.port, { onContext: () => {}, onState: (s) => seen.states.push(s) });
    host.deliver({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-input",
      params: { arguments: { invoices: ["h_AbCdEfGhIjKlMnOp"] } },
    });
    assert.equal(seen.states.length, 0);
  });

  it("ignores every message that isn't the parent frame's, and anything that isn't JSON-RPC", () => {
    const host = fakeHost();
    const seen = record();
    startBridge(host.port, { onContext: () => {}, onState: (s) => seen.states.push(s) });
    host.deliver(
      {
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: { _meta: { [MCP_CARD_RESULT_META]: CARD } },
      },
      false,
    );
    host.deliver("not json-rpc");
    host.deliver({ method: "ui/notifications/tool-result" });
    assert.equal(seen.states.length, 0);
  });

  it("answers ping and teardown, refuses any other request, and calls nothing itself", () => {
    const host = fakeHost();
    startBridge(host.port, { onContext: () => {}, onState: () => {} });
    host.deliver({ jsonrpc: "2.0", id: 7, method: "ping" });
    host.deliver({ jsonrpc: "2.0", id: "t", method: "ui/resource-teardown", params: {} });
    host.deliver({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "x" } });
    assert.deepEqual(host.sent.slice(1), [
      { jsonrpc: "2.0", id: 7, result: {} },
      { jsonrpc: "2.0", id: "t", result: {} },
      { jsonrpc: "2.0", id: 9, error: { code: -32601, message: "Method not found" } },
    ]);
    const methods = host.sent.flatMap((m) =>
      typeof m === "object" && m !== null && "method" in m ? [m.method] : [],
    );
    assert.deepEqual(methods, ["ui/initialize"]);
  });

  it("reports its size once per change, and stops listening", () => {
    const host = fakeHost();
    const b = startBridge(host.port, { onContext: () => {}, onState: () => {} });
    b.reportSize(320.2, 180.7);
    b.reportSize(320.4, 180.1);
    b.reportSize(0, 0);
    assert.deepEqual(host.sent.slice(1), [
      {
        jsonrpc: "2.0",
        method: "ui/notifications/size-changed",
        params: { width: 321, height: 181 },
      },
    ]);
    b.stop();
    assert.equal(host.listening(), false);
  });
});

describe("the host context", () => {
  it("keeps what it knew for anything missing or malformed", () => {
    const known = mergeHostContext(EMPTY_CONTEXT, { theme: "light", locale: "ru" });
    assert.deepEqual(mergeHostContext(known, { theme: "sepia", locale: 42 }), {
      theme: "light",
      locale: "ru",
      timeZone: null,
    });
    assert.deepEqual(mergeHostContext(known, null), known);
    assert.equal(mergeHostContext(EMPTY_CONTEXT, { locale: "x".repeat(80) }).locale, null);
  });
});

describe("a result's state", () => {
  it("is a card only for a strictly valid card model", () => {
    assert.deepEqual(stateOfResult({ _meta: { [MCP_CARD_RESULT_META]: CARD } }), {
      phase: "card",
      card: CARD,
    });
    assert.deepEqual(
      stateOfResult({ _meta: { [MCP_CARD_RESULT_META]: { ...CARD, state: "approved" } } }),
      { phase: "none" },
    );
    assert.deepEqual(stateOfResult(undefined), { phase: "none" });
  });
});
