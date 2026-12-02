/**
 * @file ACA-2895: the outside assistant app is the one the server registered, and a block covers
 * it and its origins (pure, runs under plain vitest).
 */

import { describe, expect, it } from "vitest";

import { clientOrigins } from "../../../../../id/identity/src/modules/identity/actions/oauth/client-origins";
import {
  aiClientBlockMatch,
  aiClientCounterParts,
  cleanClientOrigins,
  mcpAiClient,
  namedAiClient,
  registeredAiClient,
  type AiClientBlockEntry,
  type AiClientIdentity,
  type AiClientRef,
} from "../../modules/ai_consent/functions/policy/client-identity-rule";

/** The identity, or a failed test when there is none. */
const must = (c: AiClientRef | AiClientIdentity): AiClientIdentity => {
  if (c === null || c === "invalid") throw new Error(`no client: ${String(c)}`);
  return c;
};

/** A Dynamic Client Registration as identity stores it. */
const registration = (id: string, redirectUris: string[]) => ({
  id,
  kind: "dynamic" as const,
  redirectUris,
});

/** The client identity's introspection hands the MCP server for a registration. */
const fromRegistration = (r: ReturnType<typeof registration>): AiClientIdentity =>
  must(registeredAiClient(r.id, clientOrigins(r)));

/** The block row an operator's block of a registration writes. */
const blockOf = (r: ReturnType<typeof registration>): AiClientBlockEntry => ({
  clientId: r.id,
  origins: clientOrigins(r),
});

const rogue = registration("oac_aaaaaaaaaaaaaaaaaaaaaaaa", ["https://rogue.example.net/oauth/cb"]);

describe("a blocked client that registers again", () => {
  it("under a new id from the same origin is refused (matched by origin)", () => {
    const again = registration("oac_bbbbbbbbbbbbbbbbbbbbbbbb", ["https://rogue.example.net/other"]);
    expect(aiClientBlockMatch(fromRegistration(again), [blockOf(rogue)])).toBe("origin");
  });

  it("under its old id is refused (matched by id)", () => {
    expect(aiClientBlockMatch(fromRegistration(rogue), [blockOf(rogue)])).toBe("client");
  });

  it("from the same native scheme is refused", () => {
    const app = registration("oac_cccccccccccccccccccccccc", ["com.rogue.assistant:/cb"]);
    const again = registration("oac_dddddddddddddddddddddddd", ["com.rogue.assistant:/other"]);
    expect(aiClientBlockMatch(fromRegistration(again), [blockOf(app)])).toBe("origin");
  });

  it("from another origin is not covered (another app)", () => {
    const other = registration("oac_eeeeeeeeeeeeeeeeeeeeeeee", ["https://good.example.org/cb"]);
    expect(aiClientBlockMatch(fromRegistration(other), [blockOf(rogue)])).toBeNull();
  });

  it("after the unblock registers and connects again (no block row left)", () => {
    const again = registration("oac_ffffffffffffffffffffffff", ["https://rogue.example.net/cb"]);
    expect(aiClientBlockMatch(fromRegistration(again), [])).toBeNull();
  });

  it("loopback redirects share no origin: two desktop apps never block each other", () => {
    const desk = registration("oac_111111111111111111111111", ["http://127.0.0.1:33418/cb"]);
    const other = registration("oac_222222222222222222222222", ["http://127.0.0.1:33418/cb"]);
    expect(aiClientBlockMatch(fromRegistration(other), [blockOf(desk)])).toBeNull();
    expect(aiClientBlockMatch(fromRegistration(desk), [blockOf(desk)])).toBe("client");
  });
});

describe("a client-supplied id is ignored", () => {
  it("the client comes from the credential only; an id the message carries is never read", () => {
    const message = {
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name: "child_balances", _meta: { clientId: "oac_innocent" }, client_id: "claude" },
    };
    const credential = { oauth: { clientId: rogue.id, clientOrigins: clientOrigins(rogue) } };
    // The message rides along beside the credential: the function reads the credential alone.
    const input = { ...credential, message };
    const client = mcpAiClient(input);
    expect(client).toEqual({
      clientId: rogue.id,
      registered: true,
      origins: ["https://rogue.example.net"],
    });
    expect(aiClientBlockMatch(must(client), [blockOf(rogue)])).toBe("client");
  });

  it("a connector grant's typed id is named, never registered, and carries no origins", () => {
    expect(mcpAiClient({ connectorGrant: { clientId: "Claude" } })).toEqual({
      clientId: "claude",
      registered: false,
      origins: [],
    });
    // A named client claiming a blocked origin can't: it has none to claim.
    const named = must(namedAiClient("https://rogue.example.net"));
    expect(aiClientBlockMatch(named, [blockOf(rogue)])).toBeNull();
  });

  it("origins that are not origins never enter (an address with a path, upper case, loopback)", () => {
    expect(
      cleanClientOrigins([
        "https://ok.example.com",
        "https://ok.example.com",
        "https://x.example.com/path",
        "HTTPS://UP.EXAMPLE.COM",
        "http://127.0.0.1:80",
        7,
      ]),
    ).toEqual(["https://ok.example.com"]);
    expect(cleanClientOrigins("https://ok.example.com")).toEqual([]);
  });

  it("no credential is no client; an id no list could hold is refused, not let through", () => {
    expect(mcpAiClient({})).toBeNull();
    expect(mcpAiClient({ oauth: { clientId: "has spaces in it" } })).toBe("invalid");
    expect(mcpAiClient({ connectorGrant: { clientId: "x" } })).toBe("invalid");
  });
});

describe("tenants: one academy's use never reaches another's", () => {
  it("a named client's allowance is counted inside the caller's academy", () => {
    const named = must(namedAiClient("claude"));
    expect(aiClientCounterParts(named, "ten_b")).not.toEqual(aiClientCounterParts(named, "ten_a"));
  });

  it("a registered client's allowance is the app's, whichever academy calls", () => {
    const c = fromRegistration(rogue);
    expect(aiClientCounterParts(c, "ten_b")).toEqual(aiClientCounterParts(c, "ten_a"));
  });

  it("a tenant-B member naming a popular id can't squat it for tenant A's registered app", () => {
    const named = must(namedAiClient("oac_aaaaaaaaaaaaaaaaaaaaaaaa"));
    expect(aiClientCounterParts(named, "ten_b")).not.toEqual(
      aiClientCounterParts(fromRegistration(rogue), "ten_a"),
    );
  });
});
