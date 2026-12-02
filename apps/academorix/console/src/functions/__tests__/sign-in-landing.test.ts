import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError } from "@academorix/api";

import { authorityInviteView } from "../authority-invite";
import { isNoAcademyAnswer, signInLanding } from "../sign-in-landing.function";
import { sessionStatus, sessionUnreachable } from "../session-status.function";

/*
 * ACA-3091 (Oversight go-live): `ConsoleSessionProvider.finish()` read `me` unguarded, so an official
 * invited to Oversight with no academy yet saw "Sign-in failed" instead of the invitation. A "no
 * academy" answer while the invitation waits now keeps the session and goes on to the invitation;
 * a member is unchanged; a read that got no answer still fails as before.
 */

type Me = { user: { id: string; firstName: string }; consoleRole: string | null };

const member: Me = { user: { id: "usr_member", firstName: "Mona" }, consoleRole: "owner" };
const family: Me = { user: { id: "usr_family", firstName: "Fadi" }, consoleRole: null };
const holdsConsole = (me: Me) => Boolean(me.consoleRole);
const refuses = (e: unknown) => () => Promise.reject(e);
const SIGN_IN_FAILED = /Sign-in failed/;

describe("isNoAcademyAnswer", () => {
  it("is the server's 4xx about the academy context only", () => {
    assert.equal(isNoAcademyAnswer(new ApiError("permission_denied", "No academy.")), true);
    assert.equal(isNoAcademyAnswer(new ApiError("not_found", "Not found.")), true);
    assert.equal(isNoAcademyAnswer(new ApiError("unauthenticated", "Signed out.")), false);
    assert.equal(isNoAcademyAnswer(new ApiError("unavailable", "Down.")), false);
    assert.equal(isNoAcademyAnswer(new TypeError("Failed to fetch")), false);
    assert.equal(isNoAcademyAnswer({ code: "permission_denied" }), false);
  });
});

describe("signInLanding: an invited official with no academy", () => {
  for (const code of ["permission_denied", "not_found"] as const) {
    it(`goes on to the invitation when \`me\` answers ${code}, never "Sign-in failed"`, async () => {
      const landing = await signInLanding<Me>({
        readMe: refuses(new ApiError(code, "This account has no academy.")),
        continuing: true,
        holdsConsole,
      });
      assert.deepEqual(landing, { kind: "continue" });
      assert.doesNotMatch(JSON.stringify(landing), SIGN_IN_FAILED);
    });
  }

  it("lands on the invitation's Accept state, and the console's gate does not block it", async () => {
    const landing = await signInLanding<Me>({
      readMe: refuses(new ApiError("permission_denied", "No academy.")),
      continuing: true,
      holdsConsole,
    });
    // The provider keeps the session (`setSignedIn(true)`); the invitation page asks identity.
    const signedIn = landing.kind === "continue";
    assert.equal(
      authorityInviteView({
        token: "Zk3_-aB9Zk3_-aB9Zk3",
        lookup: "open",
        signedIn,
        phase: "idle",
      }),
      "ask",
    );
    // On /authority-invite the console's `me` then answers permission_denied: ready, not loading,
    // and not the can't-reach state.
    const meError = new ApiError("permission_denied", "No academy.");
    assert.equal(
      sessionStatus({
        signedIn,
        hasMe: false,
        hasRole: false,
        meFailed: true,
        path: "/authority-invite",
      }),
      "ready",
    );
    assert.equal(sessionUnreachable({ hasMe: false, meError }), false);
  });

  it("keeps a role-less official's `me` when it answers (the invitation waits)", async () => {
    const landing = await signInLanding<Me>({
      readMe: async () => family,
      continuing: true,
      holdsConsole,
    });
    assert.deepEqual(landing, { kind: "enter", me: family });
  });
});

describe("signInLanding: everyone else is unchanged", () => {
  it("enters a member on their `me`, with or without a waiting page", async () => {
    for (const continuing of [false, true]) {
      const landing = await signInLanding<Me>({
        readMe: async () => member,
        continuing,
        holdsConsole,
      });
      assert.deepEqual(landing, { kind: "enter", me: member });
    }
  });

  it("refuses an app-only account when nothing waits", async () => {
    const landing = await signInLanding<Me>({
      readMe: async () => family,
      continuing: false,
      holdsConsole,
    });
    assert.deepEqual(landing, { kind: "no_console", me: family });
  });

  it("throws a `me` network failure as it was (the existing error shows)", async () => {
    const lost = new TypeError("Failed to fetch");
    for (const continuing of [false, true]) {
      await assert.rejects(
        signInLanding<Me>({ readMe: refuses(lost), continuing, holdsConsole }),
        (e) => e === lost,
      );
    }
  });

  it("throws a 5xx and an ended session as they were", async () => {
    for (const e of [
      new ApiError("unavailable", "The API is down."),
      new ApiError("unauthenticated", "Signed out."),
    ]) {
      await assert.rejects(
        signInLanding<Me>({ readMe: refuses(e), continuing: true, holdsConsole }),
        (x) => x === e,
      );
    }
  });

  it("throws a no-academy answer when no invitation waits (unchanged)", async () => {
    const e = new ApiError("permission_denied", "No academy.");
    await assert.rejects(
      signInLanding<Me>({ readMe: refuses(e), continuing: false, holdsConsole }),
      (x) => x === e,
    );
  });
});
