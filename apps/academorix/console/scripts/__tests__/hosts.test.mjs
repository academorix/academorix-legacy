#!/usr/bin/env node
/* Row 20.37, ADR 0014 §1: the console Worker's production host map. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  afterSignInOrigin,
  appHostRedirect,
  assetCachePolicy,
  hostRedirect,
  nothingHerePage,
  referrerPolicyFor,
  RESERVED_LABEL_PATTERNS,
  RESERVED_LABELS,
  reservedHost,
  slugMoveRedirect,
  shareImageUrl,
  slugMoveUrl,
  stripeConnectReturn,
  workspaceLabel,
} from "../../src/worker/hosts.ts";

const at = (u) => hostRedirect(new URL(u));

test("the retired app. moves permanently to console., keeping path and query (owner 25 Nov)", () => {
  for (const [from, to] of [
    ["https://app.academorix.com/teams?x=1", "https://console.academorix.com/teams?x=1"],
    ["https://app.academorix.com/", "https://console.academorix.com/"],
    [
      "https://APP.academorix.com/sign-in?next=%2Fteams",
      "https://console.academorix.com/sign-in?next=%2Fteams",
    ],
    ["https://app.academorix.com/assets/a.js", "https://console.academorix.com/assets/a.js"],
    [
      "https://app.academorix.com/stripe/connect/return?code=c",
      "https://console.academorix.com/stripe/connect/return?code=c",
    ],
  ]) {
    assert.deepEqual(at(from), { status: 301, location: to }, from);
    assert.deepEqual(appHostRedirect(new URL(from)), { status: 301, location: to }, from);
  }
  // Only app. itself: no other host is touched by the early branch.
  for (const u of [
    "https://console.academorix.com/teams",
    "https://kouta.academorix.com/teams",
    "https://app.academorix.com.evil.example/teams",
    "https://staging.console.academorix.com/",
  ])
    assert.equal(appHostRedirect(new URL(u)), null, u);
  assert.equal(appHostRedirect(new URL("https://app.academorix.com/x"), ""), null);
});

test("console. is served with no redirect (no loop with app.)", () => {
  for (const u of [
    "https://console.academorix.com/",
    "https://console.academorix.com/teams?x=1",
    "https://console.academorix.com/assets/a.js",
    "https://console.academorix.com/settings/pay",
  ])
    assert.equal(at(u), null, u);
  // Following app.'s answer lands on a page that is served, not moved again.
  const hop = at("https://app.academorix.com/teams?x=1");
  assert.equal(at(hop.location), null);
});

test("auth. serves sign-in screens only", () => {
  assert.equal(at("https://auth.academorix.com/sign-in"), null);
  assert.equal(at("https://auth.academorix.com/reset-password?token=t"), null);
  // A realm's single sign-on comes back to the sign-in host (ADR 0056), never moved to console.
  assert.equal(at("https://auth.academorix.com/sso/complete"), null);
  // A chat linking to the Assistant lands on the sign-in host and stays there (ACA-2718); the
  // token is in the fragment, which a browser keeps across the redirect from any other host.
  assert.equal(at("https://auth.academorix.com/link/chat"), null);
  assert.deepEqual(at("https://console.academorix.com/link/chat"), {
    status: 302,
    location: "https://auth.academorix.com/link/chat",
  });
  // The Oversight invitation (ACA-2998 F22): the emailed link and the Oversight Worker's hand-off land
  // on the sign-in host and stay there; the token is in the fragment.
  // The person's own account (ACA-2852): on the sign-in host, and stays there; the other hosts move to it.
  assert.equal(at("https://auth.academorix.com/account"), null);
  assert.deepEqual(at("https://console.academorix.com/account"), {
    status: 302,
    location: "https://auth.academorix.com/account",
  });
  assert.equal(at("https://auth.academorix.com/authority-invite"), null);
  assert.equal(at("https://auth.academorix.com/authority-invitation"), null);
  assert.deepEqual(at("https://console.academorix.com/authority-invite"), {
    status: 302,
    location: "https://auth.academorix.com/authority-invite",
  });
  assert.equal(at("https://auth.academorix.com/assets/index.js"), null);
  assert.deepEqual(at("https://auth.academorix.com/teams"), {
    status: 302,
    location: "https://console.academorix.com/teams",
  });
});

test("sign-in on console. or an academy host goes to auth., carrying the workspace", () => {
  assert.deepEqual(at("https://console.academorix.com/sign-in?next=%2Fteams"), {
    status: 302,
    location: "https://auth.academorix.com/sign-in?next=%2Fteams",
  });
  assert.deepEqual(at("https://kouta.academorix.com/sign-in/"), {
    status: 302,
    location: "https://auth.academorix.com/sign-in/?workspace=kouta",
  });
  assert.equal(at("https://kouta.academorix.com/teams"), null);
});

test("staging, nested, local and custom-domain hosts are untouched", () => {
  for (const u of [
    "https://staging.console.academorix.com/sign-in",
    "https://a.b.academorix.com/sign-in",
    "http://localhost:3200/sign-in",
    "https://portal.elitefc.ae/sign-in",
    "https://academorix-console.example.workers.dev/sign-in",
  ])
    assert.equal(at(u), null, u);
});

test("after sign-in on auth., back to the academy host or console.", () => {
  assert.equal(afterSignInOrigin("kouta"), "https://kouta.academorix.com");
  assert.equal(afterSignInOrigin(null), "https://console.academorix.com");
});

test("go. sends /app to the landing's smart link and codes to the API resolver", () => {
  assert.deepEqual(at("https://go.academorix.com/app"), {
    status: 302,
    location: "https://academorix.com/app",
  });
  assert.deepEqual(at("https://go.academorix.com/aZ09bY18cX"), {
    status: 302,
    location: "https://api.academorix.com/go/aZ09bY18cX",
  });
});

test("the base domain comes from config; none = no host map", () => {
  assert.deepEqual(hostRedirect(new URL("https://app.academorix.dev/x"), "academorix.dev"), {
    status: 301,
    location: "https://console.academorix.dev/x",
  });
  assert.equal(hostRedirect(new URL("https://console.academorix.dev/x"), "academorix.dev"), null);
  assert.deepEqual(
    hostRedirect(new URL("https://kouta.academorix.dev/sign-in"), "academorix.dev"),
    {
      status: 302,
      location: "https://auth.academorix.dev/sign-in?workspace=kouta",
    },
  );
  assert.equal(
    hostRedirect(new URL("https://kouta.academorix.com/sign-in"), "academorix.dev"),
    null,
  );
  assert.equal(hostRedirect(new URL("https://app.academorix.com/x"), ""), null);
  assert.equal(afterSignInOrigin("kouta", "academorix.dev"), "https://kouta.academorix.dev");
});

test("only page requests on a workspace host ask whether the slug moved", () => {
  const label = (u) => workspaceLabel(new URL(u));
  assert.equal(label("https://kouta.academorix.com/teams"), "kouta");
  assert.equal(label("https://kouta.academorix.com/assets/a.js"), null);
  for (const u of [
    "https://app.academorix.com/teams",
    "https://console.academorix.com/teams",
    "https://auth.academorix.com/sign-in",
    "https://console.academorix.com/",
    "https://a.b.academorix.com/",
    // Academy websites (ADR-0021 §4): the apex labels and the sites under them are not workspaces.
    "https://sites.academorix.com/",
    "https://sites-staging.academorix.com/",
    "https://falcons.sites.academorix.com/",
    // The sites' own domain (ACA-2095) is no workspace host of ours either.
    "https://falcons.academorix.site/",
    "https://portal.elitefc.ae/",
    "http://localhost:3200/",
  ])
    assert.equal(label(u), null, u);
  assert.equal(slugMoveUrl("kouta"), "https://api.academorix.com/public/tenancy/slug-moves/kouta");
});

test("an old workspace host moves permanently to the new slug, keeping path and query", () => {
  const old = new URL("https://kouta.academorix.com/teams?x=1");
  assert.deepEqual(slugMoveRedirect(old, "kouta-fc"), {
    status: 301,
    location: "https://kouta-fc.academorix.com/teams?x=1",
  });
  // Not moved, or a malformed answer: no redirect.
  assert.equal(slugMoveRedirect(old, "kouta"), null);
  assert.equal(slugMoveRedirect(old, "evil.example.com/"), null);
});

test("Stripe Connect's fixed return goes to the API with Stripe's query; other paths don't", () => {
  const api = "https://staging.api.academorix.com";
  assert.deepEqual(
    stripeConnectReturn(
      new URL("https://staging.console.academorix.com/stripe/connect/return?code=ac_1&state=ab"),
      api,
    ),
    {
      status: 302,
      location: `${api}/commerce/connect/oauth-return?code=ac_1&state=ab`,
    },
  );
  assert.equal(
    stripeConnectReturn(new URL("https://console.academorix.com/settings/pay"), api),
    null,
  );
  assert.equal(
    stripeConnectReturn(new URL("https://console.academorix.com/stripe/connect/return"), undefined),
    null,
  );
});

test("hashed assets are immutable; a missing one is a 404, never the SPA shell; pages revalidate", () => {
  assert.deepEqual(assetCachePolicy("/assets/index-abc.js", "application/javascript"), {
    cacheControl: "public, max-age=31536000, immutable",
    notFound: false,
  });
  assert.equal(assetCachePolicy("/assets/gone-123.js", "text/html; charset=utf-8").notFound, true);
  for (const p of ["/", "/index.html", "/sw.js", "/registerSW.js", "/manifest.webmanifest"])
    assert.equal(
      assetCachePolicy(p, "text/html").cacheControl,
      "public, max-age=0, must-revalidate",
    );
});

test("reserved hosts the console does not serve are not academies and answer 404 (ACA-2032)", () => {
  const label = (u) => workspaceLabel(new URL(u));
  const reserved = (u) => reservedHost(new URL(u));
  for (const h of [
    "help",
    "status",
    "tenants",
    "staging",
    "docs",
    "oversight-demo",
    "sites",
    // ACA-1603: the developer portal and hub hosts.
    "developers",
    "developer",
    "hub",
  ]) {
    assert.equal(label(`https://${h}.academorix.com/`), null, h);
    assert.equal(reserved(`https://${h}.academorix.com/`), true, h);
  }
  // The console's own hosts are served as before.
  for (const h of ["app", "auth", "console", "go"])
    assert.equal(reserved(`https://${h}.academorix.com/x`), false, h);
  // Academies are untouched.
  assert.equal(reserved("https://falcons.academorix.com/"), false);
  assert.equal(label("https://falcons.academorix.com/"), "falcons");
  // Deeper hosts and other apexes are not this check's business.
  assert.equal(reserved("https://staging.console.academorix.com/"), false);
  assert.equal(reserved("https://help.example.com/"), false);
});

test("a staging academy site <slug>-sites-staging.academorix.com is never an academy console (ACA-2171)", () => {
  const label = (u) => workspaceLabel(new URL(u));
  const reserved = (u) => reservedHost(new URL(u));
  for (const u of [
    "https://falcons-sites-staging.academorix.com/",
    "https://al-noor-fc-sites-staging.academorix.com/sign-in",
    "https://support-staging.academorix.com/",
    "https://turbo-cache.academorix.com/",
  ]) {
    assert.equal(label(u), null, u);
    assert.equal(reserved(u), true, u);
  }
  // A multi-label form is not this check's business (no zone route brings it here as a label).
  assert.equal(reserved("https://a.falcons-sites-staging.academorix.com/"), false);
  // A workspace whose slug merely contains the words is still a workspace.
  assert.equal(label("https://sites-staging-fc.academorix.com/teams"), "sites-staging-fc");
  assert.equal(reserved("https://sites-staging-fc.academorix.com/"), false);
});

test("the Worker's reserved label patterns match sign-up's RESERVED_WORKSPACE_SLUG_PATTERNS", () => {
  const src = readFileSync(
    new URL(
      "../../../../../packages/academorix/domain/src/core/platform/signup.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const line = /RESERVED_WORKSPACE_SLUG_PATTERNS[^=]*=\s*\[([^\]]*)\]/.exec(src)?.[1] ?? "";
  const signup = [...line.matchAll(/\/((?:\\.|[^/])+)\//g)].map((m) => m[1]);
  assert.ok(signup.length >= 2, `parsed ${signup.length} patterns`);
  assert.deepEqual(
    RESERVED_LABEL_PATTERNS.map((p) => p.source),
    signup,
  );
});

test("the Worker's reserved labels match sign-up's RESERVED_WORKSPACE_SLUGS (ACA-2032)", () => {
  const src = readFileSync(
    new URL(
      "../../../../../packages/academorix/domain/src/core/platform/signup.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const block = src.slice(
    src.indexOf("RESERVED_WORKSPACE_SLUGS"),
    src.indexOf("]);", src.indexOf("RESERVED_WORKSPACE_SLUGS")),
  );
  const signup = new Set([...block.matchAll(/^\s*"([^"]+)",/gm)].map((m) => m[1]));
  assert.ok(signup.size > 40, `parsed ${signup.size} reserved slugs`);
  assert.deepEqual([...RESERVED_LABELS].sort(), [...signup].sort());
});

test("the share image is absolute on the host that was asked (ACA-2093)", () => {
  assert.equal(
    shareImageUrl(new URL("https://console.academorix.com/teams?x=1")),
    "https://console.academorix.com/og.png",
  );
  assert.equal(
    shareImageUrl(new URL("https://elite.academorix.com/")),
    "https://elite.academorix.com/og.png",
  );
  assert.equal(
    shareImageUrl(new URL("https://club.example.org/sign-in")),
    "https://club.example.org/og.png",
  );
  assert.equal(shareImageUrl(new URL("http://localhost:3200/")), "http://localhost:3200/og.png");
});

test("ACA-2144: invite, sign-in, sign-up and onboarding pages send no Referer", () => {
  for (const p of [
    "/i/K7QM-4XPA",
    "/invite/accept",
    "/sign-in",
    "/sign-up",
    "/onboarding",
    "/onboarding/academy/plan",
    "/Sign-In/",
  ])
    assert.equal(referrerPolicyFor(p), "no-referrer", p);
  for (const p of ["/", "/teams", "/i", "/settings/users/invite", "/invite/accept/x"])
    assert.equal(referrerPolicyFor(p), "strict-origin-when-cross-origin", p);
});

test("a reserved host's 404 is a plain 'Nothing here' page with a link to the website (ACA-1603)", () => {
  const page = nothingHerePage();
  assert.equal(page.status, 404);
  assert.match(page.html, /<h1>Nothing here<\/h1>/);
  assert.match(page.html, /href="https:\/\/academorix\.com"/);
  assert.match(page.html, /noindex/);
  assert.doesNotMatch(page.html, /<script|sign-in|workspace/i);
  assert.match(nothingHerePage("academorix.dev").html, /href="https:\/\/academorix\.dev"/);
});
