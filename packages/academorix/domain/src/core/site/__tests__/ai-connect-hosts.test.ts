import { describe, expect, it } from "vitest";

import {
  AI_CONNECT_HOSTS,
  aiConnectHostOptions,
  aiConnectVerdict,
  asciiBase64,
  connectableMcpUrl,
  isAiConnectHost,
  type AiConnectFacts,
} from "../ai-connect-hosts";

const MCP = "https://mcp.academorix.com/mcp";

const OPEN: AiConnectFacts = {
  serverOn: true,
  oauthOn: true,
  mcpOn: true,
  policyRefusal: null,
  offeredScopes: 3,
  mcpUrl: MCP,
};

/** Every text a button opens or copies. */
const texts = (facts: AiConnectFacts): string[] => {
  const v = aiConnectVerdict(facts);
  return v.show ? v.hosts.flatMap((h) => h.actions.map((a) => a.value)) : [];
};

describe("asciiBase64", () => {
  it("matches standard base64 with padding", () => {
    expect(asciiBase64("")).toBe("");
    expect(asciiBase64("a")).toBe("YQ==");
    expect(asciiBase64("ab")).toBe("YWI=");
    expect(asciiBase64("abc")).toBe("YWJj");
    expect(asciiBase64("abcd")).toBe("YWJjZA==");
    expect(asciiBase64('{"url":"https://mcp.academorix.com/mcp"}')).toBe(
      "eyJ1cmwiOiJodHRwczovL21jcC5hY2FkZW1vcml4LmNvbS9tY3AifQ==",
    );
  });

  it("refuses anything outside printable ASCII", () => {
    expect(asciiBase64("é")).toBeNull();
    expect(asciiBase64("a\nb")).toBeNull();
  });
});

describe("connectableMcpUrl", () => {
  it("keeps a plain https address and drops a trailing slash", () => {
    expect(connectableMcpUrl(MCP)).toBe(MCP);
    expect(connectableMcpUrl(`${MCP}/`)).toBe(MCP);
    expect(connectableMcpUrl("https://mcp.academorix.com:443/mcp")).toBe(MCP);
  });

  it("refuses an address that could carry a credential or is not https", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "mcp.academorix.com/mcp",
      "http://mcp.academorix.com/mcp",
      `${MCP}?token=abc`,
      `${MCP}?`,
      `${MCP}#key`,
      "https://user:pw@mcp.academorix.com/mcp",
      "javascript:alert(1)",
      "ftp://mcp.academorix.com/mcp",
    ])
      expect(connectableMcpUrl(bad)).toBeNull();
  });

  it("allows http only for a loopback address when asked", () => {
    expect(connectableMcpUrl("http://localhost:4000/mcp")).toBeNull();
    expect(connectableMcpUrl("http://localhost:4000/mcp", { loopback: true })).toBe(
      "http://localhost:4000/mcp",
    );
    expect(connectableMcpUrl("http://evil.example/mcp", { loopback: true })).toBeNull();
  });
});

describe("aiConnectHostOptions", () => {
  it("offers Claude, ChatGPT, Cursor and Codex in that order, each with Copy address last", () => {
    const hosts = aiConnectHostOptions(MCP);
    expect(hosts.map((h) => h.host)).toEqual(["claude", "chatgpt", "cursor", "codex"]);
    for (const h of hosts) {
      expect(h.actions.length).toBeGreaterThanOrEqual(2);
      expect(h.actions.at(-1)).toEqual({ kind: "copy", value: MCP, format: "url" });
    }
  });

  it("opens Claude's and ChatGPT's connector settings over https", () => {
    const [claude, chatgpt] = aiConnectHostOptions(MCP);
    expect(claude?.actions[0]).toEqual({
      kind: "open",
      value: "https://claude.ai/settings/connectors",
      format: null,
    });
    expect(chatgpt?.actions[0]?.kind).toBe("open");
    expect(chatgpt?.actions[0]?.value.startsWith("https://chatgpt.com/")).toBe(true);
  });

  it("gives Cursor its install link with the address as the only setting", () => {
    const cursor = aiConnectHostOptions(MCP).find((h) => h.host === "cursor");
    const link = cursor?.actions[0]?.value ?? "";
    expect(link.startsWith("cursor://anysphere.cursor-deeplink/mcp/install?")).toBe(true);
    const params = new URL(link).searchParams;
    expect(params.get("name")).toBe("academorix");
    expect(params.get("config")).toBe(asciiBase64(JSON.stringify({ url: MCP })));
  });

  it("gives Codex the command that adds the server", () => {
    const codex = aiConnectHostOptions(MCP).find((h) => h.host === "codex");
    expect(codex?.actions[0]).toEqual({
      kind: "copy",
      value: `codex mcp add academorix --url ${MCP}`,
      format: "command",
    });
  });

  it("offers nothing for an address that is not connectable", () => {
    expect(aiConnectHostOptions(`${MCP}?api_key=x`)).toEqual([]);
    expect(aiConnectHostOptions(null)).toEqual([]);
  });

  it("knows its hosts", () => {
    expect(AI_CONNECT_HOSTS.every(isAiConnectHost)).toBe(true);
    expect(isAiConnectHost("gemini")).toBe(false);
    expect(isAiConnectHost(undefined)).toBe(false);
  });
});

describe("aiConnectVerdict", () => {
  it("shows every host when every gate says yes", () => {
    const v = aiConnectVerdict(OPEN);
    expect(v).toMatchObject({ show: true, mcpUrl: MCP });
    expect(v.show ? v.hosts.map((h) => h.host) : []).toEqual([...AI_CONNECT_HOSTS]);
  });

  it("hides every button at the first gate that says no, in order", () => {
    expect(aiConnectVerdict({ ...OPEN, serverOn: false, oauthOn: false })).toEqual({
      show: false,
      reason: "server_off",
    });
    expect(aiConnectVerdict({ ...OPEN, oauthOn: false })).toEqual({
      show: false,
      reason: "oauth_off",
    });
    expect(aiConnectVerdict({ ...OPEN, mcpOn: false })).toEqual({
      show: false,
      reason: "mcp_off",
    });
    expect(aiConnectVerdict({ ...OPEN, policyRefusal: "channel_off" })).toEqual({
      show: false,
      reason: "policy_channel_off",
    });
    expect(aiConnectVerdict({ ...OPEN, policyRefusal: "role_cannot_connect" })).toEqual({
      show: false,
      reason: "policy_role_cannot_connect",
    });
    expect(aiConnectVerdict({ ...OPEN, offeredScopes: 0 })).toEqual({
      show: false,
      reason: "nothing_to_share",
    });
    expect(aiConnectVerdict({ ...OPEN, mcpUrl: "http://mcp.academorix.com/mcp" })).toEqual({
      show: false,
      reason: "no_address",
    });
  });

  it("never puts a key, token, code or academy in a button", () => {
    for (const t of texts(OPEN)) {
      expect(t).not.toMatch(/token|api[_-]?key|secret|bearer|code=|tenant|academy=/i);
      expect(t).not.toMatch(/ten_|usr_|grt_/);
    }
  });
});
