import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { SignInContextAnswer } from "@academorix/domain";

import {
  afterSsoTarget,
  decodeSsoNote,
  encodeSsoNote,
  narrowLookup,
  orgGuestRoleRefusal,
  orgSsoRefusal,
  readSsoAnswer,
  realmHostOf,
  realmView,
  realmWays,
  safeReturnOrigin,
  type RealmView,
} from "../sign-in-realm";

/* Sign-in by realm on the auth pages (ADR 0056, ADR 0014, ui.md 5e "Sign-in by realm"). */

const APEX = "academorix.com";
const STATE = "s".repeat(24);
const CHALLENGE = "c".repeat(43);
const handoff = (host: string) =>
  `/custom-host?return=${host}&state=${STATE}&code_challenge=${CHALLENGE}`;

const at = (url: string, apex = APEX) => {
  const u = new URL(url);
  return realmHostOf({ host: u.host, pathname: u.pathname, search: u.search, apex });
};

describe("realmHostOf: the host decides, never what the visitor types", () => {
  it("is the page's own host on an academy or organization address, or a custom domain", () => {
    assert.equal(at("https://elite.academorix.com/sign-in"), "elite.academorix.com");
    assert.equal(at("https://portal.elitesports.example/sign-in"), "portal.elitesports.example");
  });

  it("on the sign-in host, is the address a realm host's hand-off returns to", () => {
    const next = encodeURIComponent(handoff("oversight.nysa.example"));
    assert.equal(at(`https://auth.academorix.com/sign-in?next=${next}`), "oversight.nysa.example");
    assert.equal(
      at(`https://auth.academorix.com${handoff("portal.elitesports.example")}`),
      "portal.elitesports.example",
    );
  });

  it("else the academy the sign-in host was opened for (?workspace=)", () => {
    assert.equal(
      at("https://auth.academorix.com/sign-in?workspace=elitegroup"),
      "elitegroup.academorix.com",
    );
    assert.equal(at("http://localhost:3200/sign-in?workspace=elite"), "elite.academorix.com");
  });

  it("is the platform for our own hosts, reserved or nested labels and malformed requests", () => {
    for (const url of [
      "https://auth.academorix.com/sign-in",
      "https://console.academorix.com/sign-in",
      "https://auth.academorix.com/sign-in?workspace=auth",
      "https://auth.academorix.com/sign-in?workspace=a.b",
      "https://a.b.academorix.com/sign-in",
      // A hand-off that is not the exact PKCE request shape is not a hint.
      `https://auth.academorix.com/sign-in?next=${encodeURIComponent("/custom-host?return=evil.example")}`,
      `https://auth.academorix.com/sign-in?next=${encodeURIComponent(handoff("console.academorix.com"))}`,
    ])
      assert.equal(at(url), null, url);
  });

  it("offers no workspace host where the environment has no apex", () => {
    assert.equal(at("https://staging.console.academorix.com/sign-in?workspace=elite", ""), null);
  });
});

const found = (
  kind: "academy" | "organization" | "authority",
  over: Partial<Extract<SignInContextAnswer, { outcome: "found" }>> = {},
): SignInContextAnswer => ({
  outcome: "found",
  realm: { kind, name: "Elite", shortName: kind === "authority" ? "NYSA" : null, surface: null },
  brand: { accent: null, logoUrl: null, logoDarkUrl: null },
  copy: { heading: null, welcome: null },
  languages: ["en"],
  defaultLocale: "en",
  methods: {
    allowed: ["email_link", "email_code", "password", "passkey", "google", "apple", "uae_pass"],
    required: null,
    sso: [],
  },
  discovery: false,
  legal: { privacyUrl: null, termsUrl: null },
  environment: "production",
  host: "elite.academorix.com",
  ...over,
});

const academy = {
  slug: "elite",
  name: "Elite Sports Academy",
  logo: { light: "https://cdn.example/light.png", dark: "http://cdn.example/dark.png" },
  brandColor: "#0f766e",
};

