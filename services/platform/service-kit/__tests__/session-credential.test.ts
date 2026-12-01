import { describe, expect, it } from "vitest";

import { credentialOf, NO_ROTATION_COOKIE } from "../session-credential";

/*
 * ACA-2769: the credential an answer passes on after the caller's token was replaced. Pure.
 */

describe("credentialOf", () => {
  it("no answer (no switch, or it failed): the no-rotation cookie and no token", () => {
    expect(credentialOf(null)).toEqual({ setCookie: NO_ROTATION_COOKIE });
    expect(credentialOf(undefined)).toEqual({ setCookie: NO_ROTATION_COOKIE });
    expect(credentialOf({})).toEqual({ setCookie: NO_ROTATION_COOKIE });
  });

  it("a bearer app's rotation: the token, with the no-rotation cookie", () => {
    expect(credentialOf({ setCookie: NO_ROTATION_COOKIE, sessionToken: "a".repeat(32) })).toEqual({
      setCookie: NO_ROTATION_COOKIE,
      sessionToken: "a".repeat(32),
    });
  });

  it("a cookie session's rotation: the new session cookie, no body token", () => {
    expect(credentialOf({ setCookie: "s=v; HttpOnly" })).toEqual({ setCookie: "s=v; HttpOnly" });
  });

  it("takes only the two credential fields and drops an empty token", () => {
    const answer = { setCookie: "", sessionToken: "", tenant: { id: "ten_x" } };
    expect(credentialOf(answer)).toEqual({ setCookie: NO_ROTATION_COOKIE });
    expect(Object.keys(credentialOf({ ...answer, sessionToken: "t" }))).toEqual([
      "setCookie",
      "sessionToken",
    ]);
  });

  it("the no-rotation cookie is another name, already expired, HttpOnly", () => {
    expect(NO_ROTATION_COOKIE).toMatch(/^academorix-rotation-none=;/);
    expect(NO_ROTATION_COOKIE).toContain("Max-Age=0");
    expect(NO_ROTATION_COOKIE).toContain("HttpOnly");
  });
});
