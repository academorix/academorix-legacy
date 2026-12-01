import { describe, expect, it } from "vitest";

import {
  audienceMatches,
  canonicalResource,
  grantAcademyMatches,
  noTokenPassthrough,
  redirectUriAllowed,
  redirectUriRegistrable,
  tenantArgumentPaths,
  undeclaredArguments,
} from "../../modules/ai_consent/functions/security/deputy-rules";

/*
 * Threats CD and TI (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md). The OAuth server (ACA-2714), grants
 * v2 (ACA-2716) and the MCP module (ACA-2725, mcp/) build on these rules; mcp/server.ts applies the argument
 * rule today.
 */

const MCP = "https://mcp.academorix.com";

describe("resource URIs (RFC 8707 / RFC 9728)", () => {
  it("canonicalises scheme and host case, the default port and a trailing slash", () => {
    expect(canonicalResource("https://MCP.Academorix.com/")).toBe(MCP);
    expect(canonicalResource("https://mcp.academorix.com:443")).toBe(MCP);
    expect(canonicalResource("https://mcp.academorix.com/mcp/")).toBe(`${MCP}/mcp`);
  });

  it("refuses http, fragments, queries, user info and garbage", () => {
    for (const u of [
      "http://mcp.academorix.com",
      "https://mcp.academorix.com#x",
      "https://mcp.academorix.com/?a=1",
      "https://user:pw@mcp.academorix.com",
      "mcp.academorix.com",
      "",
    ])
      expect(canonicalResource(u), u).toBeNull();
  });

  it("allows http only on a loopback host, and only when asked", () => {
    expect(canonicalResource("http://localhost:4000/assistant/mcp")).toBeNull();
    expect(canonicalResource("http://localhost:4000/assistant/mcp", { loopback: true })).toBe(
      "http://localhost:4000/assistant/mcp",
    );
    expect(canonicalResource("http://example.com", { loopback: true })).toBeNull();
  });
});

describe("audience-bound tokens", () => {
  it("accepts exactly our resource, as a string or a one-entry list", () => {
    expect(audienceMatches(MCP, MCP)).toBe(true);
    expect(audienceMatches([`${MCP}/`], MCP)).toBe(true);
  });

  it("refuses another resource, several audiences, none, or a look-alike host", () => {
    for (const aud of [
      "https://api.academorix.com",
      [MCP, "https://evil.example"],
      [],
      undefined,
      null,
      "https://mcp.academorix.com.evil.example",
      "http://mcp.academorix.com",
    ])
      expect(audienceMatches(aud, MCP), JSON.stringify(aud) ?? "undefined").toBe(false);
  });
});

describe("no token passthrough", () => {
  const token = "eyJhbGciOi.inbound.token";
  it("passes an outbound call that carries none of the inbound token", () => {
    expect(
      noTokenPassthrough(token, {
        url: "https://scheduling.internal/bookings",
        headers: { authorization: "Bearer service-identity", "x-request-id": "1" },
        body: '{"sessionId":"evt_1"}',
      }),
    ).toBe(true);
  });

  it("fails when the token is in a header, a multi-value header, the URL or the body", () => {
    expect(noTokenPassthrough(token, { headers: { authorization: `Bearer ${token}` } })).toBe(
      false,
    );
    expect(noTokenPassthrough(token, { headers: { cookie: ["a=1", `t=${token}`] } })).toBe(false);
    expect(noTokenPassthrough(token, { url: `https://x.example/?access_token=${token}` })).toBe(
      false,
    );
    expect(noTokenPassthrough(token, { body: JSON.stringify({ token }) })).toBe(false);
  });
});

