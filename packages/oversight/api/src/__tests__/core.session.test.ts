import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { oversightKey } from "../core/react/hooks";
import { oversightSessionOptions } from "../core/react/session";
import { sessionExpiry } from "../core/session-expiry";
import {
  ApiError,
  authStepFromError,
  isReauthRequired,
  isUnauthenticated,
  reauthPurpose,
  sessionEndReason,
  type SessionAuth,
} from "../index";
import {
  apiFailure,
  AUTHORITIES,
  HOUR,
  key,
  makeAuth,
  MINUTE,
  START,
} from "../testing/auth-test-kit";

/*
 * The session's derived state without React: the countdown (`sessionExpiry`), the error helpers
 * (a 401 anywhere means signed out) and the session query's handling of a 401.
 */

const auth = (over: Partial<SessionAuth> = {}): SessionAuth => ({
  sessionId: "ses_1",
  method: "sso",
  secondFactor: false,
  signedInAt: new Date(START).toISOString(),
  expiresAt: new Date(START + 12 * HOUR).toISOString(),
  idleExpiresAt: new Date(START + 30 * MINUTE).toISOString(),
  serverNow: new Date(START).toISOString(),
  lifetimes: { idleSeconds: 1800, absoluteSeconds: 43200, stepUpSeconds: 600 },
  authLevel: "elevated",
  stepUpUntil: new Date(START + 10 * MINUTE).toISOString(),
  device: { kind: "desktop", browser: "Chrome", os: "macOS" },
  ...over,
});

describe("sessionExpiry", () => {
  it("counts down from the server's clock, whatever the device's says", () => {
    // The device's clock is an hour fast: it read START + 1 h when the answer arrived.
    const received = START + HOUR;
    const at = (afterMs: number) => sessionExpiry(auth(), received + afterMs, received);
    expect(at(0).idleMs).toBe(30 * MINUTE);
    expect(at(10 * MINUTE).idleMs).toBe(20 * MINUTE);
    expect(at(10 * MINUTE).remainingMs).toBe(20 * MINUTE);
    expect(at(10 * MINUTE).endsBy).toBe("idle");
    expect(at(10 * MINUTE).canExtend).toBe(true);
    expect(at(0).absoluteMs).toBe(12 * HOUR);
  });

  it("warns two minutes before the end and says expired after it", () => {
    const state = (after: number) => sessionExpiry(auth(), START + after, START).state;
    expect(state(27 * MINUTE)).toBe("active");
    expect(state(28 * MINUTE)).toBe("expiring");
    expect(state(30 * MINUTE)).toBe("expired");
    expect(state(99 * HOUR)).toBe("expired");
    expect(sessionExpiry(auth(), START + 25 * MINUTE, START, { warnSeconds: 600 }).state).toBe(
      "expiring",
    );
    expect(sessionExpiry(auth(), START + 31 * MINUTE, START).remainingMs).toBe(0);
  });

  it("says acting cannot help once the absolute end is the nearer one", () => {
    const near = auth({
      expiresAt: new Date(START + 5 * MINUTE).toISOString(),
      idleExpiresAt: new Date(START + 5 * MINUTE).toISOString(),
    });
    const e = sessionExpiry(near, START, START);
    expect(e.endsBy).toBe("absolute");
    expect(e.canExtend).toBe(false);
    expect(e.remainingMs).toBe(5 * MINUTE);
  });

  it("reads the step-up window", () => {
    expect(sessionExpiry(auth(), START + 5 * MINUTE, START).stepUpMs).toBe(5 * MINUTE);
    expect(sessionExpiry(auth(), START + 5 * MINUTE, START).stepUpFresh).toBe(true);
    expect(sessionExpiry(auth(), START + 11 * MINUTE, START).stepUpFresh).toBe(false);
    const none = sessionExpiry(auth({ stepUpUntil: null, authLevel: "standard" }), START, START);
    expect(none.stepUpMs).toBeNull();
    expect(none.stepUpFresh).toBe(false);
  });
});

describe("the error helpers", () => {
  it("reads a 401 as signed out, with the reason when there is one", () => {
    expect(isUnauthenticated(new ApiError("unauthenticated", "x"))).toBe(true);
    expect(isUnauthenticated(new ApiError("not_found", "x"))).toBe(false);
    expect(isUnauthenticated(new Error("x"))).toBe(false);
    expect(sessionEndReason(new ApiError("unauthenticated", "x", [], "session_idle"))).toBe(
      "session_idle",
    );
    expect(sessionEndReason(new ApiError("unauthenticated", "x", [], "other"))).toBeUndefined();
    expect(sessionEndReason(new ApiError("unauthenticated", "x"))).toBeUndefined();
    expect(sessionEndReason(new ApiError("not_found", "x", [], "session_idle"))).toBeUndefined();
  });

  it("turns a 401 into the session_expired step the sign-in page draws", () => {
    const of = (reason?: string) =>
      authStepFromError(new ApiError("unauthenticated", "x", [], reason));
    expect(of("session_idle")).toEqual({ step: "session_expired", cause: "idle" });
    expect(of("session_expired")).toEqual({ step: "session_expired", cause: "absolute" });
    expect(of("session_revoked")).toEqual({ step: "session_expired", cause: "revoked" });
    // A plain 401 (signed out, never signed in) has no better word than the absolute end.
    expect(of()).toEqual({ step: "session_expired", cause: "absolute" });
    expect(authStepFromError(new ApiError("not_found", "x"))).toBeNull();
  });

  it("reads reauth_required and its purpose", () => {
    const e = new ApiError(
      "permission_denied",
      "x",
      [{ field: "purpose", message: "approval" }],
      "reauth_required",
    );
    expect(isReauthRequired(e)).toBe(true);
    expect(reauthPurpose(e)).toBe("approval");
    expect(isReauthRequired(new ApiError("failed_precondition", "x", [], "expired"))).toBe(false);
    expect(
      reauthPurpose(new ApiError("permission_denied", "x", [], "reauth_required")),
    ).toBeUndefined();
  });
});

describe.each(AUTHORITIES)("the session query (%s)", (authorityId) => {
  it("answers null for a 401 and keeps why the session ended, until a session is read again", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const qc = new QueryClient();
    const options = oversightSessionOptions(t.api, qc);
    const ended = oversightKey("session", "sessionEnded");
    const first = await qc.fetchQuery({ ...options, staleTime: 0 });
    expect(first?.official.role).toBe("head_of_licensing");
    expect(qc.getQueryData(ended)).toBeNull();

    t.advance(31 * MINUTE);
    expect(await qc.fetchQuery({ ...options, staleTime: 0 })).toBeNull();
    expect(qc.getQueryData(ended)).toBe("session_idle");

    await t.api.demo!.signInAs({
      officialId: (await t.api.demo!.listDemoOfficials())[0]!.id,
      idempotencyKey: key(),
    });
    expect((await qc.fetchQuery({ ...options, staleTime: 0 }))?.auth.sessionId).toBeTruthy();
    expect(qc.getQueryData(ended)).toBeNull();
  });

  it("does not hide other failures as a sign-out", async () => {
    const api = createFixtureOversightApi({
      latencyMs: 0,
      authorityId,
      failures: { getSession: "unavailable" },
    });
    const qc = new QueryClient();
    const e = await apiFailure(() =>
      qc.fetchQuery({ ...oversightSessionOptions(api, qc), staleTime: 0 }),
    );
    expect(e.code).toBe("unavailable");
  });
});