describe("realmView: branding and its fallback", () => {
  it("the context's own brand wins; the academy's bootstrap fills what it leaves empty", () => {
    const v = realmView({
      host: "elite.academorix.com",
      answer: found("academy", {
        brand: { accent: "#123456", logoUrl: null, logoDarkUrl: "https://cdn.example/d.png" },
      }),
      failed: false,
      academy,
      apex: APEX,
    });
    assert.equal(v.status, "found");
    if (v.status !== "found") return;
    assert.deepEqual(v.brand, {
      logo: { light: "https://cdn.example/light.png", dark: "https://cdn.example/d.png" },
      accent: "#123456",
    });
  });

  it("drops a logo that is not https and a colour that is not #rrggbb", () => {
    const v = realmView({
      host: "elite.academorix.com",
      answer: found("organization", {
        brand: { accent: "red; background:url(x)", logoUrl: "javascript:x", logoDarkUrl: null },
      }),
      failed: false,
      academy: null,
      apex: APEX,
    });
    assert.ok(v.status === "found");
    assert.deepEqual(v.status === "found" && v.brand, {
      logo: { light: null, dark: null },
      accent: null,
    });
  });

  it("only an academy borrows the bootstrap branding, never an organization or authority", () => {
    const v = realmView({
      host: "nysa.example",
      answer: found("authority"),
      failed: false,
      academy,
      apex: APEX,
    });
    assert.deepEqual(v.status === "found" && v.brand, {
      logo: { light: null, dark: null },
      accent: null,
    });
  });

  it("an unknown host is one plain state; the bootstrap never overrides it", () => {
    assert.deepEqual(
      realmView({
        host: "elitesport.academorix.com",
        answer: { outcome: "unknown_host" },
        failed: false,
        academy,
        apex: APEX,
      }),
      { status: "unknown", host: "elitesport.academorix.com" },
    );
  });

  it("while loading: the bootstrap academy only on its own address, else pending", () => {
    const loading = { host: "elite.academorix.com", answer: undefined, apex: APEX };
    const v = realmView({ ...loading, failed: false, academy });
    assert.equal(v.status, "found");
    assert.equal(v.status === "found" && v.checked, false);
    assert.deepEqual(realmView({ ...loading, failed: false, academy: null }), {
      status: "pending",
      host: "elite.academorix.com",
    });
    // Any other host may be an authority's: the bootstrap's academy never stands in for it.
    for (const host of [
      "oversight.nysa.example",
      "portal.elitesports.example",
      "other.academorix.com",
    ])
      assert.deepEqual(realmView({ host, answer: undefined, failed: false, academy, apex: APEX }), {
        status: "pending",
        host,
      });
    assert.deepEqual(
      realmView({ host: null, answer: undefined, failed: false, academy: null, apex: APEX }),
      { status: "platform" },
    );
  });

  it("a context that could not be read is 'try again', never the platform's page", () => {
    for (const academyOrNone of [academy, null])
      for (const host of ["elite.academorix.com", "oversight.nysa.example"])
        assert.deepEqual(
          realmView({ host, answer: undefined, failed: true, academy: academyOrNone, apex: APEX }),
          { status: "unavailable", host },
        );
  });

  it("a context the server answered is checked", () => {
    const v = realmView({
      host: "elite.academorix.com",
      answer: found("organization"),
      failed: false,
      academy: null,
      apex: APEX,
    });
    assert.equal(v.status === "found" && v.checked, true);
  });
});

const view = (answer: SignInContextAnswer): RealmView =>
  realmView({ host: "x.academorix.com", answer, failed: false, academy: null, apex: APEX });

