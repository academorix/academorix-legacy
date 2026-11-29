import { describe, expect, it } from "vitest";

import {
  act,
  apiFailure,
  AUTHORITIES,
  HOUR,
  key,
  makeAuth,
  MINUTE,
  reasonOf,
  START,
} from "../testing/auth-test-kit";
import { SESSION_DEFAULTS } from "../index";

/*
 * AUTH, the session's shape and lifetimes (SESSION domain), for both sample authorities: the
 * answer says how the session was made and when it ends, an expired session answers
 * `unauthenticated` with the reason, and only a person acting keeps one open.
 */

describe.each(AUTHORITIES)("session shape and lifetimes (%s)", (authorityId) => {
  it("describes the session: method, lifetimes, step-up, device", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const { auth } = await t.api.getSession();
    expect(auth.method).toBe("sso");
    expect(auth.sessionId).toMatch(/^ses_/);
    expect(Date.parse(auth.signedInAt)).toBe(START);
    expect(Date.parse(auth.serverNow)).toBe(START);
    expect(Date.parse(auth.idleExpiresAt) - START).toBe(SESSION_DEFAULTS.idleMinutes * MINUTE);
    expect(Date.parse(auth.expiresAt) - START).toBe(SESSION_DEFAULTS.absoluteHours * HOUR);
    expect(auth.lifetimes).toEqual({
      idleSeconds: 30 * 60,
      absoluteSeconds: 12 * 3600,
      stepUpSeconds: 10 * 60,
    });
    expect(auth.device.kind).toBe("desktop");
    // Every sign-in of the demo counts as just verified until a screen asks for a step-up.
    expect(auth.authLevel).toBe("elevated");
    expect(auth.stepUpUntil).not.toBeNull();
    expect(Date.parse(auth.stepUpUntil!)).toBeGreaterThan(START);
  });

  it("keeps the idle end inside the absolute end", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    // Keep acting until the absolute end is closer than the idle lifetime.
    while (t.clock.now < START + 12 * HOUR - 20 * MINUTE) {
      t.advance(25 * MINUTE);
      await act(t.api);
    }
    const { auth } = await t.api.getSession();
    expect(Date.parse(auth.idleExpiresAt)).toBe(Date.parse(auth.expiresAt));
  });

  it("takes the absolute lifetime from the authority's sign-in policy", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const settings = await t.api.getSignInSettings();
    await t.api.saveSignInPolicy({
      ...settings.policy,
      session: { ...settings.policy.session, absoluteHours: 4 },
      revision: settings.revision,
      idempotencyKey: key(),
    });
    await t.signInAs("head_of_licensing", 0);
    const { auth } = await t.api.getSession();
    expect(auth.lifetimes.absoluteSeconds).toBe(4 * 3600);
    expect(Date.parse(auth.expiresAt) - START).toBe(4 * HOUR);
  });

  it("ends an idle session: unauthenticated, reason session_idle, on every call", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    t.advance(31 * MINUTE);
    const e = await apiFailure(() => t.api.getSession());
    expect(e.code).toBe("unauthenticated");
    expect(e.reason).toBe("session_idle");
    expect(reasonOf(await apiFailure(() => t.api.getWall()))).toBe("session_idle");
    // The next sign-in is a new session.
    await t.signInAs("head_of_licensing");
    expect((await t.api.getSession()).auth.sessionId).toMatch(/^ses_/);
  });

  it("ends a session at its absolute end, whatever the person does", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    for (let i = 0; i < 23; i += 1) {
      t.advance(29 * MINUTE);
      await act(t.api);
    }
    // 11 h 7 min in, still open because each write moved the idle end.
    expect((await t.api.getSession()).auth.authLevel).toBeDefined();
    t.advance(60 * MINUTE);
    const e = await apiFailure(() => t.api.getSession());
    expect(e.code).toBe("unauthenticated");
    expect(e.reason).toBe("session_expired");
  });

  it("moves the idle end on a write and never on a read", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    t.advance(20 * MINUTE);
    // Reads (a screen polling) do not keep the session open.
    await t.api.getWall();
    await t.api.getSession();
    const afterReads = (await t.api.getSession()).auth;
    expect(Date.parse(afterReads.idleExpiresAt) - START).toBe(30 * MINUTE);
    // A write is the person acting.
    await act(t.api);
    const afterWrite = (await t.api.getSession()).auth;
    expect(Date.parse(afterWrite.idleExpiresAt) - t.clock.now).toBe(30 * MINUTE);
    t.advance(29 * MINUTE);
    await t.api.getSession();
  });

  it("answers a plain unauthenticated (no reason) when nobody signed in or signed out", async () => {
    const t = makeAuth(authorityId);
    const none = await apiFailure(() => t.api.getSession());
    expect(none.code).toBe("unauthenticated");
    expect(none.reason).toBeUndefined();
    await t.signInAs("head_of_licensing");
    await t.api.signOut({ idempotencyKey: key() });
    const out = await apiFailure(() => t.api.getSession());
    expect(out.code).toBe("unauthenticated");
    expect(out.reason).toBeUndefined();
  });

  it("lets the app's demo wiring turn the idle lifetime off: the idle end is the absolute end", async () => {
    const t = makeAuth(authorityId, { idleTimeout: false });
    await t.signInAs("head_of_licensing");
    const { auth } = await t.api.getSession();
    expect(auth.idleExpiresAt).toBe(auth.expiresAt);
    t.advance(5 * HOUR);
    // Nobody acted for five hours and the session stands; the absolute end still ends it.
    expect((await t.api.getSession()).auth.sessionId).toBe(auth.sessionId);
    t.advance(8 * HOUR);
    expect(reasonOf(await apiFailure(() => t.api.getSession()))).toBe("session_expired");
  });

  it("clears the sessions with the demo's reset", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
    await t.signInAs("head_of_licensing");
    expect((await t.api.getSession()).auth.sessionId).toBe("ses_3");
  });
});
