import { describe, expect, it } from "vitest";

import {
  apiFailure,
  AUTHORITIES,
  hostsOf,
  key,
  makeAuth,
  MINUTE,
  START,
  worldOf,
} from "../testing/auth-test-kit";
import { AUTH_REFUSALS, isAuthRefusal, type AuthStep, type OversightApi } from "../index";

/*
 * AUTH, the sign-in flows as contract calls, for both sample authorities. The fixture plays the
 * identity provider, the authenticator and the mailbox through `api.demo`; the rest is the
 * server's rules: a half-done sign-in is its `state`, a refusal is an answer (never a 401), five
 * wrong codes lock for fifteen minutes, ten calls a minute per address.
 */

const step = <K extends AuthStep["step"]>(s: AuthStep, kind: K) => {
  expect(s.step).toBe(kind);
  return s as Extract<AuthStep, { step: K }>;
};

async function samples(api: OversightApi) {
  return api.demo!.getDemoAuthSamples();
}

async function ssoRedirect(api: OversightApi, returnTo?: string) {
  return step(await api.beginSignIn({ method: "sso", returnTo }), "redirect");
}

describe.each(AUTHORITIES)("sign-in by the authority's provider (%s)", (authorityId) => {
  it("answers a redirect, then signs in on the provider's return", async () => {
    const t = makeAuth(authorityId);
    const redirect = await ssoRedirect(t.api, "/requests");
    expect(redirect.url).toMatch(/^https:\/\/sso\./);
    expect(redirect.url).toContain(`state=${redirect.state}`);
    expect(redirect.url).toContain(encodeURIComponent("/auth/callback"));
    const profile = worldOf(authorityId).profile;
    expect(profile.signInMethods.some((m) => m.key === redirect.provider)).toBe(true);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: redirect.state,
      idempotencyKey: key(),
    });
    const done = step(await t.api.completeSignIn(back), "signed_in");
    expect(done.returnTo).toBe("/requests");
    const { auth } = await t.api.getSession();
    expect(auth.method).toBe("sso");
    expect(auth.secondFactor).toBe(false);
  });

  it("answers the first outcome again when the callback page is reloaded", async () => {
    const t = makeAuth(authorityId);
    const redirect = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: redirect.state,
      idempotencyKey: key(),
    });
    await t.api.completeSignIn(back);
    expect((await t.api.completeSignIn(back)).step).toBe("signed_in");
    // Once the session is gone, the same state is no longer good.
    await t.api.signOut({ idempotencyKey: key() });
    expect((await t.api.completeSignIn(back)).step).toBe("sso_failed");
  });

  it("drops a return to another address", async () => {
    const t = makeAuth(authorityId);
    for (const bad of ["https://evil.example/x", "//evil.example", "\\\\evil", "requests"]) {
      const redirect = await ssoRedirect(t.api, bad);
      const back = await t.api.demo!.answerAsIdentityProvider({
        state: redirect.state,
        idempotencyKey: key(),
      });
      const done = step(await t.api.completeSignIn(back), "signed_in");
      expect(done.returnTo).toBeUndefined();
      await t.api.signOut({ idempotencyKey: key() });
    }
  });

  it("refuses a method the authority does not offer", async () => {
    const t = makeAuth(authorityId);
    const e = await apiFailure(() => t.api.beginSignIn({ method: "sso", provider: "nope" }));
    expect(e.code).toBe("invalid_argument");
    expect(e.details[0]!.field).toBe("provider");
    expect((await apiFailure(() => t.api.beginSignIn({ method: "fax" as never }))).code).toBe(
      "invalid_argument",
    );
  });

  it("says sso_failed for a refusal, a bad code, an unknown state and a callback error", async () => {
    const t = makeAuth(authorityId);
    const a = await ssoRedirect(t.api);
    const refused = await t.api.demo!.answerAsIdentityProvider({
      state: a.state,
      outcome: "failed",
      idempotencyKey: key(),
    });
    expect(refused.error).toBe("access_denied");
    const failed = step(await t.api.completeSignIn(refused), "sso_failed");
    expect(failed.reference).toMatch(/^AUTH-/);

    const b = await ssoRedirect(t.api);
    await t.api.demo!.answerAsIdentityProvider({ state: b.state, idempotencyKey: key() });
    expect((await t.api.completeSignIn({ state: b.state, code: "forged" })).step).toBe(
      "sso_failed",
    );
    // The state was used up by the failure: even the real code no longer works.
    expect((await t.api.completeSignIn({ state: "st_nope", code: "x" })).step).toBe("sso_failed");
    const c = await ssoRedirect(t.api);
    expect((await t.api.completeSignIn({ state: c.state, error: "access_denied" })).step).toBe(
      "sso_failed",
    );
    // No session was made by any of it.
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
  });

  it("says not_an_official for an account no official is", async () => {
    const t = makeAuth(authorityId);
    const r = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: r.state,
      outcome: "no_role",
      idempotencyKey: key(),
    });
    const refused = step(await t.api.completeSignIn(back), "not_an_official");
    expect(refused.account).toContain("•••@");
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
  });

  it("runs a sign-in out after ten minutes: session_expired, sign_in_timed_out", async () => {
    const t = makeAuth(authorityId);
    const r = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: r.state,
      idempotencyKey: key(),
    });
    t.advance(11 * MINUTE);
    const late = step(await t.api.completeSignIn(back), "session_expired");
    expect(late.cause).toBe("sign_in_timed_out");
  });

  it("signs in as the official the provider named", async () => {
    const t = makeAuth(authorityId);
    const officials = await t.api.demo!.listDemoOfficials();
    const wanted = officials.find((o) => o.role === "inspector")!;
    const r = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: r.state,
      officialId: wanted.id,
      idempotencyKey: key(),
    });
    await t.api.completeSignIn(back);
    expect((await t.api.getSession()).official.id).toBe(wanted.id);
    // An official the authority does not have is not an official.
    const r2 = await ssoRedirect(t.api);
    await expect(
      t.api.demo!.answerAsIdentityProvider({
        state: r2.state,
        officialId: "off_nobody",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe.each(AUTHORITIES)("second factor (%s)", (authorityId) => {
  async function toSecondFactor(t: ReturnType<typeof makeAuth>) {
    const r = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: r.state,
      outcome: "second_factor",
      idempotencyKey: key(),
    });
    return step(await t.api.completeSignIn(back), "second_factor_required");
  }

  it("asks for the second factor, and signs in with it", async () => {
    const t = makeAuth(authorityId);
    const asked = await toSecondFactor(t);
    expect(asked.attemptsLeft).toBe(5);
    expect(asked.codeLength).toBe(6);
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
    const { secondFactorCode } = await samples(t.api);
    step(
      await t.api.submitSecondFactor({ state: asked.state, code: secondFactorCode }),
      "signed_in",
    );
    const { auth } = await t.api.getSession();
    expect(auth.secondFactor).toBe(true);
    expect(auth.method).toBe("sso");
  });

  it("counts down attempts left, then locks for 15 minutes", async () => {
    const t = makeAuth(authorityId);
    const asked = await toSecondFactor(t);
    const left: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const s = step(
        await t.api.submitSecondFactor({ state: asked.state, code: "000000" }),
        "second_factor_required",
      );
      expect(s.wrong).toBe(true);
      left.push(s.attemptsLeft);
    }
    expect(left).toEqual([4, 3, 2, 1]);
    const locked = step(
      await t.api.submitSecondFactor({ state: asked.state, code: "000000" }),
      "locked",
    );
    expect(locked.reason).toBe("too_many_attempts");
    expect(Date.parse(locked.until)).toBe(START + 15 * MINUTE);
    // Even the right code does not work while locked, and a new sign-in is locked too.
    const { secondFactorCode } = await samples(t.api);
    expect(
      (
        await t.api
          .submitSecondFactor({ state: asked.state, code: secondFactorCode })
          .catch((e) => e)
      ).code,
    ).toBe("failed_precondition");
    const r = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: r.state,
      outcome: "second_factor",
      idempotencyKey: key(),
    });
    expect((await t.api.completeSignIn(back)).step).toBe("locked");
    // After 15 minutes the account is open again, with five attempts.
    t.advance(15 * MINUTE + 1000);
    const again = await toSecondFactor(t);
    expect(again.attemptsLeft).toBe(5);
    step(
      await t.api.submitSecondFactor({ state: again.state, code: secondFactorCode }),
      "signed_in",
    );
  });

  it("keeps the lock's audit line for the official it locked", async () => {
    const t = makeAuth(authorityId);
    const officials = await t.api.demo!.listDemoOfficials();
    const target = officials.find((o) => o.role === "head_of_licensing")!;
    const r = await ssoRedirect(t.api);
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: r.state,
      outcome: "second_factor",
      officialId: target.id,
      idempotencyKey: key(),
    });
    const asked = step(await t.api.completeSignIn(back), "second_factor_required");
    for (let i = 0; i < 5; i += 1)
      await t.api.submitSecondFactor({ state: asked.state, code: "111111" });
    await t.signInAs("auditor");
    const log = await t.api.listAuditEntries({ kind: "sign_in", limit: 100 });
    expect(log.items.some((e) => e.what.key === "locked_after_attempts")).toBe(true);
  });

  it("answers state_expired for a state that is unknown or ran out", async () => {
    const t = makeAuth(authorityId);
    const e = await apiFailure(() => t.api.submitSecondFactor({ state: "st_none", code: "1" }));
    expect(e.code).toBe("failed_precondition");
    expect(e.reason).toBe("state_expired");
    const asked = await toSecondFactor(t);
    t.advance(11 * MINUTE);
    const late = await apiFailure(() =>
      t.api.submitSecondFactor({ state: asked.state, code: "1" }),
    );
    expect(late.reason).toBe("state_expired");
  });
});

