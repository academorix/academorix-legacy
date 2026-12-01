import { describe, expect, it } from "vitest";

import { noTokenPassthrough } from "../../modules/ai_consent/functions/security/deputy-rules";
import {
  bearerChallenge,
  bearerToken,
  credentialInQuery,
  MCP_SERVER_ON,
  mcpServerOn,
  metadataUrl,
  originAllowed,
  protectedResourceMetadata,
  resourceForHost,
} from "../../modules/ai_consent/functions/mcp/resource";

/*
 * ACA-2725 done-when: the MCP server publishes RFC 9728 protected-resource metadata and a
 * WWW-Authenticate challenge, and accepts only bearer tokens for its own resource (threat CD).
 */

const RESOURCES = ["https://mcp.academorix.com/mcp", "https://api.academorix.com/mcp"];

describe("production stays dark", () => {
  it("answers in local runs, tests and staging only", () => {
    expect(MCP_SERVER_ON.production).toBe(false);
    expect(mcpServerOn({ name: "production" })).toBe(false);
    expect(mcpServerOn({ name: "staging" })).toBe(true);
    expect(mcpServerOn({ name: "test" })).toBe(true);
  });
});

describe("the resource a request arrived at", () => {
  it("is the configured resource for the request's host, else the primary one", () => {
    expect(resourceForHost(RESOURCES, "mcp.academorix.com")).toBe("https://mcp.academorix.com/mcp");
    expect(resourceForHost(RESOURCES, "API.Academorix.com")).toBe("https://api.academorix.com/mcp");
    expect(resourceForHost(RESOURCES, undefined)).toBe("https://mcp.academorix.com/mcp");
  });

  it("never becomes a host we don't serve, whatever the Host header says", () => {
    for (const host of ["evil.example", "mcp.academorix.com.evil.example", "localhost:4000"])
      expect(resourceForHost(RESOURCES, host)).toBe("https://mcp.academorix.com/mcp");
  });

  it("is http only on loopback in local runs and tests", () => {
    expect(resourceForHost(["http://127.0.0.1:4000/mcp"], "127.0.0.1:4000")).toBeNull();
    expect(
      resourceForHost(["http://127.0.0.1:4000/mcp"], "127.0.0.1:4000", { loopback: true }),
    ).toBe("http://127.0.0.1:4000/mcp");
  });
});

describe("RFC 9728 protected-resource metadata", () => {
  it("lives at the well-known path with the resource's path appended", () => {
    expect(metadataUrl("https://mcp.academorix.com/mcp")).toBe(
      "https://mcp.academorix.com/.well-known/oauth-protected-resource/mcp",
    );
    expect(metadataUrl("https://mcp.academorix.com/")).toBe(
      "https://mcp.academorix.com/.well-known/oauth-protected-resource",
    );
  });

  it("names the resource, the authorization server, the scopes and header tokens only", () => {
    expect(
      protectedResourceMetadata({
        resource: "https://mcp.academorix.com/mcp",
        issuer: "https://auth.academorix.com",
        scopes: ["billing.read", "bookings.with_confirmation"],
      }),
    ).toEqual({
      resource: "https://mcp.academorix.com/mcp",
      authorization_servers: ["https://auth.academorix.com"],
      scopes_supported: ["billing.read", "bookings.with_confirmation"],
      bearer_methods_supported: ["header"],
      resource_name: "Academorix",
    });
  });
});

describe("the WWW-Authenticate challenge", () => {
  it("names the metadata and every scope when no token was sent", () => {
    expect(
      bearerChallenge({
        resource: "https://mcp.academorix.com/mcp",
        scopes: ["billing.read", "bookings.with_confirmation"],
      }),
    ).toBe(
      'Bearer resource_metadata="https://mcp.academorix.com/.well-known/oauth-protected-resource/mcp", scope="billing.read bookings.with_confirmation"',
    );
  });

  it("says why a token was refused, and the scope a step-up needs", () => {
    const v = bearerChallenge({
      resource: "https://mcp.academorix.com/mcp",
      error: "insufficient_scope",
      description: "Connect again",
      scopes: ["bookings.with_confirmation"],
    });
    expect(v).toContain('error="insufficient_scope"');
    expect(v).toContain('scope="bookings.with_confirmation"');
    expect(v).toContain('error_description="Connect again"');
  });

  it("never lets a value break out of its quotes", () => {
    const v = bearerChallenge({
      resource: "https://mcp.academorix.com/mcp",
      error: "invalid_token",
      description: 'bad", error="none\r\nSet-Cookie: x=1',
    });
    expect(v).not.toMatch(/[\r\n]/);
    expect(v.match(/"/g)?.length).toBe(6);
  });
});

describe("bearer tokens, in the Authorization header only", () => {
  it("reads one Bearer token", () => {
    expect(bearerToken("Bearer abc.def-ghi_jkl~")).toBe("abc.def-ghi_jkl~");
    expect(bearerToken("bearer abc")).toBe("abc");
    expect(bearerToken(undefined)).toBeNull();
    expect(bearerToken("")).toBeNull();
  });

  it("refuses another scheme, two values, spaces, odd characters and oversized tokens", () => {
    for (const h of ["Basic dXNlcjpwYXNz", "Bearer a b", "Bearer", "Bearer a,b", "Token abc"])
      expect(bearerToken(h), h).toBe("malformed");
    expect(bearerToken(["Bearer a", "Bearer b"])).toBe("malformed");
    expect(bearerToken(`Bearer ${"a".repeat(5000)}`)).toBe("malformed");
  });

  it("refuses a credential in the query string", () => {
    expect(credentialInQuery("/mcp?access_token=abc")).toBe(true);
    expect(credentialInQuery("/mcp?token=abc")).toBe(true);
    expect(credentialInQuery("/mcp")).toBe(false);
    expect(credentialInQuery("/mcp?x=1")).toBe(false);
  });
});

describe("Origin (DNS rebinding)", () => {
  it("accepts no Origin and an https origin", () => {
    expect(originAllowed(undefined)).toBe(true);
    expect(originAllowed("https://claude.ai")).toBe(true);
  });

  it("refuses null, http (except loopback in local runs), paths and garbage", () => {
    for (const o of ["null", "http://evil.example", "https://a.example/path", "not a url", ""])
      expect(originAllowed(o), o).toBe(false);
    expect(originAllowed("http://localhost:6274")).toBe(false);
    expect(originAllowed("http://localhost:6274", { loopback: true })).toBe(true);
    expect(originAllowed(["https://a.example", "https://b.example"])).toBe(false);
  });
});

describe("no token passthrough (threat CD)", () => {
  it("the challenge and the metadata never carry the client's token", () => {
    const token = "fake-access-token.not-a-real.sig";
    const challenge = bearerChallenge({
      resource: "https://mcp.academorix.com/mcp",
      error: "invalid_token",
      description: "The access token is not valid.",
    });
    const meta = JSON.stringify(
      protectedResourceMetadata({
        resource: "https://mcp.academorix.com/mcp",
        issuer: "https://auth.academorix.com",
        scopes: ["billing.read"],
      }),
    );
    expect(
      noTokenPassthrough(token, { headers: { "www-authenticate": challenge }, body: meta }),
    ).toBe(true);
  });
});
