import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { roleless, sessionStatus } from "../src/lib/session-status.ts";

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