describe.each(AUTHORITIES)("sign-in with a passkey (%s)", (authorityId) => {
  it("signs in with the sample official's own passkey", async () => {
    const t = makeAuth(authorityId);
    const begun = step(await t.api.beginPasskeyAuthentication(), "passkey");
    expect(begun.options.userVerification).toBe("required");
    expect(begun.options.allowCredentials).toEqual([]);
    const assertion = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      idempotencyKey: key(),
    });
    step(
      await t.api.finishPasskeyAuthentication({ state: begun.state, credential: assertion }),
      "signed_in",
    );
    const { auth } = await t.api.getSession();
    expect(auth.method).toBe("passkey");
    // A passkey with user verification is a second factor in itself.
    expect(auth.secondFactor).toBe(true);
  });

  it("names the person's passkeys when an address is given, and none for an address nobody uses", async () => {
    const t = makeAuth(authorityId);
    const officials = await t.api.demo!.listDemoOfficials();
    const target = officials.find((o) => o.role === "head_of_licensing")!;
    // The sample's work address is first.last at the authority's domain.
    const domain = hostsOf(authorityId).officials.replace(/^oversight\./, "");
    expect(domain).toContain(".example");
    const known = step(
      await t.api.beginSignIn({
        method: "passkey",
        email: `${target.name.en
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => !/^(dr|mr|ms|mrs)\.?$/.test(w))
          .join(".")}@${domain}`,
      }),
      "passkey",
    );
    const unknown = step(
      await t.api.beginPasskeyAuthentication({ email: "nobody.here@nowhere.example" }),
      "passkey",
    );
    expect(unknown.options.allowCredentials).toEqual([]);
    // The two answers have the same shape: nothing says which address exists.
    expect(Object.keys(unknown.options).sort()).toEqual(Object.keys(known.options).sort());
  });

  it("says passkey_failed for an unknown credential, a wrong challenge and a used state", async () => {
    const t = makeAuth(authorityId);
    const begun = step(await t.api.beginPasskeyAuthentication(), "passkey");
    const stranger = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      credentialId: "pk_not_registered",
      idempotencyKey: key(),
    });
    const failed = step(
      await t.api.finishPasskeyAuthentication({ state: begun.state, credential: stranger }),
      "passkey_failed",
    );
    expect(failed.reference).toMatch(/^AUTH-/);
    // A state is used up by an attempt.
    const b2 = step(await t.api.beginPasskeyAuthentication(), "passkey");
    const good = await t.api.demo!.simulateAuthenticator({
      state: b2.state,
      idempotencyKey: key(),
    });
    const forged = {
      ...good,
      response: { ...good.response, clientDataJSON: "fx:some-other-challenge" },
    };
    expect(
      (await t.api.finishPasskeyAuthentication({ state: b2.state, credential: forged })).step,
    ).toBe("passkey_failed");
    expect(
      (await t.api.finishPasskeyAuthentication({ state: b2.state, credential: good })).step,
    ).toBe("passkey_failed");
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
  });

  it("runs a passkey sign-in out after ten minutes", async () => {
    const t = makeAuth(authorityId);
    const begun = step(await t.api.beginPasskeyAuthentication(), "passkey");
    const assertion = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      idempotencyKey: key(),
    });
    t.advance(11 * MINUTE);
    const late = step(
      await t.api.finishPasskeyAuthentication({ state: begun.state, credential: assertion }),
      "session_expired",
    );
    expect(late.cause).toBe("sign_in_timed_out");
  });
});