describe("realmWays: officials never get a password", () => {
  it("an authority offers single sign-on and a passkey only, whatever its context lists", () => {
    const w = realmWays(
      view(
        found("authority", {
          methods: {
            allowed: ["password", "email_link", "google", "passkey", "sso"],
            required: null,
            sso: [{ key: "sso_1", label: "NYSA", protocol: "saml" }],
          },
        }),
      ),
    );
    assert.equal(w.console, false);
    assert.equal(w.password, false);
    assert.equal(w.emailLink, false);
    assert.deepEqual(w.providers, []);
    assert.equal(w.passkey, true);
    assert.equal(w.sso.length, 1);
    const narrowed = narrowLookup(w, {
      methods: ["password", "magic_link", "passkey", "social"],
      providers: ["google", "apple", "uaepass"],
    });
    assert.deepEqual(narrowed, { methods: ["passkey"], providers: [] });
  });

  it("an authority that requires its single sign-on offers nothing else", () => {
    const w = realmWays(
      view(
        found("authority", {
          methods: {
            allowed: ["sso"],
            required: ["sso"],
            sso: [{ key: "sso_1", label: "NYSA", protocol: "oidc" }],
          },
        }),
      ),
    );
    assert.equal(w.ssoOnly, true);
    assert.equal(w.passkey, false);
    assert.equal(w.password, false);
  });

  it("an organization follows its allowed methods; the platform keeps every way", () => {
    const w = realmWays(
      view(
        found("organization", {
          methods: { allowed: ["email_link", "passkey", "sso"], required: null, sso: [] },
        }),
      ),
    );
    assert.equal(w.password, false);
    assert.equal(w.emailLink, true);
    assert.deepEqual(w.providers, []);
    const platform = realmWays({ status: "platform" });
    assert.equal(platform.password, true);
    assert.deepEqual(platform.providers, ["google", "apple", "uaepass"]);
  });

  it("an organization that requires its single sign-on keeps only the owners' break-glass passkey", () => {
    const w = realmWays(
      view(
        found("organization", {
          methods: {
            allowed: ["email_link", "password", "passkey", "google", "sso"],
            required: ["sso"],
            sso: [{ key: "sso_1", label: "Microsoft Entra ID", protocol: "saml" }],
          },
        }),
      ),
    );
    assert.equal(w.ssoOnly, true);
    assert.equal(w.passkey, true);
    assert.equal(w.password, false);
    assert.equal(w.emailLink, false);
    assert.deepEqual(w.providers, []);
  });

  it("names the organization and its sign-in in a refusal, and says less when it can't", () => {
    assert.deepEqual(orgSsoRefusal({ name: "Elite Sports Group", sso: "Microsoft Entra ID" }), {
      key: "auth.realm.orgSso.refused",
      values: { name: "Elite Sports Group", label: "Microsoft Entra ID" },
    });
    assert.deepEqual(orgSsoRefusal({ name: "Elite Sports Group", sso: " " }), {
      key: "auth.realm.orgSso.refusedNoLabel",
      values: { name: "Elite Sports Group" },
    });
    assert.deepEqual(orgSsoRefusal({ name: "", sso: "Microsoft Entra ID" }), {
      key: "auth.realm.orgSso.refusedNoName",
      values: {},
    });
  });

  it("lists an organization's academies on its view, and nobody else's", () => {
    const academies = [
      { name: "Elite Sports Academy", country: "AE", logoUrl: "https://cdn.example/a.png" },
      { name: "Elite Sports Riyadh", country: "SA", logoUrl: null },
    ];
    const org = view(found("organization", { academies }));
    assert.equal(org.status, "found");
    if (org.status !== "found") return;
    assert.deepEqual(org.academies, [
      { name: "Elite Sports Academy", country: "AE", logo: "https://cdn.example/a.png" },
      { name: "Elite Sports Riyadh", country: "SA", logo: null },
    ]);
    const own = view(found("academy", { academies }));
    assert.deepEqual(own.status === "found" ? own.academies : null, []);
  });

  it("a realm loading, unreadable or unknown offers no way in at all", () => {
    const host = "oversight.nysa.example";
    const views: RealmView[] = [
      { status: "pending", host },
      { status: "unavailable", host },
      { status: "unknown", host },
    ];
    for (const v of views) {
      const w = realmWays(v);
      assert.equal(w.console, false, v.status);
      assert.equal(w.password, false, v.status);
      assert.equal(w.emailLink, false, v.status);
      assert.equal(w.passkey, false, v.status);
      assert.deepEqual(w.providers, [], v.status);
      assert.deepEqual(w.sso, [], v.status);
    }
  });
});

describe("safeReturnOrigin: back to the person's own address, never an open redirect", () => {
  const o = { apex: APEX, verified: ["portal.elitesports.example"] };
  it("allows this console, an academy or organization address and a verified custom domain", () => {
    assert.equal(safeReturnOrigin("console.academorix.com", o), "https://console.academorix.com");
    assert.equal(safeReturnOrigin("Elite.academorix.com", o), "https://elite.academorix.com");
    assert.equal(
      safeReturnOrigin("portal.elitesports.example", o),
      "https://portal.elitesports.example",
    );
  });

  it("refuses everything else", () => {
    for (const h of [
      "evil.example",
      "auth.academorix.com",
      "ops.academorix.com",
      "a.b.academorix.com",
      "academorix.com",
      "elite.academorix.com.evil.example",
      "elite.academorix.com:8443",
      "evil.example/elite.academorix.com",
      "user@elite.academorix.com",
      "javascript:alert(1)",
      "",
      null,
    ])
      assert.equal(safeReturnOrigin(h, o), null, String(h));
    assert.equal(safeReturnOrigin("elite.academorix.com", { apex: "", verified: [] }), null);
  });
});

