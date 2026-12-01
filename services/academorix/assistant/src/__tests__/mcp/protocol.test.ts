import { describe, expect, it } from "vitest";

import {
  assertNoCursor,
  callArguments,
  callName,
  INVALID_PARAMS,
  INVALID_REQUEST,
  isNotification,
  MCP_LATEST_PROTOCOL_VERSION,
  MCP_PROTOCOL_VERSION,
  MCP_SUPPORTED_VERSIONS,
  negotiateVersion,
  PARSE_ERROR,
  parseMessage,
  protocolHeaderAccepted,
  RpcError,
} from "../../modules/ai_consent/functions/mcp/protocol";

/*
 * ACA-2725: the MCP wire. Streamable HTTP, protocol 2025-06-18 with 2025-11-25 support, one
 * JSON-RPC message per POST, no batches.
 */

describe("protocol versions", () => {
  it("speaks 2025-06-18 and supports 2025-11-25", () => {
    expect(MCP_PROTOCOL_VERSION).toBe("2025-06-18");
    expect(MCP_LATEST_PROTOCOL_VERSION).toBe("2025-11-25");
    expect([...MCP_SUPPORTED_VERSIONS].sort()).toEqual(["2025-06-18", "2025-11-25"]);
  });

  it("answers the version a client asked for when it is ours, else 2025-06-18", () => {
    expect(negotiateVersion("2025-11-25")).toBe("2025-11-25");
    expect(negotiateVersion("2025-06-18")).toBe("2025-06-18");
    for (const v of ["2025-03-26", "2024-11-05", "2099-01-01", "", undefined, 42, null])
      expect(negotiateVersion(v)).toBe("2025-06-18");
  });

  it("accepts a missing MCP-Protocol-Version header or one we speak, nothing else", () => {
    expect(protocolHeaderAccepted(undefined)).toBe(true);
    expect(protocolHeaderAccepted("2025-06-18")).toBe(true);
    expect(protocolHeaderAccepted(" 2025-11-25 ")).toBe(true);
    expect(protocolHeaderAccepted("2025-03-26")).toBe(false);
    expect(protocolHeaderAccepted("garbage")).toBe(false);
    expect(protocolHeaderAccepted(["2025-06-18", "2025-11-25"])).toBe(false);
  });
});

/** The request a body parses to, or a thrown error. */
function request(body: string) {
  const r = parseMessage(body);
  if (r.kind !== "request") throw new Error(`not a request: ${body}`);
  return r.msg;
}

describe("one JSON-RPC message per POST", () => {
  it("reads a request and a notification", () => {
    const r = parseMessage(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }));
    expect(r).toEqual({ kind: "request", msg: { jsonrpc: "2.0", id: 7, method: "tools/list" } });
    const n = request(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(isNotification(n)).toBe(true);
    const nullId = request(JSON.stringify({ jsonrpc: "2.0", id: null, method: "ping" }));
    expect(isNotification(nullId)).toBe(false);
  });

  it("accepts a client's response and ignores it", () => {
    expect(parseMessage(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {} })).kind).toBe(
      "response",
    );
  });

  it("refuses invalid JSON, batches, a wrong version, a bad id and non-object params", () => {
    const code = (body: string) => {
      const r = parseMessage(body);
      return r.kind === "invalid" && "error" in r.error ? r.error.error.code : null;
    };
    expect(code("{not json")).toBe(PARSE_ERROR);
    expect(code(JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }]))).toBe(INVALID_REQUEST);
    expect(code(JSON.stringify({ jsonrpc: "1.0", id: 1, method: "ping" }))).toBe(INVALID_REQUEST);
    expect(code(JSON.stringify({ jsonrpc: "2.0", id: { a: 1 }, method: "ping" }))).toBe(
      INVALID_REQUEST,
    );
    expect(code(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "x", params: [1] }))).toBe(
      INVALID_PARAMS,
    );
    expect(code(JSON.stringify({ jsonrpc: "2.0", id: 1 }))).toBe(INVALID_REQUEST);
  });
});

describe("tool call params", () => {
  it("reads a name and object arguments", () => {
    expect(callName({ name: "child_balances" })).toBe("child_balances");
    expect(callArguments({ name: "x" })).toEqual({});
    expect(callArguments({ name: "x", arguments: { a: 1 } })).toEqual({ a: 1 });
  });

  it("refuses a missing name, array arguments and a cursor we never issued", () => {
    expect(() => callName({})).toThrow(RpcError);
    expect(() => callArguments({ arguments: [1, 2] })).toThrow(RpcError);
    expect(() => callArguments({ arguments: "tenant=ten_x" })).toThrow(RpcError);
    expect(() => assertNoCursor({ cursor: "abc" })).toThrow(RpcError);
    expect(() => assertNoCursor(undefined)).not.toThrow();
  });
});
