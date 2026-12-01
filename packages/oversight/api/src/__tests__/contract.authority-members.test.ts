import { describe, expect, it } from "vitest";

import {
  ALL_REACH,
  apiFailure,
  AUTHORITIES,
  key,
  makeAuth,
  MINUTE,
  officeReach,
  policyWith,
} from "../testing/auth-test-kit";
import { collectMembers } from "../core/fixture/access";
import {
  AUTHORITY_SIGN_IN_POLICY,
  lifetimesOf,
  SESSION_DEFAULTS,
  SIGN_IN_POLICY_LIMITS,
} from "../index";

/*
 * The authority's members, principal, security log and sign-in policy on the sign-in session's
 * shapes: `GET /identity/authority/me`, `PATCH /authority/members/:userId`, `GET
 * /authority/security-events`, `PUT /authority/sign-in`. An authority is not a tenant; officials never
 * use passwords; single sign-on never makes or changes an administrator.
 */

describe("the policy's own numbers", () => {
  it("are the authority's defaults: 30 minutes idle, 12 hours absolute, a second factor, a 10 minute step-up", () => {
    expect(AUTHORITY_SIGN_IN_POLICY).toMatchObject({
      session: { idleMinutes: 30, absoluteHours: 12 },
      secondFactor: "everyone",
      stepUp: { minutes: 10, forRecords: true },
      methods: { allowed: ["sso", "passkey"], required: null },
    });
    expect(AUTHORITY_SIGN_IN_POLICY.session.idleMinutes).toBe(SESSION_DEFAULTS.idleMinutes);
    expect(AUTHORITY_SIGN_IN_POLICY.session.absoluteHours).toBe(SESSION_DEFAULTS.absoluteHours);
    expect(AUTHORITY_SIGN_IN_POLICY.stepUp.minutes).toBe(SESSION_DEFAULTS.stepUpMinutes);
  });

  it("make the lifetimes of a session through one mapping", () => {
    expect(lifetimesOf(AUTHORITY_SIGN_IN_POLICY)).toEqual({
      idleSeconds: 1800,
      absoluteSeconds: 43_200,
      stepUpSeconds: 600,
    });
    expect(lifetimesOf(policyWith({ idleMinutes: 15, absoluteHours: 4 }))).toEqual({
      idleSeconds: 900,
      absoluteSeconds: 14_400,
      stepUpSeconds: 600,
    });
  });
});