describe("single sign-on round trip", () => {
  it("reads the fragment: a code, a failure with its reference, a test", () => {
    assert.deepEqual(readSsoAnswer("#code=abcdefgh12345678"), {
      kind: "code",
      code: "abcdefgh12345678",
    });
    assert.deepEqual(readSsoAnswer("#error=no_role&ref=3m8df1"), {
      kind: "failed",
      reason: "no_role",
      reference: "SSO-3M8DF1",
    });
    assert.deepEqual(readSsoAnswer("#error=<script>&ref=../x"), {
      kind: "failed",
      reason: "sso_failed",
      reference: null,
    });
    assert.deepEqual(readSsoAnswer("#test=passed"), { kind: "test", passed: true });
    assert.deepEqual(readSsoAnswer(""), { kind: "none" });
  });

  it("keeps a note only in its own shape", () => {
    const note = {
      host: "elitegroup.academorix.com",
      next: "/teams",
      back: "/sign-in?workspace=x",
    };
    assert.deepEqual(decodeSsoNote(encodeSsoNote(note)), note);
    assert.deepEqual(
      decodeSsoNote(
        JSON.stringify({ host: "x.example", next: "//evil.example", back: "https://e" }),
      ),
      { host: "x.example", next: "/", back: "/sign-in" },
    );
    assert.equal(decodeSsoNote("not json"), null);
    assert.equal(decodeSsoNote(JSON.stringify({ host: "no spaces allowed" })), null);
  });

  it("keeps an outside assistant's OAuth request through the provider and back (ACA-2715)", () => {
    const next = "/oauth/authorize?response_type=code&client_id=abc&state=s1";
    const note = { host: "auth.academorix.com", next, back: "/sign-in" };
    assert.deepEqual(decodeSsoNote(encodeSsoNote(note)), note);
    // It continues on this sign-in host, never on a workspace's origin.
    assert.equal(
      afterSsoTarget({
        returnHost: "elitegroup.academorix.com",
        note: { host: "elitegroup.academorix.com", next, back: "/sign-in" },
        apex: APEX,
      }),
      next,
    );
    // Only this page's own path: a look-alike is dropped.
    assert.equal(
      decodeSsoNote(JSON.stringify({ host: "auth.academorix.com", next: "/oauth/authorizex?x=1" }))
        ?.next,
      "/",
    );
  });

  it("continues to a realm host's hand-off, the person's own address, or stays here", () => {
    const next = handoff("oversight.nysa.example");
    assert.equal(
      afterSsoTarget({
        returnHost: "oversight.nysa.example",
        note: { host: "oversight.nysa.example", next, back: "/sign-in" },
        apex: APEX,
      }),
      next,
    );
    assert.equal(
      afterSsoTarget({
        returnHost: "elitegroup.academorix.com",
        note: { host: "elitegroup.academorix.com", next: "/teams", back: "/sign-in" },
        apex: APEX,
      }),
      "https://elitegroup.academorix.com/teams",
    );
    // A return host the server named but the page never verified is not followed.
    assert.equal(
      afterSsoTarget({
        returnHost: "other.example",
        note: { host: "portal.elitesports.example", next: "/", back: "/sign-in" },
        apex: APEX,
      }),
      "/",
    );
  });
});

describe("a guest holding an owner or admin role (option A)", () => {
  it("names the organization when the server does", () => {
    assert.deepEqual(orgGuestRoleRefusal({ name: " Elite Sports Group " }), {
      key: "auth.realm.orgSso.guestRole",
      values: { name: "Elite Sports Group" },
    });
  });

  it("says it plainly without a name", () => {
    assert.deepEqual(orgGuestRoleRefusal({ name: "" }), {
      key: "auth.realm.orgSso.guestRoleNoName",
      values: {},
    });
  });
});
