import { describe, expect, it } from "vitest";

import {
  classifyHost,
  cleanHostname,
  defaultSignInPolicy,
  effectiveSignInPolicy,
  emailDomainAllowed,
  methodSatisfies,
  parseSignInPolicy,
  REALM_KINDS,
  type HostMap,
} from "../signin-realm";

const MAP: HostMap = {
  apex: "academorix.com",
  platformHosts: ["console.academorix.com", "auth.academorix.com", "app.academorix.com"],
  opsHost: "ops.academorix.com",
};

describe("classifyHost", () => {
  it("names the platform and ops hosts", () => {
    expect(classifyHost("auth.academorix.com", MAP)).toEqual({
      kind: "platform",
      host: "auth.academorix.com",
    });
    expect(classifyHost("OPS.academorix.com.", MAP)).toEqual({
      kind: "ops",
      host: "ops.academorix.com",
    });
  });

  it("reads one label under the apex as a slug, never two", () => {
    expect(classifyHost("elitegroup.academorix.com:443", MAP)).toEqual({
      kind: "slug",
      host: "elitegroup.academorix.com",
      slug: "elitegroup",
    });
    expect(classifyHost("a.b.academorix.com", MAP)).toEqual({
      kind: "custom",
      host: "a.b.academorix.com",
    });
  });

  it("treats every other hostname as a custom host and refuses junk and the apex", () => {
    expect(classifyHost("portal.example.com", MAP)).toEqual({
      kind: "custom",
      host: "portal.example.com",
    });
    expect(classifyHost("academorix.com", MAP)).toBeNull();
    expect(classifyHost("https://x.example.com/path", MAP)).toBeNull();
    expect(classifyHost("", MAP)).toBeNull();
    expect(classifyHost(undefined, MAP)).toBeNull();
  });

  it("offers no slug hosts without an apex", () => {
    expect(classifyHost("kouta.academorix.com", { ...MAP, apex: "" })?.kind).toBe("custom");
  });

  it("cleans a hostname", () => {
    expect(cleanHostname(" Portal.Example.COM. ")).toBe("portal.example.com");
    expect(cleanHostname("localhost:3200")).toBe("localhost");
    expect(cleanHostname("exa mple.com")).toBeNull();
  });
});

describe("sign-in policy", () => {
  it("lets officials in by single sign-on or passkey only, with a second factor (owner, 16 Nov)", () => {
    const p = defaultSignInPolicy("authority");
    expect(p.methods.allowed).toEqual(["passkey", "sso"]);
    for (const m of [
      "password",
      "email_link",
      "email_code",
      "google",
      "apple",
      "uae_pass",
    ] as const) {
      const r = parseSignInPolicy(
        { ...p, methods: { allowed: [...p.methods.allowed, m], required: null } },
        "authority",
      );
      expect(r.ok).toBe(false);
    }
    // Academies and organizations keep passwords.
    expect(defaultSignInPolicy("academy").methods.allowed).toContain("password");
    expect(defaultSignInPolicy("organization").methods.allowed).toContain("password");
    expect(p.secondFactor).toBe("everyone");
    expect(p.session).toEqual({ idleMinutes: 30, absoluteHours: 12 });
    expect(p.stepUp).toEqual({ minutes: 10, forRecords: true });
  });

  it("accepts every realm's defaults", () => {
    for (const k of REALM_KINDS) expect(parseSignInPolicy(defaultSignInPolicy(k), k).ok).toBe(true);
  });

  it("refuses a required method that is not allowed, and sso required without sso", () => {
    const d = defaultSignInPolicy("academy");
    const r = parseSignInPolicy(
      {
        ...d,
        methods: { allowed: ["password"], required: ["passkey"] },
        sso: { required: true, jit: false },
      },
      "academy",
    );
    expect(r.ok).toBe(false);
    const fields = r.ok ? [] : r.problems.map((p) => p.field).sort();
    expect(fields).toEqual(["methods.required", "sso.required"]);
  });

  it("clamps lengths to the floors and ceilings", () => {
    const d = defaultSignInPolicy("organization");
    const r = parseSignInPolicy(
      {
        ...d,
        session: { idleMinutes: 1, absoluteHours: 10_000 },
        stepUp: { minutes: 0, forRecords: true },
      },
      "organization",
    );
    expect(r.ok).toBe(false);
    const fields = r.ok ? [] : r.problems.map((p) => p.field);
    expect(fields).toEqual(
      expect.arrayContaining(["session.idleMinutes", "session.absoluteHours", "stepUp.minutes"]),
    );
  });

  it("refuses an idle limit longer than the session", () => {
    const d = defaultSignInPolicy("authority");
    const r = parseSignInPolicy(
      { ...d, session: { idleMinutes: 600, absoluteHours: 2 } },
      "authority",
    );
    expect(r.ok).toBe(false);
  });

  it("normalises invitation domains and checks an email against them", () => {
    const d = defaultSignInPolicy("organization");
    const r = parseSignInPolicy(
      {
        ...d,
        invitations: { ...d.invitations, emailDomains: [" EliteGroup.ae ", "elitegroup.ae"] },
      },
      "organization",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.policy.invitations.emailDomains).toEqual(["elitegroup.ae"]);
    expect(emailDomainAllowed(r.policy, "sara@elitegroup.ae")).toBe(true);
    expect(emailDomainAllowed(r.policy, "sara@hr.elitegroup.ae")).toBe(true);
    expect(emailDomainAllowed(r.policy, "sara@notelitegroup.ae")).toBe(false);
    expect(emailDomainAllowed(r.policy, "no-at-sign")).toBe(false);
  });

  it("requires single sign-on on an authority host once it is connected", () => {
    const p = defaultSignInPolicy("authority");
    expect(effectiveSignInPolicy("authority", p, false)).toBe(p);
    expect(effectiveSignInPolicy("authority", p, true).methods).toEqual({
      allowed: ["sso"],
      required: ["sso"],
    });
    const org = defaultSignInPolicy("organization");
    expect(effectiveSignInPolicy("organization", org, true)).toBe(org);
  });

  it("checks the method a session was made with", () => {
    const d = defaultSignInPolicy("authority");
    const ssoOnly = { ...d, methods: { allowed: d.methods.allowed, required: ["sso" as const] } };
    expect(methodSatisfies(ssoOnly, "sso")).toBe(true);
    expect(methodSatisfies(ssoOnly, "password")).toBe(false);
    expect(methodSatisfies(d, "passkey")).toBe(true);
    expect(methodSatisfies(d, "password")).toBe(false);
    expect(methodSatisfies(d, "google")).toBe(false);
    expect(methodSatisfies(d, null)).toBe(false);
  });
});
