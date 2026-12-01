/**
 * Purpose: unit tests of the console's session wait (ACA-3022): a `me` read refused with a 503 shows the outage state
 *          instead of an endless loading screen; a wait past SESSION_BOOT_LIMIT_MS shows it too (fake timers); Retry asks
 *          again (the start-up check, or `me`) and the console opens when the answer comes; a 401 still goes to sign-in.
 * Boundary: test only; the session is driven through the same pure functions the provider and the gates use
 *          (`sessionStatus`, `sessionUnreachable`, `onUnauthenticated`, `signedOutTarget`, `session-boot.function.ts`).
 * Runtime: node (node:test)
 * Governing contract: ACA-3022 (console outage state).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { ApiError } from "@academorix/api";

import {
  SESSION_BOOT_LIMIT_MS,
  sessionBootView,
  sessionBootWaiting,
  sessionRetryStep,
  startSessionBootLimit,
  type SessionBootView,
} from "../boot/session-boot.function";
import {
  onUnauthenticated,
  sessionStatus,
  sessionUnreachable,
  signedOutTarget,
} from "../session-status.function";

/** A console session as the provider holds it: the start-up check, the `me` read and the gate's limit. */
interface Session {
  signedIn: boolean | undefined;
  me: { consoleRole: string } | null;
  meError: unknown;
  fetching: boolean;
  timedOut: boolean;
}

const start = (): Session => ({
  signedIn: undefined,
  me: null,
  meError: null,
  fetching: false,
  timedOut: false,
});

/** What the gate shows for this session, through the provider's and the gate's own functions. */
function view(s: Session): SessionBootView {
  const unauthenticated = s.meError instanceof ApiError && s.meError.code === "unauthenticated";
  // The provider signs a 401 out (its effect): the gate then sees `signed_out`.
  const signedIn = unauthenticated ? false : s.signedIn;
  const status = sessionStatus({
    signedIn,
    hasMe: s.me !== null,
    hasRole: Boolean(s.me?.consoleRole),
    meFailed: s.meError !== null && !unauthenticated,
    path: "/",
  });
  const unreachable = sessionUnreachable({ hasMe: s.me !== null, meError: s.meError });
  return sessionBootView({ status, unreachable, fetching: s.fetching, timedOut: s.timedOut });
}

const MEMBER = { consoleRole: "owner" };
const unavailable = () => new ApiError("unavailable", "Service Unavailable");

describe("session wait: the API answers 503", () => {
  it("shows the outage state, not an endless loading screen, once `me` fails", () => {
    const s = { ...start(), signedIn: true, fetching: true };
    assert.deepEqual(view(s), { kind: "wait" });
    // The http layer's own 503 retries are spent: `me` fails with no answer and no member.
    assert.deepEqual(view({ ...s, fetching: false, meError: unavailable() }), {
      kind: "outage",
      reason: "failed",
    });
  });

  it("reads a raw 5xx (no ApiError code) as no answer too", () => {
    const s = { ...start(), signedIn: true, meError: { statusCode: 503 } };
    assert.deepEqual(view(s), { kind: "outage", reason: "failed" });
  });

  it("never shows it over a member already held (a background refetch that failed)", () => {
    const s = { ...start(), signedIn: true, me: MEMBER, meError: unavailable() };
    assert.deepEqual(view(s), { kind: "go" });
  });
});