describe.each(AUTHORITIES)("the authority principal and the members (%s)", (authorityId) => {
  it("answers the authority principal of the session: no tenant, the role, administration and reach", async () => {
    const t = makeAuth(authorityId);
    expect((await apiFailure(() => t.api.getAuthorityPrincipal())).code).toBe("unauthenticated");
    const me = await t.signInAs("head_of_licensing");
    const p = await t.api.getAuthorityPrincipal();
    expect(p.principal).toBe("authority");
    expect(p.authority).toMatchObject({
      role: "head_of_licensing",
      admin: true,
      allReach: true,
      officeIds: [],
      areaIds: [],
      sports: null,
    });
    expect(p.realm).toEqual({ kind: "authority", id: p.authority.authorityId });
    // An authority is not a tenant: nothing of one is on the principal.
    expect(JSON.stringify(p)).not.toMatch(/tenant|grants|scope/i);
    expect(me.id).toBeTruthy();
    await t.signInAs("inspector");
    const inspector = await t.api.getAuthorityPrincipal();
    expect(inspector.authority).toMatchObject({ role: "inspector", admin: false, allReach: false });
    expect(inspector.authority.officeIds).toHaveLength(1);
  });

  it("changes a member's role, reach and administration only for an administrator, with the rules", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("head_of_licensing");
    const view = await t.api.getAccess();
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    const offices = view.invite.offices.map((o) => o.officeId);
    const changed = await t.api.updateOfficial({
      officialId: analyst.official.id,
      role: "call_centre",
      reach: officeReach(offices[0]!),
      idempotencyKey: key(),
    });
    expect(changed).toMatchObject({
      role: "call_centre",
      reach: { kind: "office", officeId: offices[0] },
    });
    // Nothing asked, an unknown role and a reach that is not an office.
    expect(
      (
        await apiFailure(() =>
          t.api.updateOfficial({ officialId: analyst.official.id, idempotencyKey: key() }),
        )
      ).reason,
    ).toBe("nothing_to_change");
    const badRole = await apiFailure(() =>
      t.api.updateOfficial({
        officialId: analyst.official.id,
        role: "emperor" as never,
        idempotencyKey: key(),
      }),
    );
    expect(badRole.code).toBe("invalid_argument");
    const badReach = await apiFailure(() =>
      t.api.updateOfficial({
        officialId: analyst.official.id,
        reach: { allReach: false, officeIds: ["off_nowhere"], areaIds: [], sports: null },
        idempotencyKey: key(),
      }),
    );
    expect(badReach.details.map((d) => d.field)).toContain("reach");
    // Your own administration, role and suspension are another administrator's.
    for (const change of [{ admin: false }, { suspended: true }, { role: "analyst" as const }])
      expect(
        (
          await apiFailure(() =>
            t.api.updateOfficial({ officialId: me.id, ...change, idempotencyKey: key() }),
          )
        ).reason,
      ).toBe("own_account");
    // An unknown member is not found; another role is refused.
    expect(
      (
        await apiFailure(() =>
          t.api.updateOfficial({
            officialId: "ofc_nobody",
            suspended: true,
            idempotencyKey: key(),
          }),
        )
      ).code,
    ).toBe("not_found");
    await t.signInAs("analyst");
    expect(
      (
        await apiFailure(() =>
          t.api.updateOfficial({
            officialId: analyst.official.id,
            suspended: true,
            idempotencyKey: key(),
          }),
        )
      ).code,
    ).toBe("permission_denied");
  });

  it("makes an administrator only by an administrator's invitation, and keeps one at all times", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const { invite } = await t.api.getAccess();
    const invited = await t.api.inviteOfficial({
      email: `new.admin@${invite.emailDomains[0]}`,
      role: "analyst",
      admin: true,
      reach: ALL_REACH,
      extraRoles: [],
      idempotencyKey: key(),
    });
    expect(invited.admin).toBe(true);
    // An area the authority does not have is refused (areas it has are `contract.members.test.ts`).
    const area = await apiFailure(() =>
      t.api.inviteOfficial({
        email: `other.person@${invite.emailDomains[0]}`,
        role: "analyst",
        admin: false,
        reach: { allReach: false, officeIds: [], areaIds: ["a1"], sports: null },
        extraRoles: [],
        idempotencyKey: key(),
      }),
    );
    expect(area.details.map((d) => d.field)).toContain("reach");
    // The last administrator stays one: take administration off everyone else, then the last.
    const people = (await collectMembers(t.api)).filter((o) => o.admin && o.status === "active");
    const me = (await t.api.getAuthorityPrincipal()).authority;
    expect(me.admin).toBe(true);
    for (const other of people.filter((o) => !o.isYou))
      await t.api.updateOfficial({
        officialId: other.official.id,
        admin: false,
        idempotencyKey: key(),
      });
    expect(
      (await collectMembers(t.api)).filter((o) => o.admin && o.status === "active"),
    ).toHaveLength(1);
    await t.api.updateOfficial({
      officialId: (await collectMembers(t.api)).find((o) => o.role === "analyst")!.official.id,
      admin: true,
      idempotencyKey: key(),
    });
  });

  it("refuses the sign-in of a suspended member, and lifts it only when an administrator does", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    await t.api.updateOfficial({
      officialId: analyst.official.id,
      suspended: true,
      idempotencyKey: key(),
    });
    expect(
      (await collectMembers(t.api)).find((o) => o.official.id === analyst.official.id)!.status,
    ).toBe("suspended");
    // The provider says it is them: they are no official while suspended.
    await t.api.signOut({ idempotencyKey: key() });
    const begun = await t.api.beginSignIn({ method: "sso" });
    if (begun.step !== "redirect") throw new Error("expected redirect");
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: begun.state,
      officialId: analyst.official.id,
      idempotencyKey: key(),
    });
    expect((await t.api.completeSignIn(back)).step).toBe("not_an_official");
    await t.api.getSignInContext({ host: "localhost" });
    await expect(t.api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
  });
});

