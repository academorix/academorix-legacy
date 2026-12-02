import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  OAUTH_AUTHORIZE_NEXT,
  confirmBeforeAllow,
  followableRedirect,
  keptScopes,
  oauthAuthorizePath,
  oauthConnectPending,
  oauthErrorView,
  oauthLifetime,
  oauthSignInPath,
  ssoStartTarget,
} from "../oauth-authorize";

/* The consent page's routing helpers (ACA-2714). The server checks the request itself. */

const REQ =
  "?response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fclient.json&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&code_challenge=abc&code_challenge_method=S256&state=s1&scope=billing.read";

describe("routing a signed-out person through sign-in and back", () => {
  it("comes back to this exact request", () => {
    const back = oauthAuthorizePath(REQ);
    assert.equal(back, `/oauth/authorize${REQ}`);
    assert.equal(
      oauthSignInPath(REQ),
      `/sign-in?next=${encodeURIComponent(`/oauth/authorize${REQ}`)}`,
    );
    assert.ok(back !== null && OAUTH_AUTHORIZE_NEXT.test(back));
  });

  it("refuses an empty request and anything that is not URL characters", () => {
    assert.equal(oauthAuthorizePath(""), null);
    assert.equal(oauthAuthorizePath("?a=b c"), null);
    assert.equal(oauthAuthorizePath("?a=b#frag"), null);
    assert.equal(oauthAuthorizePath("?a=b\\c"), null);
    assert.equal(oauthAuthorizePath(`?${"a".repeat(4001)}`), null);
  });

  it("sign-in's next accepts only this page's own path with a query", () => {
    assert.equal(OAUTH_AUTHORIZE_NEXT.test("/oauth/authorize?x=1"), true);
    assert.equal(OAUTH_AUTHORIZE_NEXT.test("//evil.example/oauth/authorize?x=1"), false);
    assert.equal(OAUTH_AUTHORIZE_NEXT.test("/oauth/authorizex?x=1"), false);
  });

  it("a sign-in on its way to the consent page is recognised by its next", () => {
    assert.equal(
      oauthConnectPending(`?next=${encodeURIComponent(`/oauth/authorize${REQ}`)}`),
      true,
    );
    assert.equal(oauthConnectPending("?next=%2Fteams"), false);
  });
});

describe("what the page shows", () => {
  it("explains the server's refusals in its own words", () => {
    assert.equal(oauthErrorView("identity_oauth_redirect_mismatch"), "invalid");
    assert.equal(oauthErrorView("identity_oauth_invalid_client"), "invalid");
    assert.equal(oauthErrorView("identity_oauth_browser_only"), "invalid");
    assert.equal(oauthErrorView("identity_oauth_client_unreachable"), "unreachable");
    assert.equal(oauthErrorView("identity_oauth_region_unknown"), "region");
    assert.equal(oauthErrorView(null), "failed");
  });

  it("keeps every offered scope unless the person switched it off, in the server's order", () => {
    assert.deepEqual(keptScopes(["billing.read", "bookings.with_confirmation"], new Set()), [
      "billing.read",
      "bookings.with_confirmation",
    ]);
    assert.deepEqual(
      keptScopes(["billing.read", "bookings.with_confirmation"], new Set(["billing.read"])),
      ["bookings.with_confirmation"],
    );
  });

  it("follows only a redirect a browser may open for an app", () => {
    assert.equal(followableRedirect("https://claude.ai/cb?code=x"), "https://claude.ai/cb?code=x");
    assert.equal(
      followableRedirect("http://127.0.0.1:3000/cb?code=x"),
      "http://127.0.0.1:3000/cb?code=x",
    );
    assert.equal(
      followableRedirect("cursor://anysphere.cursor-mcp/oauth/callback?code=x"),
      "cursor://anysphere.cursor-mcp/oauth/callback?code=x",
    );
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "http://evil.example/cb",
      "not a url",
      null,
    ])
      assert.equal(followableRedirect(bad), null);
  });
});

describe("SSO-aware connections and step-up (ACA-2715)", () => {
  it("asks 'Confirm it's you' before Allow only when the server says so for the scopes kept", () => {
    const writes: { needed: "writes" } = { needed: "writes" };
    assert.equal(confirmBeforeAllow(null, ["family.book"], ["family.book"]), false);
    assert.equal(confirmBeforeAllow({ needed: "never" }, ["family.book"], ["family.book"]), false);
    assert.equal(confirmBeforeAllow(writes, ["family.book"], ["family.read"]), false);
    assert.equal(confirmBeforeAllow(writes, ["family.book"], ["family.read", "family.book"]), true);
    assert.equal(confirmBeforeAllow({ needed: "always" }, [], ["family.read"]), true);
  });

  it("says hours under two days and days after", () => {
    assert.deepEqual(oauthLifetime({ expiresInDays: 1, expiresInHours: 12 }), {
      unit: "hours",
      count: 12,
    });
    assert.deepEqual(oauthLifetime({ expiresInDays: 90, expiresInHours: 2160 }), {
      unit: "days",
      count: 90,
    });
    assert.deepEqual(oauthLifetime({ expiresInDays: 2, expiresInHours: 48 }), {
      unit: "days",
      count: 2,
    });
  });

  it("opens the provider only at an https address (loopback http for local runs)", () => {
    const start =
      "https://api.academorix.com/public/sso/start?connection=sso_1&return=auth.academorix.com";
    assert.equal(ssoStartTarget(start), start);
    assert.equal(
      ssoStartTarget("http://localhost:4000/public/sso/start"),
      "http://localhost:4000/public/sso/start",
    );
    assert.equal(ssoStartTarget("http://evil.example/start"), null);
    assert.equal(ssoStartTarget("javascript:alert(1)"), null);
    assert.equal(ssoStartTarget(null), null);
    assert.equal(ssoStartTarget("not a url"), null);
  });
});
