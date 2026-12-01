import { defaultSignInPolicy, type SignInPolicy } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { judgeRealmSession } from "../../actions/realm-session-rule";
import {
  DEFAULT_STEP_UP_MINUTES,
  consentRealmVerdict,
  consentStepUp,
  factorProvedAt,
  grantExpiry,
  isWriteScope,
  proofFresh,
  realmUseRefusal,
  ssoRequiredHere,
  stepUpRule,
  tokenLifetimes,
  writePressRefusal,
  writeStepUp,
  type ConsentRealmVerdict,
  type GrantLife,
  type OAuthRealm,
  type OAuthSessionFacts,
} from "../../actions/oauth/realm-rules";
import { ACCESS_TOKEN_TTL_S, REFRESH_TOKEN_TTL_MS } from "../../actions/oauth/rules";

/*
 * The SSO-aware connection and step-up rules (ACA-2715, risk HIGH), pure. The threat model is the
 * file comment of realm-rules.ts (T1 to T7); each block below names the threat it holds.
 */

const NOW = Date.parse("2026-11-29T12:00:00Z");
const MIN = 60_000;
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

const CONN = {
  id: "ssoConnection_entra",
  label: "Microsoft Entra ID",
  protocol: "oidc",
  domains: ["northside.example"],
};

function policy(over: Partial<SignInPolicy> = {}, kind: "academy" | "organization" = "academy") {
  const base = defaultSignInPolicy(kind);
  return { ...base, ...over };
}

const academy = (
  p: SignInPolicy | null,
  connection: OAuthRealm["connection"] = null,
): OAuthRealm => ({
  kind: "academy",
  id: "ten_a",
  policy: p,
  connection,
});

const organization = (
  p: SignInPolicy,
  connection: OAuthRealm["connection"] = CONN,
): OAuthRealm => ({
  kind: "organization",
  id: "acc_o",
  policy: p,
  connection,
});

function session(over: Partial<OAuthSessionFacts> = {}): OAuthSessionFacts {
  return {
    createdAt: iso(NOW - 5 * MIN),
    lastActiveAt: iso(NOW - MIN),
    signInMethod: "password",
    secondFactor: null,
    secondFactorAt: null,
    providerMfa: false,
    ...over,
  };
}

function grant(over: Partial<GrantLife> = {}): GrantLife {
  return {
    createdAt: new Date(NOW - HOUR),
    lastUsedAt: new Date(NOW - 5 * MIN),
    expiresAt: new Date(NOW + 89 * 24 * HOUR),
    signedInWith: "password",
    stepUpAt: null,
    ...over,
  };
}

const ssoOnly = policy({
  methods: { allowed: ["sso", "passkey", "password"], required: ["sso"] },
});

