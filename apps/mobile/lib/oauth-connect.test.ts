import { describe, expect, it } from "vitest";

import {
  connectedApps,
  followableRedirect,
  keptScopes,
  oauthConnectPathOf,
  oauthErrorView,
  requestQueryOf,
  scopeLabelKey,
} from "./oauth-connect";

const QUERY =
  "response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fclient.json&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&code_challenge=abc&code_challenge_method=S256&state=xyz&scope=billing.read";

describe("oauthConnectPathOf: the authorization link opens the consent sheet with the request as it came", () => {
  it("the https universal link (full URL or path) → the sheet, the query carried in one parameter", () => {
    const want = `/ai/connect?request=${encodeURIComponent(QUERY)}`;
    expect(oauthConnectPathOf(`https://auth.academorix.com/oauth/authorize?${QUERY}`)).toBe(want);
    expect(oauthConnectPathOf(`/oauth/authorize?${QUERY}`)).toBe(want);
    expect(oauthConnectPathOf(`oauth/authorize?${QUERY}`)).toBe(want);
  });

  it("the app's own scheme opens the same sheet", () =>
    expect(oauthConnectPathOf(`academorix://oauth/authorize?${QUERY}`)).toBe(
      `/ai/connect?request=${encodeURIComponent(QUERY)}`,
    ));

  it("the request round-trips byte for byte through the route parameter", () => {
    const path = oauthConnectPathOf(`/oauth/authorize?${QUERY}`) ?? "";
    const param = new URLSearchParams(path.split("?")[1]).get("request");
    expect(requestQueryOf(param)).toBe(QUERY);
  });

  it("a fragment is dropped; a link with no usable request still opens the sheet (it says not valid)", () => {
    expect(oauthConnectPathOf(`/oauth/authorize?${QUERY}#frag`)).toBe(
      `/ai/connect?request=${encodeURIComponent(QUERY)}`,
    );
    expect(oauthConnectPathOf("/oauth/authorize")).toBe("/ai/connect?request=");
    expect(oauthConnectPathOf("/oauth/authorize?a b")).toBe("/ai/connect?request=");
  });

  it("every other link passes by (null)", () => {
    for (const other of [
      "/s/abc",
      "/auth/magic?token=x",
      "/oauth/authorized?x=1",
      "/x/oauth/authorize?x=1",
      "https://academorix.com/join/abc",
    ])
      expect(oauthConnectPathOf(other)).toBeNull();
  });
});

describe("requestQueryOf", () => {
  it("keeps URL characters only, without the leading ?", () => {
    expect(requestQueryOf(`?${QUERY}`)).toBe(QUERY);
    expect(requestQueryOf(QUERY)).toBe(QUERY);
  });

  it("refuses empty, spaces, backslashes, fragments and over 4,000 characters", () => {
    expect(requestQueryOf("")).toBeNull();
    expect(requestQueryOf(undefined)).toBeNull();
    expect(requestQueryOf("a=1 2")).toBeNull();
    expect(requestQueryOf("a=\\x")).toBeNull();
    expect(requestQueryOf("a=1#b")).toBeNull();
    expect(requestQueryOf(`a=${"x".repeat(4000)}`)).toBeNull();
  });
});

describe("oauthErrorView", () => {
  it("a link the server refuses is not valid (never retried, never sent back)", () => {
    for (const code of [
      "identity_oauth_invalid_client",
      "identity_oauth_invalid_request",
      "identity_oauth_redirect_mismatch",
      "identity_oauth_browser_only",
      "identity_not_available_from_this_page",
      "identity_oauth_not_found",
    ])
      expect(oauthErrorView(code)).toBe("invalid");
  });

  it("unreachable, region, anything else failed", () => {
    expect(oauthErrorView("identity_oauth_client_unreachable")).toBe("unreachable");
    expect(oauthErrorView("identity_oauth_region_unknown")).toBe("region");
    expect(oauthErrorView(null)).toBe("failed");
    expect(oauthErrorView("something_else")).toBe("failed");
  });
});

