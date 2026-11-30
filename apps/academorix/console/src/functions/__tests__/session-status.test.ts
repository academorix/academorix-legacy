import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { holdsConsoleSession, sessionStatus } from "../session-status.function";

/*
 * ACA-2239: the station's gate shows a spinner (and unmounts the page) only while there is no
 * member to show. A background refetch keeps `me`, so the session stays "ready"; only a cache that
 * lost `me` made it "loading".
 */

const input = {
  signedIn: true as boolean | undefined,
  hasMe: true,
  hasRole: true,
  meFailed: false,
  path: "/front-desk/kiosk",
};

describe("sessionStatus", () => {
  it("stays ready while `me` is refetched in the background (data is kept)", () => {
    assert.equal(sessionStatus(input), "ready");
  });

  it("stays ready when a refetch fails and `me` is still held", () => {
    assert.equal(sessionStatus({ ...input, meFailed: true }), "ready");
  });

  it("is loading only when there is no `me` to show (what clearing the cache caused)", () => {
    assert.equal(sessionStatus({ ...input, hasMe: false, hasRole: false }), "loading");
  });

  it("is loading before the sign-in check and signed out after it", () => {
    assert.equal(sessionStatus({ ...input, signedIn: undefined }), "loading");
    assert.equal(sessionStatus({ ...input, signedIn: false }), "signed_out");
  });
});

describe("holdsConsoleSession", () => {
  it("is true for console staff and false for a member with no console role", () => {
    assert.equal(holdsConsoleSession({ consoleRole: "frontDesk" }), true);
    assert.equal(holdsConsoleSession({ consoleRole: null }), false);
    assert.equal(holdsConsoleSession(null), false);
  });
});