describe("T1: single sign-on (the realm's own rule, reused)", () => {
  it("an academy that requires single sign-on sends a password session through its provider", () => {
    const v = consentRealmVerdict([academy(ssoOnly, CONN)], session(), "olive@gmail.example", NOW);
    expect(v).toMatchObject({ ok: false, reason: "sso", realm: { kind: "academy" } });
  });

  it("a single sign-on session is accepted where it is required", () => {
    const v = consentRealmVerdict(
      [academy(ssoOnly, CONN)],
      session({ signInMethod: "sso" }),
      "olive@northside.example",
      NOW,
    );
    expect(v.ok).toBe(true);
  });

  it("an organization's verified domain must sign in through it; another domain need not", () => {
    const org = organization(policy({ sso: { required: true, jit: true } }, "organization"));
    expect(ssoRequiredHere(org, "olive@northside.example")).toBe(true);
    expect(ssoRequiredHere(org, "OLIVE@NorthSide.Example")).toBe(true);
    expect(ssoRequiredHere(org, "olive@elsewhere.example")).toBe(false);
    expect(ssoRequiredHere(org, null)).toBe(false);
    const v = consentRealmVerdict(
      [academy(null), org],
      session({ signInMethod: "google" }),
      "olive@northside.example",
      NOW,
    );
    expect(v).toMatchObject({ ok: false, reason: "sso", realm: { kind: "organization" } });
  });

  it("no connection, nothing to route through: required single sign-on is a method refusal", () => {
    expect(ssoRequiredHere(academy(ssoOnly, null), "olive@northside.example")).toBe(false);
    const v = consentRealmVerdict([academy(ssoOnly, null)], session(), "o@x.example", NOW);
    expect(v).toMatchObject({ ok: false, reason: "method" });
  });

  it("a method the realm doesn't take goes through its provider when it takes single sign-on", () => {
    const p = policy({ methods: { allowed: ["sso", "passkey"], required: null } }, "organization");
    const v = consentRealmVerdict([organization(p)], session(), "o@x.example", NOW);
    expect(v).toMatchObject({ ok: false, reason: "sso" });
  });

  it("the verdict equals the realm hosts' own judgement for every session (sign-in by realm)", () => {
    const p = policy({ session: { idleMinutes: 30, absoluteHours: 12 } });
    for (const s of [
      session(),
      session({ createdAt: iso(NOW - 13 * HOUR) }),
      session({ lastActiveAt: iso(NOW - 31 * MIN) }),
      session({ signInMethod: null }),
      session({ signInMethod: "uae_pass" }),
    ]) {
      const host = judgeRealmSession(p, s, NOW);
      const oauth = consentRealmVerdict([academy(p)], s, "o@x.example", NOW);
      expect(oauth.ok).toBe(host.ok);
    }
  });

  it("a realm without a policy (academy not opted in) asks nothing more than before", () => {
    const v = consentRealmVerdict(
      [academy(null, CONN)],
      session({ signInMethod: null }),
      null,
      NOW,
    );
    expect(v).toEqual({ ok: true, factorDue: false, stepUpMinutes: 10, strong: false });
  });

  it("an old or idle session signs in again", () => {
    const p = policy({ session: { idleMinutes: 30, absoluteHours: 12 } });
    expect(
      consentRealmVerdict([academy(p)], session({ createdAt: iso(NOW - 13 * HOUR) }), null, NOW),
    ).toMatchObject({ ok: false, reason: "session_ended" });
    expect(
      consentRealmVerdict([academy(p)], session({ lastActiveAt: iso(NOW - 40 * MIN) }), null, NOW),
    ).toMatchObject({ ok: false, reason: "session_ended" });
  });
});

describe("T1 and T2: UAE PASS and passkeys", () => {
  it("UAE PASS and passkey sessions consent where the realm takes them", () => {
    const p = policy({ methods: { allowed: ["uae_pass", "passkey"], required: null } });
    for (const m of ["uae_pass", "passkey"])
      expect(consentRealmVerdict([academy(p)], session({ signInMethod: m }), null, NOW).ok).toBe(
        true,
      );
  });

  it("a fresh UAE PASS sign-in is a strong proof; so is a passkey sign-in's stamp", () => {
    const uae = session({ signInMethod: "uae_pass", createdAt: iso(NOW - 2 * MIN) });
    expect(factorProvedAt(uae, true)).toBe(NOW - 2 * MIN);
    const pk = session({
      signInMethod: "passkey",
      secondFactor: "passkey",
      secondFactorAt: iso(NOW - MIN),
    });
    expect(factorProvedAt(pk, true)).toBe(NOW - MIN);
  });

  it("a single sign-on with the provider's MFA proves a factor at the sign-in; without it, none", () => {
    expect(factorProvedAt(session({ signInMethod: "sso", providerMfa: true }), true)).toBe(
      NOW - 5 * MIN,
    );
    expect(factorProvedAt(session({ signInMethod: "sso", providerMfa: false }), true)).toBeNull();
  });
});

