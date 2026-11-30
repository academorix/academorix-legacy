import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, key, makeAuth, MINUTE, START } from "../testing/auth-test-kit";
import { OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES, type PortalSignInStep } from "../index";

/*
 * AUTH, the academy portal's session. The portal has no login of its own: it receives a hand-off
 * from the academy's own Academorix sign-in, carrying the academy and the role. The fixture plays
 * that sign-in through `api.demo.answerAsIdentityProvider`.
 */

const step = <K extends PortalSignInStep["step"]>(s: PortalSignInStep, kind: K) => {
  expect(s.step).toBe(kind);
  return s as Extract<PortalSignInStep, { step: K }>;
};

describe("registries", () => {
  it("puts the portal's session calls in the portal domain", () => {
    for (const call of [
      "getPortalSession",
      "beginPortalSignIn",
      "completePortalSignIn",
      "extendPortalSession",
      "signOutPortal",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("portal");
    expect(OVERSIGHT_WRITES).toContain("signOutPortal");
  });
});

describe.each(AUTHORITIES)("the portal's session (%s)", (authorityId) => {
  async function signInPortal(
    t: ReturnType<typeof makeAuth>,
    answer: { academyId?: string; role?: "owner" | "admin" } = {},
    returnTo?: string,
  ) {
    const begun = step(await t.api.beginPortalSignIn({ returnTo }), "handoff");
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: begun.state,
      ...answer,
      idempotencyKey: key(),
    });
    return { begun, done: await t.api.completePortalSignIn(back) };
  }

  it("is a hand-off from the academy's own sign-in, not a login", async () => {
    const t = makeAuth(authorityId);
    const begun = step(await t.api.beginPortalSignIn(), "handoff");
    expect(begun.url).toMatch(/^https:\/\/accounts\./);
    expect(begun.url).toContain("audience=");
    expect(begun.url).toContain(`state=${begun.state}`);
    expect(Date.parse(begun.expiresAt)).toBe(START + 10 * MINUTE);
    // No password, code or method is asked here: the call takes no credential at all.
    expect(Object.keys(begun).sort()).toEqual(["expiresAt", "state", "step", "url"]);
  });

  it("opens a session for the academy and role the hand-off carries", async () => {
    const t = makeAuth(authorityId);
    const { done } = await signInPortal(t, {}, "/portal/report");
    const signed = step(done, "signed_in");
    expect(signed.role).toBe("owner");
    expect(signed.returnTo).toBe("/portal/report");
    const session = await t.api.getPortalSession();
    expect(session.via).toBe("academy_identity");
    expect(session.academy).toEqual(signed.academy);
    expect(session.role).toBe("owner");
    expect(session.person.initials).toBeTruthy();
    expect(session.authority.shortName).toBeTruthy();
    expect(Date.parse(session.expiresAt) - START).toBe(12 * 3_600_000);
    expect(Date.parse(session.idleExpiresAt) - START).toBe(30 * MINUTE);
    expect(Date.parse(session.serverNow)).toBe(START);
    // It is not an official's session.
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
  });

  it("carries the role the academy's identity names (an admin of the academy)", async () => {
    const t = makeAuth(authorityId);
    const viewers = await t.api.demo!.listAcademyViewers();
    const admin = viewers.find((v) => v.role === "admin")!;
    expect(admin).toBeDefined();
    const { done } = await signInPortal(t, { academyId: admin.academyId, role: "admin" });
    expect(step(done, "signed_in").role).toBe("admin");
    expect((await t.api.getPortalSession()).role).toBe("admin");
  });

  it("answers not_an_academy_owner for an account with no academy, handoff_failed for a refusal", async () => {
    const t = makeAuth(authorityId);
    const a = await signInPortal(t);
    await t.api.signOutPortal({ idempotencyKey: key() });
    expect(a.done.step).toBe("signed_in");

    const b = step(await t.api.beginPortalSignIn(), "handoff");
    const back = await t.api.demo!.answerAsIdentityProvider({
      state: b.state,
      outcome: "no_role",
      idempotencyKey: key(),
    });
    expect((await t.api.completePortalSignIn(back)).step).toBe("not_an_academy_owner");

    const c = step(await t.api.beginPortalSignIn(), "handoff");
    const refused = await t.api.demo!.answerAsIdentityProvider({
      state: c.state,
      outcome: "failed",
      idempotencyKey: key(),
    });
    const failed = step(await t.api.completePortalSignIn(refused), "handoff_failed");
    expect(failed.reference).toMatch(/^AUTH-/);
    expect((await t.api.completePortalSignIn({ state: "st_x", code: "y" })).step).toBe(
      "handoff_failed",
    );
  });

  it("answers unauthenticated with no portal session, and says why once one ended", async () => {
    const t = makeAuth(authorityId);
    const none = await apiFailure(() => t.api.getPortalSession());
    expect(none.code).toBe("unauthenticated");
    expect(none.reason).toBeUndefined();
    await signInPortal(t);
    t.advance(31 * MINUTE);
    expect((await apiFailure(() => t.api.getPortalSession())).reason).toBe("session_idle");
    expect((await apiFailure(() => t.api.extendPortalSession())).reason).toBe("session_idle");
  });

  it("keeps the portal open for the person who acts, up to the absolute end", async () => {
    const t = makeAuth(authorityId);
    await signInPortal(t);
    t.advance(25 * MINUTE);
    const extended = await t.api.extendPortalSession();
    expect(Date.parse(extended.idleExpiresAt) - t.clock.now).toBe(30 * MINUTE);
    t.advance(25 * MINUTE);
    expect((await t.api.getPortalSession()).academy.id).toBe(extended.academy.id);
  });

  it("signs out of the portal only: the official's session stays", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await signInPortal(t);
    const k = key();
    await t.api.signOutPortal({ idempotencyKey: k });
    await t.api.signOutPortal({ idempotencyKey: k });
    expect((await apiFailure(() => t.api.getPortalSession())).code).toBe("unauthenticated");
    expect((await t.api.getSession()).official.role).toBe("head_of_licensing");
  });

  it("answers unknown_host on a host no authority serves, and clears with the reset", async () => {
    const stranger = makeAuth(authorityId, { host: "stranger.example" });
    expect(step(await stranger.api.beginPortalSignIn(), "unknown_host").host).toBe(
      "stranger.example",
    );
    const t = makeAuth(authorityId);
    await signInPortal(t);
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    expect((await apiFailure(() => t.api.getPortalSession())).code).toBe("unauthenticated");
  });
});
