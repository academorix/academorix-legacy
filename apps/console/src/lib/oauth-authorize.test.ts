import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  OAUTH_AUTHORIZE_NEXT,
  followableRedirect,
  keptScopes,
  oauthAuthorizePath,
  oauthConnectPending,
  oauthErrorView,
  oauthSignInPath,
} from "./oauth-authorize";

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