describe("T2 and T5: step-up before a grant that can act", () => {
  const ok: Extract<ConsentRealmVerdict, { ok: true }> = {
    ok: true,
    factorDue: false,
    stepUpMinutes: 10,
    strong: false,
  };

  it("write scopes are the ones that act; an unknown scope counts as one", () => {
    expect(isWriteScope("family.read")).toBe(false);
    expect(isWriteScope("family.book")).toBe(true);
    expect(isWriteScope("attendance.write")).toBe(true);
    expect(isWriteScope("drafts.write")).toBe(true);
    expect(isWriteScope("finance.remind")).toBe(true);
    expect(isWriteScope("payments.pay")).toBe(true);
  });

  it("a read-only grant needs no step-up; a write scope does without a fresh proof", () => {
    expect(consentStepUp(["family.read"], ok, session(), NOW)).toBeNull();
    expect(consentStepUp(["family.read", "family.book"], ok, session(), NOW)).toEqual({
      because: "write_scope",
      minutes: 10,
      strong: false,
    });
  });

  it("a step-up in the window satisfies it; one older than the window does not (replay)", () => {
    const fresh = session({ secondFactor: "totp", secondFactorAt: iso(NOW - 9 * MIN) });
    expect(consentStepUp(["family.book"], ok, fresh, NOW)).toBeNull();
    const stale = session({ secondFactor: "totp", secondFactorAt: iso(NOW - 11 * MIN) });
    expect(consentStepUp(["family.book"], ok, stale, NOW)).not.toBeNull();
  });

  it("a stamp from the future is never trusted (beyond a minute of skew)", () => {
    expect(proofFresh(NOW + 30_000, 10, NOW)).toBe(true);
    expect(proofFresh(NOW + 5 * MIN, 10, NOW)).toBe(false);
    expect(proofFresh(null, 10, NOW)).toBe(false);
  });

  it("a mailed code counts only where the realm doesn't require a second factor", () => {
    const mailed = session({ secondFactor: "email_code", secondFactorAt: iso(NOW - MIN) });
    expect(consentStepUp(["family.book"], ok, mailed, NOW)).toBeNull();
    const strict = { ...ok, strong: true };
    expect(consentStepUp(["family.book"], strict, mailed, NOW)).toMatchObject({ strong: true });
  });

  it("a realm's due second factor needs a strong step-up before any grant, read-only too", () => {
    const p = policy({ secondFactor: "everyone" });
    const v = consentRealmVerdict([academy(p)], session(), null, NOW);
    expect(v).toMatchObject({ ok: true, factorDue: true, strong: true });
    if (!v.ok) return;
    expect(consentStepUp(["family.read"], v, session(), NOW)).toMatchObject({
      because: "realm_factor",
      strong: true,
    });
  });

  it("the realm's own step-up window applies (never over an hour), the shortest of all realms", () => {
    expect(stepUpRule([])).toEqual({ minutes: DEFAULT_STEP_UP_MINUTES, strong: false });
    const five = policy({ stepUp: { minutes: 5, forRecords: false } });
    expect(stepUpRule([academy(five)])).toEqual({ minutes: 5, strong: false });
    const v = consentRealmVerdict([academy(five)], session(), null, NOW);
    if (!v.ok) throw new Error("expected ok");
    const sixMin = session({ secondFactor: "totp", secondFactorAt: iso(NOW - 6 * MIN) });
    expect(consentStepUp(["family.book"], v, sixMin, NOW)).not.toBeNull();
    expect(proofFresh(NOW - 61 * MIN, 600, NOW)).toBe(false);
  });
});

describe("T3: the session policy caps the token lifetime", () => {
  it("the grant ends at the shortest realm lifetime, never later than its default", () => {
    expect(grantExpiry([], NOW, 90).getTime()).toBe(NOW + 90 * 24 * HOUR);
    const twelve = policy({ session: { idleMinutes: 60, absoluteHours: 12 } });
    expect(grantExpiry([academy(twelve)], NOW, 90).getTime()).toBe(NOW + 12 * HOUR);
    const org = organization(
      policy({ session: { idleMinutes: 60, absoluteHours: 8 } }, "organization"),
    );
    expect(grantExpiry([academy(twelve), org], NOW, 90).getTime()).toBe(NOW + 8 * HOUR);
  });

  it("tokens never outlive the idle timeout or the grant's end", () => {
    const life = tokenLifetimes([], grant(), NOW);
    expect(life.accessTtlS).toBe(ACCESS_TOKEN_TTL_S);
    expect(life.refreshExpiresAt.getTime()).toBe(NOW + REFRESH_TOKEN_TTL_MS);
    const idle5 = policy({ session: { idleMinutes: 5, absoluteHours: 12 } });
    const capped = tokenLifetimes([academy(idle5)], grant(), NOW);
    expect(capped.accessTtlS).toBe(5 * 60);
    expect(capped.refreshExpiresAt.getTime()).toBe(NOW + 5 * MIN);
    // Eleven of the twelve hours are gone: an hour left, the refresh token ends with it.
    const late = tokenLifetimes(
      [academy(policy({ session: { idleMinutes: 600, absoluteHours: 12 } }))],
      grant({ createdAt: new Date(NOW - 11 * HOUR) }),
      NOW,
    );
    expect(late.refreshExpiresAt.getTime()).toBe(NOW + HOUR);
    const ending = tokenLifetimes([], grant({ expiresAt: new Date(NOW + 90_000) }), NOW);
    expect(ending.accessTtlS).toBe(90);
    expect(tokenLifetimes([], grant({ expiresAt: new Date(NOW - 1) }), NOW).accessTtlS).toBe(0);
  });

  it("on every use: past the lifetime, idle past the timeout, a policy tightened later", () => {
    const p = policy({ session: { idleMinutes: 30, absoluteHours: 12 } });
    expect(realmUseRefusal([academy(p)], grant(), null, NOW)).toBeNull();
    expect(
      realmUseRefusal([academy(p)], grant({ createdAt: new Date(NOW - 13 * HOUR) }), null, NOW),
    ).toBe("session_ended");
    expect(
      realmUseRefusal([academy(p)], grant({ lastUsedAt: new Date(NOW - 31 * MIN) }), null, NOW),
    ).toBe("session_idle");
    // Never used: idle counts from the consent.
    expect(
      realmUseRefusal(
        [academy(p)],
        grant({ createdAt: new Date(NOW - 40 * MIN), lastUsedAt: null }),
        null,
        NOW,
      ),
    ).toBe("session_idle");
    // No policy: only the grant's own end (checked elsewhere) applies.
    expect(
      realmUseRefusal(
        [academy(null)],
        grant({ createdAt: new Date(NOW - 80 * 24 * HOUR) }),
        null,
        NOW,
      ),
    ).toBeNull();
  });
});