describe("exact redirect URIs", () => {
  const registered = [
    "https://claude.ai/api/mcp/auth_callback",
    "com.example.assistant:/oauth/callback",
    "http://127.0.0.1:33418/callback",
  ];

  it("accepts a registered URI byte for byte", () => {
    for (const r of registered) expect(redirectUriAllowed(registered, r), r).toBe(true);
  });

  it("refuses every near miss", () => {
    for (const p of [
      "https://claude.ai/api/mcp/auth_callback/",
      "https://claude.ai/api/mcp/auth_callback?x=1",
      "https://claude.ai/api/mcp/auth_callback#frag",
      "https://Claude.ai/api/mcp/auth_callback",
      "https://claude.ai/api/mcp/auth_callback/../../evil",
      "https://claude.ai/api/mcp/%2e%2e/evil",
      "https://claude.ai.evil.example/api/mcp/auth_callback",
      "https://user@claude.ai/api/mcp/auth_callback",
      "http://claude.ai/api/mcp/auth_callback",
      "http://127.0.0.1:33419/callback",
      "javascript:alert(1)",
      "data:text/html,hi",
      "",
    ])
      expect(redirectUriAllowed(registered, p), p).toBe(false);
  });

  it("a registration with a wildcard, a fragment, user info or a script scheme is refused", () => {
    for (const r of [
      "https://*.claude.ai/callback",
      "https://claude.ai/cb#x",
      "https://u:p@claude.ai/cb",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "http://example.com/cb",
      "https://claude.ai/ cb",
    ])
      expect(redirectUriRegistrable(r), r).toBe(false);
    // Even registered, such a URI never matches.
    expect(
      redirectUriAllowed(["https://*.claude.ai/callback"], "https://*.claude.ai/callback"),
    ).toBe(false);
  });

  it("only https, loopback http and reverse-domain private-use schemes register (RFC 8252 §7.1)", () => {
    for (const r of [
      "https://claude.ai/api/mcp/auth_callback",
      "http://127.0.0.1:33418/callback",
      "http://[::1]:33418/callback",
      "http://localhost:3000/cb",
      "com.example.app:/oauth/callback",
      "com.example.app://oauth/callback",
      "io.github.some-tool.desktop:/cb",
    ])
      expect(redirectUriRegistrable(r), r).toBe(true);
    for (const r of [
      "mailto:someone@example.com",
      "intent://cb#Intent;scheme=x;end",
      "intent:/cb",
      "ftp://example.com/cb",
      "ws://127.0.0.1:3000/cb",
      "wss://example.com/cb",
      "cursor://anysphere.cursor-mcp/oauth/callback",
      "myapp:/cb",
      "tel:+15550100",
      "sms:+15550100",
      "vbscript:msgbox(1)",
      "blob:https://example.com/uuid",
      "about:blank",
      "com..example:/cb",
      "com.example-:/cb",
      "com.-example:/cb",
      "web+app.example:/cb",
      "http://127.0.0.2/cb",
      "http://[::2]/cb",
      "http://localhost.evil.example/cb",
    ])
      expect(redirectUriRegistrable(r), r).toBe(false);
  });
});

describe("one academy per grant", () => {
  it("a grant counts only in the academy it was given for", () => {
    expect(grantAcademyMatches({ tenantId: "ten_A" }, "ten_A")).toBe(true);
    expect(grantAcademyMatches({ tenantId: "ten_A" }, "ten_B")).toBe(false);
    expect(grantAcademyMatches({ tenantId: "ten_A" }, null)).toBe(false);
    expect(grantAcademyMatches(null, "ten_A")).toBe(false);
    expect(grantAcademyMatches({ tenantId: "" }, "")).toBe(false);
  });
});

describe("tenant and scope never come from a tool argument (AGENTS.md rule 10)", () => {
  it("finds tenant, academy and scope keys at any depth, in any spelling", () => {
    expect(
      tenantArgumentPaths({
        tenant_id: "ten_B",
        filter: { academyId: "x", rows: [{ "X-Tenant-Hint": "b" }] },
        scopePath: "/a/b",
        sessionId: "evt_1",
      }),
    ).toEqual(["tenant_id", "filter.academyId", "filter.rows[].X-Tenant-Hint", "scopePath"]);
    expect(
      tenantArgumentPaths({
        scope: "node_root",
        scopeId: "node_a",
        scope_node_id: "node_b",
        activeScopeId: "node_c",
        organisationId: "org_B",
        Organisation: "org-b",
        orgSlug: "org-b",
        tenantSlug: "academy-b",
      }),
    ).toEqual([
      "scope",
      "scopeId",
      "scope_node_id",
      "activeScopeId",
      "organisationId",
      "Organisation",
      "orgSlug",
      "tenantSlug",
    ]);
    expect(tenantArgumentPaths({ sessionId: "evt_1", athleteId: "ath_1" })).toEqual([]);
    // Look-alikes a tool may take stay out.
    expect(
      tenantArgumentPaths({ scoped: true, scopes: ["billing.read"], orgChart: 1, sessionId: "e" }),
    ).toEqual([]);
    expect(tenantArgumentPaths("tenantId")).toEqual([]);
  });

  it("an argument the schema doesn't declare is reported, and a tenant key even when declared", () => {
    const schema = { properties: { sessionId: {}, athleteId: {}, tenantId: {} } };
    expect(undeclaredArguments(schema, { sessionId: "evt_1", athleteId: "ath_1" })).toEqual([]);
    expect(undeclaredArguments(schema, { sessionId: "evt_1", extra: 1 })).toEqual(["extra"]);
    expect(undeclaredArguments(schema, { tenantId: "ten_B" })).toEqual(["tenantId"]);
    expect(undeclaredArguments({}, { a: 1 })).toEqual(["a"]);
  });
});