describe.each(AUTHORITIES)(
  "a code by e-mail only enrols or recovers a passkey (%s)",
  (authorityId) => {
    it("never opens a session: not a password, not a code, not an invitation", async () => {
      const t = makeAuth(authorityId);
      for (const method of ["password", "code", "invitation", "email_link"] as const) {
        const e = await apiFailure(() =>
          t.api.beginSignIn({ method: method as never, email: "someone@somewhere.example" }),
        );
        expect(e.code, method).toBe("invalid_argument");
        expect(e.details[0]!.field, method).toBe("method");
      }
      await expect(t.api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
    });

    it("recovers a passkey: the right code saves one, makes no session, and the passkey signs in", async () => {
      const t = makeAuth(authorityId);
      const officials = await t.api.demo!.listDemoOfficials();
      const target = officials.find((o) => o.role === "analyst")!;
      const domain = hostsOf(authorityId).officials.replace(/^oversight\./, "");
      const email = `${target.name.en
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => !/^(dr|mr|ms|mrs)\.?$/.test(w))
        .join(".")}@${domain}`;
      const asked = step(
        await t.api.beginSignIn({ method: "passkey", email, recover: true }),
        "code",
      );
      const { emailedCode } = await samples(t.api);
      step(
        await t.api.completeSignIn({ state: asked.state, code: emailedCode }),
        "passkey_enrolled",
      );
      // The code opened nothing.
      await expect(t.api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
      // A reload of the same page answers the same.
      step(
        await t.api.completeSignIn({ state: asked.state, code: emailedCode }),
        "passkey_enrolled",
      );
      // The way in is the passkey.
      const begun = step(await t.api.beginPasskeyAuthentication({ email }), "passkey");
      const assertion = await t.api.demo!.simulateAuthenticator({
        state: begun.state,
        idempotencyKey: key(),
      });
      step(
        await t.api.finishPasskeyAuthentication({ state: begun.state, credential: assertion }),
        "signed_in",
      );
      const me = await t.api.getSession();
      expect(me.auth.method).toBe("passkey");
    });

    it("asks a code for an address, and the right code of a stranger signs in to nothing", async () => {
      const t = makeAuth(authorityId);
      const asked = step(
        await t.api.beginSignIn({
          method: "passkey",
          email: "someone@somewhere.example",
          recover: true,
        }),
        "code",
      );
      expect(asked.sentTo).toBe("s•••@somewhere.example");
      expect(asked.codeLength).toBe(6);
      expect(Date.parse(asked.expiresAt)).toBe(START + 10 * MINUTE);
      // A real address that is not an official signs in to nothing, but only at the end.
      const { emailedCode } = await samples(t.api);
      step(
        await t.api.completeSignIn({ state: asked.state, code: emailedCode }),
        "not_an_official",
      );
    });

    it("refuses a malformed address", async () => {
      const t = makeAuth(authorityId);
      const e = await apiFailure(() =>
        t.api.beginSignIn({ method: "passkey", email: "not-an-address", recover: true }),
      );
      expect(e.code).toBe("invalid_argument");
      expect(e.details[0]!.field).toBe("email");
    });

    it("counts wrong codes and locks after five", async () => {
      const t = makeAuth(authorityId);
      const asked = step(
        await t.api.beginSignIn({
          method: "passkey",
          email: "someone@somewhere.example",
          recover: true,
        }),
        "code",
      );
      const left: (number | undefined)[] = [];
      for (let i = 0; i < 4; i += 1) {
        const s = step(await t.api.completeSignIn({ state: asked.state, code: "999999" }), "code");
        expect(s.wrong).toBe(true);
        left.push(s.attemptsLeft);
      }
      expect(left).toEqual([4, 3, 2, 1]);
      expect((await t.api.completeSignIn({ state: asked.state, code: "999999" })).step).toBe(
        "locked",
      );
    });

    it("locks the account of a real official after five wrong codes, whatever the state", async () => {
      const t = makeAuth(authorityId);
      const officials = await t.api.demo!.listDemoOfficials();
      const target = officials.find((o) => o.role === "analyst")!;
      const domain = hostsOf(authorityId).officials.replace(/^oversight\./, "");
      const email = `${target.name.en
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => !/^(dr|mr|ms|mrs)\.?$/.test(w))
        .join(".")}@${domain}`;
      const first = step(
        await t.api.beginSignIn({ method: "passkey", email, recover: true }),
        "code",
      );
      expect(first.attemptsLeft).toBe(5);
      for (let i = 0; i < 4; i += 1)
        step(await t.api.completeSignIn({ state: first.state, code: "000001" }), "code");
      // The count belongs to the account: a new sign-in for it starts with one attempt left.
      const second = step(
        await t.api.beginSignIn({ method: "passkey", email, recover: true }),
        "code",
      );
      expect(second.attemptsLeft).toBe(1);
      const locked = step(
        await t.api.completeSignIn({ state: second.state, code: "000002" }),
        "locked",
      );
      expect(Date.parse(locked.until)).toBe(START + 15 * MINUTE);
      // A new sign-in for the same account is locked at once, with the time it ends.
      expect(
        step(await t.api.beginSignIn({ method: "passkey", email, recover: true }), "locked").until,
      ).toBe(locked.until);
      t.advance(16 * MINUTE);
      expect(
        step(await t.api.beginSignIn({ method: "passkey", email, recover: true }), "code")
          .attemptsLeft,
      ).toBe(5);
    });
  },
);

describe.each(AUTHORITIES)("limits and hosts (%s)", (authorityId) => {
  it("allows ten sign-in calls a minute, then answers resource_exhausted with a wait", async () => {
    const t = makeAuth(authorityId);
    for (let i = 0; i < 10; i += 1) await t.api.beginSignIn({ method: "sso" });
    const e = await apiFailure(() => t.api.beginSignIn({ method: "sso" }));
    expect(e.code).toBe("resource_exhausted");
    expect(e.reason).toBe("sign_in_rate_limit");
    expect(e.retryAfterSeconds).toBeGreaterThan(0);
    expect(e.retryAfterSeconds).toBeLessThanOrEqual(60);
    // The window moves with the clock.
    t.advance(61_000);
    await t.api.beginSignIn({ method: "sso" });
  });

  it("answers unknown_host on a host no authority serves", async () => {
    const t = makeAuth(authorityId, { host: "stranger.example" });
    const refused = step(await t.api.beginSignIn({ method: "sso" }), "unknown_host");
    expect(refused.host).toBe("stranger.example");
    expect((await t.api.beginPasskeyAuthentication()).step).toBe("unknown_host");
    expect((await t.api.completeSignIn({ state: "x" })).step).toBe("unknown_host");
  });

  it("opens on the authority's own host", async () => {
    makeAuth(authorityId);
    const own = makeAuth(authorityId, { host: hostsOf(authorityId).officials });
    expect((await own.api.beginSignIn({ method: "sso" })).step).toBe("redirect");
  });

  it("keeps every refusal an answer: none is a 401, all are listed", async () => {
    expect(AUTH_REFUSALS).toEqual([
      "locked",
      "invitation_expired",
      "invitation_used",
      "unknown_host",
      "not_an_official",
      "sso_failed",
      "passkey_failed",
      "session_expired",
    ]);
    const t = makeAuth(authorityId);
    const r = await ssoRedirect(t.api);
    const refused = await t.api.completeSignIn({ state: r.state, error: "x" });
    expect(isAuthRefusal(refused)).toBe(true);
    expect(isAuthRefusal({ step: "signed_in" })).toBe(false);
  });
});

describe.each(AUTHORITIES)("a host's sign-in context (%s)", (authorityId) => {
  it("names the authority a host serves, and which of its addresses it is", async () => {
    const t = makeAuth(authorityId);
    const world = worldOf(authorityId);
    for (const surface of ["officials", "register", "portal"] as const) {
      const found = await t.api.getSignInContext({ host: world.authority.hosts[surface] });
      expect(found.outcome).toBe("found");
      if (found.outcome !== "found") throw new Error("unreachable");
      expect(found.realm).toEqual({
        kind: "authority",
        name: world.authority.name,
        shortName: world.authority.shortName,
        surface,
      });
      expect(found.host).toBe(world.authority.hosts[surface]);
      expect(found.languages).toEqual(world.profile.languages);
      expect(found.defaultLocale).toBe(world.profile.languages[0]);
      expect(found.environment).toBe("beta");
    }
  });

  it("carries presentation-safe fields only: no jurisdiction profile, no official, no id", async () => {
    const t = makeAuth(authorityId);
    const world = worldOf(authorityId);
    const found = await t.api.getSignInContext({ host: world.authority.hosts.officials });
    if (found.outcome !== "found") throw new Error("unreachable");
    expect(Object.keys(found).sort()).toEqual(
      [
        "brand",
        "copy",
        "defaultLocale",
        "discovery",
        "environment",
        "host",
        "languages",
        "legal",
        "methods",
        "outcome",
        "realm",
      ].sort(),
    );
    const text = JSON.stringify(found);
    // The profile stays behind the session: the floor, the appeal windows, the fine schedule, the
    // Assistant's processing, the areas, the offices, the emergency numbers.
    for (const word of [
      "minCount",
      "rateBase",
      "appealWindowDays",
      "appealDecisionDays",
      "fineSchedule",
      "fineCurrency",
      "processedIn",
      "assistant",
      "emergencyNumbers",
      "dataRegion",
      "areas",
      "offices",
      "organisation",
    ])
      expect(text, word).not.toContain(`"${word}"`);
    expect(text).not.toMatch(/"can"|"reach"|"official"|"id"/);
    expect(JSON.stringify(world.profile.enforcement.fineSchedule)).not.toBe("null");
    expect(found.realm.shortName).toBe(world.authority.shortName);
    // Methods: single sign-on buttons by label and protocol, never an issuer, address or secret.
    expect(found.methods.allowed).toEqual(["sso", "passkey"]);
    expect(found.methods.required).toEqual(["sso"]);
    expect(found.methods.sso).toEqual(
      world.profile.signInMethods.map((m) => ({ key: m.key, label: m.label, protocol: m.kind })),
    );
    // Officials never use passwords: no such method is offered or can be required.
    expect(JSON.stringify(found.methods)).not.toMatch(/password|code|link|google|apple/i);
    expect(found.discovery).toBe(true);
    expect(found.copy.heading.en).toContain(world.authority.shortName);
    expect(found.legal.length).toBeGreaterThan(0);
  });

  it("gives the accent and the crest only once the brand is published", async () => {
    const t = makeAuth(authorityId);
    const world = worldOf(authorityId);
    const host = world.authority.hosts.officials;
    const published = await t.api.getSignInContext({ host });
    if (published.outcome !== "found") throw new Error("unreachable");
    expect(published.brand.accent).toBe(world.authority.brand.colour);
    expect(published.brand.logoUrl).toBe(world.authority.brand.crest?.light ?? null);
    expect(published.brand.logoDarkUrl).toBe(world.authority.brand.crest?.dark ?? null);
    await t.api.demo!.setDemoShow({ show: "brandNotPublished", on: true, idempotencyKey: key() });
    const draft = await t.api.getSignInContext({ host });
    if (draft.outcome !== "found") throw new Error("unreachable");
    // Until the authority publishes, the page keeps the Academorix look.
    expect(draft.brand).toEqual({ accent: null, logoUrl: null, logoDarkUrl: null });
  });

  it("answers unknown_host with every other field null, for a host no authority serves", async () => {
    const t = makeAuth(authorityId);
    const none = await t.api.getSignInContext({ host: "nobody.example" });
    expect(none).toEqual({
      outcome: "unknown_host",
      realm: null,
      brand: null,
      copy: null,
      languages: null,
      defaultLocale: null,
      methods: null,
      discovery: null,
      legal: null,
      environment: null,
      host: null,
    });
    // It never says which hosts exist: an empty and a malformed host answer the same.
    expect(await t.api.getSignInContext({ host: "" })).toEqual(none);
  });

  it("serves another authority's own host with that authority's words, cleaned of case and port", async () => {
    const t = makeAuth(authorityId);
    const other = AUTHORITIES.find((a) => a !== authorityId)!;
    const host = hostsOf(other).officials;
    const found = await t.api.getSignInContext({ host: `${host.toUpperCase()}:443` });
    if (found.outcome !== "found") throw new Error("unreachable");
    expect(found.realm.shortName).toBe(worldOf(other).authority.shortName);
    expect(found.host).toBe(host);
  });

  it("needs no session, and the profile is behind one", async () => {
    const t = makeAuth(authorityId);
    expect((await t.api.getSignInContext({ host: "localhost:3400" })).outcome).toBe("found");
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
    await t.signInAs("head_of_licensing");
    const session = await t.api.getSession();
    expect(session.profile.minCount).toBeGreaterThanOrEqual(6);
    expect(session.profile.appealWindowDays.fine).toBeGreaterThan(0);
    expect(session.profile.enforcement.measureMaxMonths.ban).toBeGreaterThan(0);
  });
});
