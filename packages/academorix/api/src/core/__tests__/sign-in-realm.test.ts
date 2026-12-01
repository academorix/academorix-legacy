import { describe, expect, it } from "vitest";

import {
  signInContextFromWire,
  signInDiscoveryFromWire,
  type SignInContextWireLike,
} from "../platform/sign-in-realm";

const found = (over: Partial<SignInContextWireLike> = {}): SignInContextWireLike => ({
  outcome: "found",
  realm: { kind: "organization", name: "Elite Sports Group", shortName: null, surface: null },
  brand: { accent: "#0f766e", logoUrl: "https://cdn.example/logo.png", logoDarkUrl: null },
  copy: { heading: null, welcome: "  " },
  languages: ["en", "ar"],
  defaultLocale: "en",
  methods: {
    allowed: ["email_link", "password", "passkey", "sso", "carrier_pigeon"],
    required: null,
    sso: [
      { key: "sso_1", label: "Microsoft Entra ID", protocol: "saml" },
      { key: "sso_2", label: "Odd", protocol: "kerberos" },
    ],
  },
  discovery: true,
  legal: { privacyUrl: null, termsUrl: null },
  environment: "production",
  host: "elitegroup.academorix.com",
  ...over,
});

describe("signInContextFromWire (ADR 0056)", () => {
  it("keeps a found realm in the contract's words and drops what it does not know", () => {
    const c = signInContextFromWire(found());
    expect(c.outcome).toBe("found");
    if (c.outcome !== "found") return;
    expect(c.realm.kind).toBe("organization");
    expect(c.methods.allowed).toEqual(["email_link", "password", "passkey", "sso"]);
    expect(c.methods.sso).toEqual([
      { key: "sso_1", label: "Microsoft Entra ID", protocol: "saml" },
    ]);
    expect(c.copy.welcome).toBeNull();
    expect(c.host).toBe("elitegroup.academorix.com");
  });

  it("lists an organization's academies, keeping only a name, a two-letter country and an https logo", () => {
    const c = signInContextFromWire(
      found({
        academies: [
          { name: "Elite Sports Academy", country: "AE", logoUrl: "https://cdn.example/a.png" },
          { name: "Elite Sports Riyadh", country: "Saudi", logoUrl: "javascript:alert(1)" },
          { name: "  ", country: "AE", logoUrl: null },
        ],
      }),
    );
    if (c.outcome !== "found") throw new Error("expected found");
    expect(c.academies).toEqual([
      { name: "Elite Sports Academy", country: "AE", logoUrl: "https://cdn.example/a.png" },
      { name: "Elite Sports Riyadh", country: null, logoUrl: null },
    ]);
    // An older server sends none; any realm but an organization lists none.
    const old = signInContextFromWire(found());
    expect(old.outcome === "found" ? old.academies : null).toEqual([]);
    const academy = signInContextFromWire(
      found({
        realm: { kind: "academy", name: "Elite", shortName: null, surface: null },
        academies: [{ name: "Elite Sports Academy", country: "AE", logoUrl: null }],
      }),
    );
    expect(academy.outcome === "found" ? academy.academies : null).toEqual([]);
  });

  it("reads anything that is not a well-formed found as unknown_host", () => {
    const unknown = { outcome: "unknown_host" };
    expect(signInContextFromWire({ ...found(), outcome: "unknown_host", realm: null })).toEqual(
      unknown,
    );
    expect(
      signInContextFromWire(
        found({ realm: { kind: "galaxy", name: "x", shortName: null, surface: null } }),
      ),
    ).toEqual(unknown);
    expect(signInContextFromWire(found({ host: null }))).toEqual(unknown);
  });

  it("an empty required list is no requirement", () => {
    const c = signInContextFromWire(
      found({ methods: { allowed: ["sso"], required: ["nonsense"], sso: [] } }),
    );
    expect(c.outcome === "found" && c.methods.required).toBeNull();
  });
});

describe("signInDiscoveryFromWire", () => {
  it("is sso only with a label, a known protocol and an https start address", () => {
    expect(
      signInDiscoveryFromWire({
        next: "sso",
        sso: { label: "Okta", protocol: "oidc", required: true },
        startUrl: "https://api.academorix.com/public/sso/start?connection=sso_1",
      }),
    ).toEqual({
      next: "sso",
      label: "Okta",
      protocol: "oidc",
      required: true,
      startUrl: "https://api.academorix.com/public/sso/start?connection=sso_1",
    });
    // Plain http only to this machine (local development's API).
    expect(
      signInDiscoveryFromWire({
        next: "sso",
        sso: { label: "Okta", protocol: "oidc", required: false },
        startUrl: "http://localhost:4000/public/sso/start?connection=sso_1",
      }).next,
    ).toBe("sso");
    for (const startUrl of [
      null,
      "javascript:alert(1)",
      "//evil.example",
      "http://api.academorix.com/public/sso/start",
      "http://localhost.evil.example/x",
    ])
      expect(
        signInDiscoveryFromWire({
          next: "sso",
          sso: { label: "Okta", protocol: "oidc", required: true },
          startUrl,
        }),
      ).toEqual({ next: "methods" });
    expect(signInDiscoveryFromWire({ next: "methods", sso: null, startUrl: null })).toEqual({
      next: "methods",
    });
  });
});
