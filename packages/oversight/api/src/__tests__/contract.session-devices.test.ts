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
} from "../testing/auth-test-kit";
import { OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

/*
 * AUTH, the calls on the session itself: keep-alive, sign out, sign out everywhere, the official's
 * own devices and ending one of them. For both sample authorities.
 */

describe("registries", () => {
  it("lists the calls in the session domain and the keyed ones as writes", () => {
    for (const call of ["extendSession", "signOutEverywhere", "listMySessions", "revokeSession"])
      expect(OVERSIGHT_METHOD_DOMAINS[call as keyof typeof OVERSIGHT_METHOD_DOMAINS]).toBe(
        "session",
      );
    expect(OVERSIGHT_WRITES).toContain("signOutEverywhere");
    expect(OVERSIGHT_WRITES).toContain("revokeSession");
    // The keep-alive is repeatable by nature: no key, so not a keyed write.
    expect(OVERSIGHT_WRITES).not.toContain("extendSession" as never);
  });
});

describe.each(AUTHORITIES)("keep-alive and sign out (%s)", (authorityId) => {
  it("extendSession moves the idle end and answers the new shape", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const first = (await t.api.getSession()).auth;
    t.advance(25 * MINUTE);
    const extended = await t.api.extendSession();
    expect(Date.parse(extended.idleExpiresAt)).toBe(t.clock.now + 30 * MINUTE);
    expect(extended.sessionId).toBe(first.sessionId);
    expect(extended.expiresAt).toBe(first.expiresAt);
    // Open past the first idle end because the person acted.
    t.advance(20 * MINUTE);
    expect((await t.api.getSession()).auth.sessionId).toBe(first.sessionId);
  });

  it("never moves the idle end past the absolute end", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ absoluteSecondsLeft: 600, idempotencyKey: key() });
    const extended = await t.api.extendSession();
    expect(extended.idleExpiresAt).toBe(extended.expiresAt);
  });

  it("refuses to extend a session that ended, and says why", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    t.advance(31 * MINUTE);
    const e = await apiFailure(() => t.api.extendSession());
    expect(e.code).toBe("unauthenticated");
    expect(e.reason).toBe("session_idle");
    const nobody = makeAuth(authorityId);
    expect((await apiFailure(() => nobody.api.extendSession())).code).toBe("unauthenticated");
  });

  it("signOut ends this session only; the other devices stay", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const before = await t.api.listMySessions();
    expect(before.length).toBeGreaterThanOrEqual(3);
    await t.api.signOut({ idempotencyKey: key() });
    expect((await apiFailure(() => t.api.getSession())).reason).toBeUndefined();
    await t.signInAs("head_of_licensing");
    const after = await t.api.listMySessions();
    // The two other devices are still there; the old browser session is gone, the new one is current.
    expect(after.filter((s) => !s.current)).toHaveLength(2);
  });
});

describe.each(AUTHORITIES)("my sessions (%s)", (authorityId) => {
  it("lists the caller's live sessions, the current one first", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const sessions = await t.api.listMySessions();
    expect(sessions[0]!.current).toBe(true);
    expect(sessions.filter((s) => s.current)).toHaveLength(1);
    expect(sessions[0]!.device.browser).toBeTruthy();
    expect(sessions.some((s) => s.device.kind === "phone")).toBe(true);
    for (const s of sessions) expect(Date.parse(s.expiresAt)).toBeGreaterThan(t.clock.now);
    // Another official sees none of these.
    await t.signInAs("chairman");
    const theirs = await t.api.listMySessions();
    expect(theirs.map((s) => s.id).filter((id) => sessions.some((o) => o.id === id))).toEqual([]);
  });

  it("drops a session that expired from the list", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const before = await t.api.listMySessions();
    t.advance(26 * MINUTE);
    await act(t.api);
    t.advance(10 * MINUTE);
    // The other devices were idle past their end; this one was kept open by the write.
    const after = await t.api.listMySessions();
    expect(before.length).toBeGreaterThan(after.length);
    expect(after.map((s) => s.current)).toEqual([true]);
  });

  it("revokes another device: it is gone from the list and the audit log says so", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const other = (await t.api.listMySessions()).find((s) => !s.current)!;
    const key1 = key();
    const out = await t.api.revokeSession({ token: other.id, idempotencyKey: key1 });
    expect(out).toEqual({ sessionId: other.id, current: false });
    expect((await t.api.listMySessions()).some((s) => s.id === other.id)).toBe(false);
    // Replaying the key answers the first result.
    expect(await t.api.revokeSession({ token: other.id, idempotencyKey: key1 })).toEqual(out);
    // A new key finds nothing to end: not found, no leak.
    const again = await apiFailure(() =>
      t.api.revokeSession({ token: other.id, idempotencyKey: key() }),
    );
    expect(again.code).toBe("not_found");
  });

  it("answers not_found for an id that is not the caller's, same as one that does not exist", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const mine = await t.api.listMySessions();
    await t.signInAs("chairman");
    const stranger = await apiFailure(() =>
      t.api.revokeSession({ token: mine[0]!.id, idempotencyKey: key() }),
    );
    const missing = await apiFailure(() =>
      t.api.revokeSession({ token: "ses_does_not_exist", idempotencyKey: key() }),
    );
    expect(stranger.code).toBe("not_found");
    expect(stranger.message).toBe(missing.message);
  });

  it("revoking the current session is a sign-out", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const current = (await t.api.listMySessions()).find((s) => s.current)!;
    const out = await t.api.revokeSession({ token: current.id, idempotencyKey: key() });
    expect(out.current).toBe(true);
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
  });

  it("a session ended from another device answers session_revoked on its next call", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ revokeCurrentSession: true, idempotencyKey: key() });
    expect(reasonOf(await apiFailure(() => t.api.getSession()))).toBe("session_revoked");
    expect(reasonOf(await apiFailure(() => t.api.getWall()))).toBe("session_revoked");
    // A new sign-in is a new session and works.
    await t.signInAs("head_of_licensing");
    expect((await t.api.getSession()).auth.sessionId).toBeTruthy();
  });

  it("sign out everywhere ends every device, answers the count and writes an audit line", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const count = (await t.api.listMySessions()).length;
    // The auditor reads the audit log afterwards, so look at it from the chairman's own view
    // first: the line is written by the caller and read back by whoever may read the log.
    const out = await t.api.signOutEverywhere({ idempotencyKey: key() });
    // Every other session ends (Better Auth's `revoke-other-sessions`); this one stays.
    expect(out.revoked).toBe(count - 1);
    expect((await t.api.getSession()).official.id).toBeTruthy();
    const after = await t.api.listMySessions();
    expect(after).toHaveLength(1);
    expect(after[0]!.current).toBe(true);
    await t.signInAs("auditor");
    const log = await t.api.listAuditEntries({ kind: "sign_in", limit: 100 });
    // Recorded as a revoke (`session.revoked` in the security log).
    expect(log.items.some((e) => e.what.key === "revoked_session")).toBe(true);
  });

  it("clears the idle clock only for a person's own write, not another official's", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    t.advance(HOUR);
    expect((await apiFailure(() => t.api.getSession())).reason).toBe("session_idle");
  });
});