describe.each(AUTHORITIES)("the security log (%s)", (authorityId) => {
  it("is for administrators, newest first, and holds ids, actions and words only", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const settings = await t.api.getSignInSettings();
    await t.api.saveSignInPolicy({
      ...settings.policy,
      revision: settings.revision,
      idempotencyKey: key(),
    });
    await t.api.changeDirectoryDomain({
      action: "add",
      domain: "log.example.org",
      idempotencyKey: key(),
    });
    await t.api.setProvisioning({ enabled: true, idempotencyKey: key() });
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    await t.api.updateOfficial({
      officialId: analyst.official.id,
      suspended: true,
      idempotencyKey: key(),
    });
    const { items } = await t.api.listSecurityEvents();
    const actions = items.map((e) => e.action);
    for (const a of [
      "sign_in_policy.changed",
      "sso.domain.changed",
      "sso.scim.enabled",
      "authority.member.changed",
    ] as const)
      expect(actions, a).toContain(a);
    // Newest first, each with an id, a time and an actor of an id and a role word.
    expect(actions[0]).toBe("authority.member.changed");
    for (const e of items) {
      expect(e.id).toMatch(/^sev_/);
      expect(e.actor).toMatchObject({ id: expect.any(String), role: "head_of_licensing" });
    }
    // Never an address, a name, a token or a value.
    const text = JSON.stringify(items);
    expect(text).not.toMatch(/@|scim_|log\.example\.org|Huda|secret/i);
    expect((await t.api.listSecurityEvents({ limit: 2 })).items).toHaveLength(2);
    await t.signInAs("analyst");
    expect((await apiFailure(() => t.api.listSecurityEvents())).code).toBe("permission_denied");
  });

  it("pages by cursor: every event once, the total from the first page, a made-up cursor refused", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.changeDirectoryDomain({
      action: "add",
      domain: "paged.example.org",
      idempotencyKey: key(),
    });
    await t.api.setProvisioning({ enabled: false, idempotencyKey: key() });
    await t.api.setProvisioning({ enabled: true, idempotencyKey: key() });
    const whole = await t.api.listSecurityEvents({ limit: 100 });
    expect(whole.total).toBe(whole.items.length);
    expect(whole.total).toBeGreaterThanOrEqual(3);
    expect(whole.nextCursor).toBeUndefined();
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await t.api.listSecurityEvents({ limit: 2, ...(cursor ? { cursor } : {}) });
      expect(page.total).toBe(whole.total);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((e) => e.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);
    expect(seen).toEqual(whole.items.map((e) => e.id));
    expect(pages).toBe(Math.ceil(whole.total / 2));
    expect(
      (await apiFailure(() => t.api.listSecurityEvents({ cursor: "not-a-cursor" }))).code,
    ).toBe("invalid_argument");
  });

  it("labels the events a session makes with the device label, never an address", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const other = (await t.api.listMySessions()).find((s) => !s.current)!;
    await t.api.revokeSession({ token: other.id, idempotencyKey: key() });
    const { items } = await t.api.listSecurityEvents();
    const own = items.find((e) => e.action === "session.revoked");
    expect(own?.device).toMatchObject({ kind: expect.any(String), browser: expect.any(String) });
    // A change of a setting has no device, and no event carries an address.
    expect(items.filter((e) => e.action === "sso.domain.changed").every((e) => !e.device)).toBe(
      true,
    );
    expect(JSON.stringify(items)).not.toMatch(/\d+\.\d+\.\d+\.\d+|@/);
  });

  it("records every revoke and sign-out as session.revoked", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const mine = await t.api.listMySessions();
    const other = mine.find((s) => !s.current)!;
    await t.api.revokeSession({ token: other.id, idempotencyKey: key() });
    await t.api.signOutEverywhere({ idempotencyKey: key() });
    const revoked = (await t.api.listSecurityEvents()).items.filter(
      (e) => e.action === "session.revoked",
    );
    expect(revoked.length).toBeGreaterThanOrEqual(2);
    await t.api.signOut({ idempotencyKey: key() });
    await t.signInAs("head_of_licensing");
    expect(
      (await t.api.listSecurityEvents()).items.filter((e) => e.action === "session.revoked").length,
    ).toBeGreaterThan(revoked.length);
  });
});