describe("keptScopes", () => {
  it("every offered scope starts on; switched-off ones drop out, the server's order kept", () => {
    const offered = ["billing.read", "bookings.with_confirmation"];
    expect(keptScopes(offered, new Set())).toEqual(offered);
    expect(keptScopes(offered, new Set(["billing.read"]))).toEqual(["bookings.with_confirmation"]);
    expect(keptScopes(offered, new Set(offered))).toEqual([]);
  });
});

describe("followableRedirect: the phone opens only what an app is sent back to", () => {
  it("https, an app's own scheme and a loopback http open", () => {
    expect(followableRedirect("https://claude.ai/api/mcp/auth_callback?code=c&state=s")).toBe(
      "https://claude.ai/api/mcp/auth_callback?code=c&state=s",
    );
    expect(followableRedirect("com.example.app:/callback?code=c")).toBe(
      "com.example.app:/callback?code=c",
    );
    expect(followableRedirect("http://127.0.0.1:33418/callback?code=c")).toBe(
      "http://127.0.0.1:33418/callback?code=c",
    );
  });

  it("script, data, file, content and plain http elsewhere never open; nothing or junk is null", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "content://x/y",
      "http://evil.example/cb",
      "not a url",
      "",
      null,
      undefined,
    ])
      expect(followableRedirect(bad)).toBeNull();
  });
});

describe("connectedApps: OAuth grants and pasted-token grants in one list", () => {
  const oauth = [
    {
      id: "oag_1",
      client: { name: "Claude", domain: "claude.ai" },
      academy: { id: "ten_a", name: "Falcons" },
      scopes: ["billing.read"],
      createdAt: "2026-11-20T10:00:00.000Z",
      expiresAt: "2027-02-18T10:00:00.000Z",
      lastUsedAt: null,
    },
    {
      id: "oag_2",
      client: null,
      academy: { id: "ten_b", name: null },
      scopes: ["billing.read"],
      createdAt: "2026-11-01T10:00:00.000Z",
      expiresAt: "2027-01-30T10:00:00.000Z",
      lastUsedAt: "2026-11-02T10:00:00.000Z",
    },
  ];
  const tokens = [
    {
      id: "acg_1",
      clientName: "ChatGPT",
      scopes: ["billing.read", "bookings.with_confirmation"],
      createdAt: "2026-11-10T10:00:00.000Z",
      expiresAt: "2027-02-08T10:00:00.000Z",
      lastUsedAt: null,
    },
  ];

  it("newest first, each with the kind that decides its revoke", () => {
    expect(connectedApps(oauth, tokens).map((a) => [a.kind, a.id])).toEqual([
      ["oauth", "oag_1"],
      ["token", "acg_1"],
      ["oauth", "oag_2"],
    ]);
  });

  it("an OAuth row carries its address and academy; a token row has neither", () => {
    const [claude, chatgpt, gone] = connectedApps(oauth, tokens);
    expect(claude).toMatchObject({ name: "Claude", domain: "claude.ai", academy: "Falcons" });
    expect(chatgpt).toMatchObject({ name: "ChatGPT", domain: null, academy: null });
    // A client the server no longer knows still lists (and can be revoked).
    expect(gone).toMatchObject({ name: null, domain: null, academy: null });
  });

  it("nothing connected is an empty list", () => expect(connectedApps([], [])).toEqual([]));
});

describe("scopeLabelKey", () => {
  it("names the two scopes the server offers today; an unknown one has no key yet", () => {
    expect(scopeLabelKey("billing.read")).toBe("mobile.ai.connectors.scope.billing.read");
    expect(scopeLabelKey("bookings.with_confirmation")).toBe(
      "mobile.ai.connectors.scope.bookings.with_confirmation",
    );
    expect(scopeLabelKey("billing.pay")).toBeNull();
  });
});