describe("session wait: no answer at all", () => {
  afterEach(() => mock.timers.reset());

  it("shows the outage state once the wait passes the limit, not before (fake timers)", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    // The start-up check never answers (the API holds the connection).
    const s = start();
    let limit = false;
    startSessionBootLimit(() => {
      limit = true;
    });
    mock.timers.tick(SESSION_BOOT_LIMIT_MS - 1);
    assert.equal(limit, false);
    assert.deepEqual(view({ ...s, timedOut: limit }), { kind: "wait" });
    mock.timers.tick(1);
    assert.equal(limit, true);
    assert.deepEqual(view({ ...s, timedOut: limit }), { kind: "outage", reason: "timeout" });
  });

  it("is about 10 s", () => {
    assert.equal(SESSION_BOOT_LIMIT_MS, 10_000);
  });

  it("a wait that ends (or a Retry) cancels its limit", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    let limit = false;
    const cancel = startSessionBootLimit(() => {
      limit = true;
    });
    mock.timers.tick(SESSION_BOOT_LIMIT_MS - 1);
    cancel();
    mock.timers.tick(SESSION_BOOT_LIMIT_MS);
    assert.equal(limit, false);
  });

  it("runs the limit only while the gate waits", () => {
    const loading = { status: "loading", unreachable: false, fetching: false } as const;
    assert.equal(sessionBootWaiting(loading), true);
    assert.equal(sessionBootWaiting({ ...loading, status: "ready" }), false);
    assert.equal(sessionBootWaiting({ ...loading, status: "signed_out" }), false);
    // A Retry of a failed read waits again, under a new limit.
    assert.equal(sessionBootWaiting({ status: "ready", unreachable: true, fetching: true }), true);
  });
});

describe("session wait: Retry", () => {
  afterEach(() => mock.timers.reset());

  it("asks `me` again after a 503 and opens the console when it answers", async () => {
    let calls = 0;
    const me = async (up: boolean) => {
      calls++;
      if (!up) throw unavailable();
      return MEMBER;
    };
    let s: Session = { ...start(), signedIn: true };
    s = {
      ...s,
      meError: await me(false).then(
        () => null,
        (e: unknown) => e,
      ),
    };
    assert.deepEqual(view(s), { kind: "outage", reason: "failed" });

    // Retry: the check had answered, so Retry reads `me` again; the loading screen shows meanwhile.
    assert.equal(sessionRetryStep(s.signedIn), "me");
    s = { ...s, fetching: true };
    assert.deepEqual(view(s), { kind: "wait" });
    s = { ...s, me: await me(true), meError: null, fetching: false };
    assert.equal(calls, 2);
    assert.deepEqual(view(s), { kind: "go" });
  });

  it("re-runs the start-up check after a timeout, under a fresh limit, and opens the console", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    let s: Session = start();
    let timedOut = false;
    let cancel = startSessionBootLimit(() => {
      timedOut = true;
    });
    mock.timers.tick(SESSION_BOOT_LIMIT_MS);
    s = { ...s, timedOut };
    assert.deepEqual(view(s), { kind: "outage", reason: "timeout" });

    // Retry: the check never answered, so Retry runs it again; the limit starts over.
    assert.equal(sessionRetryStep(s.signedIn), "check");
    cancel();
    timedOut = false;
    cancel = startSessionBootLimit(() => {
      timedOut = true;
    });
    s = { ...s, timedOut };
    assert.deepEqual(view(s), { kind: "wait" });
    mock.timers.tick(SESSION_BOOT_LIMIT_MS / 2);
    // The API is back: the check and `me` answer inside the limit.
    s = { ...s, signedIn: true, me: MEMBER, timedOut };
    cancel();
    mock.timers.tick(SESSION_BOOT_LIMIT_MS);
    assert.deepEqual(view({ ...s, timedOut }), { kind: "go" });
  });
});

describe("session wait: a 401 is unchanged", () => {
  it("goes to sign-in, never the outage state, even past the limit", () => {
    const s: Session = {
      ...start(),
      signedIn: true,
      meError: new ApiError("unauthenticated", "Unauthenticated"),
    };
    assert.equal(sessionUnreachable({ hasMe: false, meError: s.meError }), false);
    assert.deepEqual(view(s), { kind: "wait" });
    assert.deepEqual(view({ ...s, timedOut: true }), { kind: "wait" });
    // The gate's redirect is the one it was: a visit that held no session goes to sign-in.
    const end = onUnauthenticated(false);
    assert.equal(signedOutTarget(end.ended, "/athletes", ""), "/sign-in?next=%2Fathletes");
  });

  it("a session that was held still goes to the expiry screen", () => {
    const end = onUnauthenticated(true);
    assert.equal(signedOutTarget(end.ended, "/", ""), "/session-expired?next=%2F");
  });
});
