/**
 * @file ACA-2895: the origins a registered client answers from (pure, runs under plain vitest).
 */

import { describe, expect, it } from "vitest";

import {
  MAX_CLIENT_ORIGINS,
  clientOrigins,
  isClientOrigin,
  originOfAddress,
} from "../../actions/oauth/client-origins";

const dynamic = (redirectUris: string[], id = "oac_0123456789abcdef01234567") => ({
  id,
  kind: "dynamic" as const,
  redirectUris,
});

describe("originOfAddress", () => {
  it("an https redirect answers its scheme and host, lower case, without the path", () => {
    expect(originOfAddress("https://Claude.AI/api/mcp/auth_callback")).toBe("https://claude.ai");
    expect(originOfAddress("https://app.example.com:8443/cb")).toBe("https://app.example.com:8443");
    expect(originOfAddress("https://app.example.com:443/cb")).toBe("https://app.example.com");
  });

  it("a native app's reverse-domain scheme is its origin", () => {
    expect(originOfAddress("com.example.assistant:/oauth/callback")).toBe("com.example.assistant:");
  });

  it("loopback names no app and is never an origin", () => {
    expect(originOfAddress("http://127.0.0.1:33418/callback")).toBeNull();
    expect(originOfAddress("http://localhost:6274/oauth/callback")).toBeNull();
    expect(originOfAddress("http://[::1]:8080/cb")).toBeNull();
  });

  it("an address this server would never register is no origin", () => {
    expect(originOfAddress("http://evil.example/cb")).toBeNull();
    expect(originOfAddress("cursor://anysphere/cb")).toBeNull();
    expect(originOfAddress("https://user:pw@example.com/cb")).toBeNull();
    expect(originOfAddress("https://*.example.com/cb")).toBeNull();
    expect(originOfAddress("")).toBeNull();
  });
});

describe("clientOrigins", () => {
  it("every redirect origin once, sorted, loopback left out", () => {
    expect(
      clientOrigins(
        dynamic([
          "https://b.example.com/cb",
          "https://a.example.com/one",
          "https://a.example.com/two",
          "http://127.0.0.1:1234/cb",
          "com.example.app:/cb",
        ]),
      ),
    ).toEqual(["com.example.app:", "https://a.example.com", "https://b.example.com"]);
  });

  it("a metadata document client also answers from the document's origin", () => {
    expect(
      clientOrigins({
        id: "https://assistant.example.org/oauth/client.json",
        kind: "metadata_document",
        redirectUris: ["http://localhost:3000/cb"],
      }),
    ).toEqual(["https://assistant.example.org"]);
  });

  it("a loopback-only desktop client has no origin (covered by its id alone)", () => {
    expect(clientOrigins(dynamic(["http://127.0.0.1:33418/callback"]))).toEqual([]);
  });

  it("the id a client was given never changes its origins: a new registration from the same place has the same ones", () => {
    const first = clientOrigins(
      dynamic(["https://rogue.example.net/cb"], "oac_aaaaaaaaaaaaaaaaaaaaaaaa"),
    );
    const again = clientOrigins(
      dynamic(["https://rogue.example.net/other-path"], "oac_bbbbbbbbbbbbbbbbbbbbbbbb"),
    );
    expect(again).toEqual(first);
  });

  it("keeps at most the cap", () => {
    const many = Array.from(
      { length: 20 },
      (_, i) => `https://h${String(i).padStart(2, "0")}.example.com/cb`,
    );
    expect(clientOrigins(dynamic(many))).toHaveLength(MAX_CLIENT_ORIGINS);
  });
});

describe("isClientOrigin", () => {
  it("takes what clientOrigins writes and nothing else", () => {
    for (const o of ["https://claude.ai", "https://app.example.com:8443", "com.example.app:"])
      expect(isClientOrigin(o)).toBe(true);
    for (const o of [
      "https://Claude.ai",
      "https://claude.ai/path",
      "http://claude.ai",
      "http://127.0.0.1:80",
      "cursor:",
      "claude",
      "",
      42,
      null,
    ])
      expect(isClientOrigin(o)).toBe(false);
  });
});