describe("T1 on every use: the way the consent was made", () => {
  it("single sign-on required later stops a grant made with a password", () => {
    expect(realmUseRefusal([academy(ssoOnly, CONN)], grant(), "o@x.example", NOW)).toBe(
      "sign_in_method",
    );
    expect(
      realmUseRefusal([academy(ssoOnly, CONN)], grant({ signedInWith: "sso" }), "o@x.example", NOW),
    ).toBeNull();
  });

  it("a grant from before the rule (no recorded method) is refused wherever a policy applies", () => {
    expect(realmUseRefusal([academy(policy())], grant({ signedInWith: null }), null, NOW)).toBe(
      "sign_in_method",
    );
    expect(realmUseRefusal([academy(null)], grant({ signedInWith: null }), null, NOW)).toBeNull();
  });

  it("a second factor required later stops a grant whose consent proved none", () => {
    const p = policy({ secondFactor: "everyone" });
    expect(realmUseRefusal([academy(p)], grant(), null, NOW)).toBe("factor_required");
    expect(
      realmUseRefusal([academy(p)], grant({ stepUpAt: new Date(NOW - HOUR) }), null, NOW),
    ).toBeNull();
  });
});

describe("T2 and T5: a write the policy marks needs a fresh factor at the press", () => {
  it("only a realm that marks writes asks; the shortest window, strong where a factor is required", () => {
    expect(writeStepUp([academy(null)])).toEqual({ required: false, minutes: 10, strong: false });
    const marked = policy({ stepUp: { minutes: 5, forRecords: true }, secondFactor: "staff" });
    expect(writeStepUp([academy(marked)])).toEqual({ required: true, minutes: 5, strong: true });
  });

  it("the press is refused without a proof in the window, and a mailed code is not strong", () => {
    const rule = { required: true, minutes: 5, strong: true };
    expect(writePressRefusal(rule, session(), NOW)).toBe("step_up_required");
    expect(
      writePressRefusal(
        rule,
        session({ secondFactor: "email_code", secondFactorAt: iso(NOW - MIN) }),
        NOW,
      ),
    ).toBe("step_up_required");
    expect(
      writePressRefusal(
        rule,
        session({ secondFactor: "totp", secondFactorAt: iso(NOW - MIN) }),
        NOW,
      ),
    ).toBeNull();
    expect(
      writePressRefusal(
        rule,
        session({ secondFactor: "totp", secondFactorAt: iso(NOW - 6 * MIN) }),
        NOW,
      ),
    ).toBe("step_up_required");
    expect(writePressRefusal({ ...rule, required: false }, session(), NOW)).toBeNull();
  });
});

describe("T6: tenant isolation of the rules", () => {
  it("one academy's single sign-on never touches a grant judged by another's realms", () => {
    const other: OAuthRealm = { kind: "academy", id: "ten_b", policy: null, connection: null };
    expect(consentRealmVerdict([other], session(), "o@northside.example", NOW).ok).toBe(true);
    expect(realmUseRefusal([other], grant(), "o@northside.example", NOW)).toBeNull();
  });
});
