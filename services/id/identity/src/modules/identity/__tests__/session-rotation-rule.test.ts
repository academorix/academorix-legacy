import { describe, expect, it } from "vitest";

import {
  refusedForSessionRotation,
  SESSION_ROTATE_TAG,
} from "../../../../../../platform/service-kit/principal-guard-rule";
import { rotationCarrier, sessionCookieHeader } from "../actions/session-rotation-rule";

/* ACA-2769: who is rotated, how the token travels, and the guard's rule. Pure; runs without Encore. */

describe("rotationCarrier", () => {
  const session = { sessionRef: "s1", actingFor: null };

  it("a cookie session gets a cookie; a bearer or JWT session gets the token header", () => {
    expect(rotationCarrier({ ...session, method: "session_cookie" })).toBe("cookie");
    expect(rotationCarrier({ ...session, method: "bearer" })).toBe("token");
    expect(rotationCarrier({ ...session, method: "jwt" })).toBe("token");
  });

  it("an API key, an Impersonation Session or a request without a session is never rotated", () => {
    expect(rotationCarrier({ ...session, method: "api_key" })).toBeNull();
    expect(
      rotationCarrier({ ...session, method: "bearer", actingFor: { sessionRef: "ims" } }),
    ).toBeNull();
    expect(
      rotationCarrier({ method: "session_cookie", sessionRef: null, actingFor: null }),
    ).toBeNull();
    expect(rotationCarrier({ ...session, method: "something_new" })).toBeNull();
  });
});

describe("sessionCookieHeader", () => {
  it("writes the signed value URI-encoded, the remaining life and Better Auth's attributes", () => {
    const header = sessionCookieHeader({
      name: "__Secure-better-auth.session_token",
      signedValue: "abc.sig+/=",
      attributes: {
        path: "/",
        domain: "academorix.com",
        secure: true,
        httpOnly: true,
        sameSite: "lax",
      },
      maxAgeSeconds: 3600.7,
    });
    expect(header).toBe(
      "__Secure-better-auth.session_token=abc.sig%2B%2F%3D; Max-Age=3600; Path=/; Domain=academorix.com; Secure; HttpOnly; SameSite=Lax",
    );
  });

  it("stays host-only without a domain, HttpOnly unless turned off, and never a negative age", () => {
    const header = sessionCookieHeader({
      name: "better-auth.session_token",
      signedValue: "t.s",
      attributes: {},
      maxAgeSeconds: -5,
    });
    expect(header).toBe("better-auth.session_token=t.s; Max-Age=0; Path=/; HttpOnly; SameSite=Lax");
    expect(header).not.toContain("Domain=");
    expect(header).not.toContain("Secure");
    expect(
      sessionCookieHeader({
        name: "n",
        signedValue: "v",
        attributes: { httpOnly: false, sameSite: "none", secure: true },
        maxAgeSeconds: 1,
      }),
    ).toBe("n=v; Max-Age=1; Path=/; Secure; SameSite=None");
    expect(
      sessionCookieHeader({
        name: "n",
        signedValue: "v",
        attributes: { sameSite: true },
        maxAgeSeconds: 1,
      }),
    ).toContain("SameSite=Strict");
  });
});

describe("the principal guard's rotation rule", () => {
  it("a marked session reaches only the rotation endpoint", () => {
    expect(refusedForSessionRotation({ due: true, tags: ["personal", "lock-open"] })).toBe(true);
    expect(refusedForSessionRotation({ due: true, tags: [] })).toBe(true);
    expect(refusedForSessionRotation({ due: true, tags: [SESSION_ROTATE_TAG] })).toBe(false);
    expect(refusedForSessionRotation({ due: false, tags: [] })).toBe(false);
    expect(refusedForSessionRotation({ due: undefined, tags: [] })).toBe(false);
  });
});