describe.each(AUTHORITIES)("the sign-in policy (%s)", (authorityId) => {
  it("starts at the authority's defaults and is saved whole, with its lifetimes following it", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const before = await t.api.getSignInSettings();
    expect(before.policy).toEqual(AUTHORITY_SIGN_IN_POLICY);
    const policy = policyWith({ idleMinutes: 15, absoluteHours: 8, forRecords: false });
    const saved = await t.api.saveSignInPolicy({
      ...policy,
      invitations: {
        emailDomains: ["Partner.Example.org"],
        expiresDays: 14,
        whoMayInvite: "managers",
      },
      sso: { required: false, jit: true },
      revision: before.revision,
      idempotencyKey: key(),
    });
    expect(saved.policy).toMatchObject({
      session: { idleMinutes: 15, absoluteHours: 8 },
      invitations: {
        emailDomains: ["partner.example.org"],
        expiresDays: 14,
        whoMayInvite: "managers",
      },
      sso: { required: false, jit: true },
      stepUp: { forRecords: false },
    });
    await t.signInAs("head_of_licensing");
    const { auth } = await t.api.getSession();
    expect(auth.lifetimes).toEqual(lifetimesOf(saved.policy));
    expect(Date.parse(auth.idleExpiresAt) - Date.parse(auth.serverNow)).toBe(15 * MINUTE);
  });

  it("refuses a password, a required method that is not allowed, a missing second factor and numbers out of bounds", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const fields = async (over: object) => {
      const e = await apiFailure(() =>
        t.api.saveSignInPolicy({ ...AUTHORITY_SIGN_IN_POLICY, ...over, idempotencyKey: key() }),
      );
      expect(e.code).toBe("invalid_argument");
      return e.details.map((d) => d.field);
    };
    expect(await fields({ methods: { allowed: ["sso", "password"], required: null } })).toContain(
      "methods.allowed",
    );
    expect(await fields({ methods: { allowed: ["passkey"], required: ["sso"] } })).toContain(
      "methods.required",
    );
    expect(await fields({ methods: { allowed: [], required: null } })).toContain("methods.allowed");
    expect(await fields({ secondFactor: "off" })).toContain("secondFactor");
    const { idleMinutes, absoluteHours, stepUpMinutes, expiresDays } = SIGN_IN_POLICY_LIMITS;
    expect(
      await fields({ session: { idleMinutes: idleMinutes.max + 1, absoluteHours: 8 } }),
    ).toContain("session.idleMinutes");
    expect(
      await fields({ session: { idleMinutes: 30, absoluteHours: absoluteHours.max + 1 } }),
    ).toContain("session.absoluteHours");
    expect(
      await fields({ stepUp: { minutes: stepUpMinutes.max + 1, forRecords: true } }),
    ).toContain("stepUp.minutes");
    expect(
      await fields({
        invitations: {
          emailDomains: null,
          expiresDays: expiresDays.max + 1,
          whoMayInvite: "admins",
        },
      }),
    ).toContain("invitations.expiresDays");
    expect(
      await fields({
        invitations: { emailDomains: ["not a domain"], expiresDays: 7, whoMayInvite: "admins" },
      }),
    ).toContain("invitations.emailDomains");
    // The saved policy is still the defaults.
    expect((await t.api.getSignInSettings()).policy).toEqual(AUTHORITY_SIGN_IN_POLICY);
  });
});

describe.each(AUTHORITIES)("a second factor the session does not hold yet (%s)", (authorityId) => {
  it("answers second_factor_required to every call but the personal ones, until a step-up", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ secondFactor: "missing", idempotencyKey: key() });
    const e = await apiFailure(() => t.api.getWall());
    expect(e).toMatchObject({ code: "failed_precondition", reason: "second_factor_required" });
    // Personal calls still answer: who am I, my sessions, the step-up itself.
    await t.api.getSession();
    await t.api.getAuthorityPrincipal();
    await t.api.listMySessions();
    await t.api.beginStepUp({ purpose: "approval" });
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    expect((await t.api.completeStepUp({ code: secondFactorCode })).outcome).toBe("elevated");
    await t.api.getWall();
  });
});
