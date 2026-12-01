import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  holdsConsoleSession,
  onUnauthenticated,
  roleless,
  sessionStatus,
  signedOutTarget,
  markSignedOut,
  takeSignedOutNote,
} from "../../src/functions/session-status.function.ts";

const base = { signedIn: true, hasMe: true, hasRole: false, meFailed: false };

describe("sessionStatus", () => {
  it("keeps a signed-in user with unfinished onboarding on the step after a refresh", () => {
    assert.equal(sessionStatus({ ...base, path: "/onboarding/academy" }), "ready");
  });
  it("never reports signed_out for a live session", () => {
    assert.notEqual(
      sessionStatus({ ...base, hasMe: false, path: "/onboarding/academy" }),
      "signed_out",
    );
  });
  it("still waits for a role on the normal shell", () => {
    assert.equal(sessionStatus({ ...base, path: "/" }), "loading");
  });
  it("is signed_out only without a session", () => {
    assert.equal(sessionStatus({ ...base, signedIn: false, path: "/" }), "signed_out");
    assert.equal(sessionStatus({ ...base, signedIn: undefined, path: "/" }), "loading");
  });
  it("roleless pages", () => {
    assert.ok(roleless("/onboarding/academy") && roleless("/sign-up") && !roleless("/athletes"));
  });
});

describe("holdsConsoleSession", () => {
  it("keeps console staff, including one whose second factor is due", () => {
    assert.equal(holdsConsoleSession({ consoleRole: "owner" }), true);
    assert.equal(holdsConsoleSession({ consoleRole: "owner", factorEnrolmentDue: true }), true);
  });
  it("refuses a guardian or athlete, due or not", () => {
    assert.equal(holdsConsoleSession({ consoleRole: null }), false);
    assert.equal(holdsConsoleSession({ consoleRole: null, factorEnrolmentDue: true }), false);
    assert.equal(holdsConsoleSession(null), false);
  });
});

describe("onUnauthenticated (ACA-2259, ACA-2260)", () => {
  it("a session this tab held has expired and is ended on the server too", () => {
    assert.deepEqual(onUnauthenticated(true), { ended: "expired", serverSignOut: true });
  });
  it("a visit that never held one has nothing to end: no expiry screen, no sign-out request", () => {
    assert.deepEqual(onUnauthenticated(false), { ended: null, serverSignOut: false });
  });
});

describe("signedOutTarget (ACA-2260)", () => {
  it("sends a signed-out visitor to an unknown URL to sign-in, never to 'session ended'", () => {
    assert.equal(signedOutTarget(null, "/no-such-page", ""), "/sign-in?next=%2Fno-such-page");
    assert.equal(
      signedOutTarget(null, "/front-desk/kiosk/unknown", ""),
      "/sign-in?next=%2Ffront-desk%2Fkiosk%2Funknown",
    );
  });
  it("keeps the way back, query included", () => {
    assert.equal(signedOutTarget(null, "/people", "?q=a b"), "/sign-in?next=%2Fpeople%3Fq%3Da%20b");
  });
  it("still says 'session ended' for a session that really expired; a sign-out lands on sign-in", () => {
    assert.equal(signedOutTarget("expired", "/people", ""), "/session-expired?next=%2Fpeople");
    // Owner test, 27 Nov 2026 (ui.md 5g.8): no "You're signed out" step, sign-in itself.
    assert.equal(signedOutTarget("signed_out", "/people", ""), "/sign-in");
  });
});

describe("the 'Signed out' toast note (ui.md 5g.8)", () => {
  it("is there once after a sign-out, then gone", () => {
    assert.equal(takeSignedOutNote(), false);
    markSignedOut();
    assert.equal(takeSignedOutNote(), true);
    assert.equal(takeSignedOutNote(), false);
  });
});
