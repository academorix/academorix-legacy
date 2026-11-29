import { describe, expect, it } from "vitest";

import { isReadOnlyAuth, refusedForReadOnlyAuth, WRITES_AS_CALLER } from "../read-only-auth-rule";

/*
 * A read-only AuthData (identity.memberAuthData: a system job reading as a member, plan
 * 2026-11-11 C10) may read and nothing else: every exposed write and every internal endpoint
 * that writes as its caller refuses it. Any other AuthData is untouched.
 */

const ro = { readOnly: true, purpose: "ai.workflow.family_weekly" };

describe("refusedForReadOnlyAuth", () => {
  it("an exposed endpoint: reads pass, every other method is refused", () => {
    for (const method of ["GET", "HEAD", "OPTIONS", "get"])
      expect(refusedForReadOnlyAuth({ exposed: true, method, tags: [], auth: ro })).toBe(false);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"])
      expect(refusedForReadOnlyAuth({ exposed: true, method, tags: [], auth: ro })).toBe(true);
    // Even the read-only-academy exemption (choosing a plan) is a write it can't make.
    expect(
      refusedForReadOnlyAuth({
        exposed: true,
        method: "POST",
        tags: ["read-only-exempt"],
        auth: ro,
      }),
    ).toBe(true);
  });

  it("an internal endpoint: refused only when it writes as its caller", () => {
    expect(refusedForReadOnlyAuth({ exposed: false, method: "POST", tags: [], auth: ro })).toBe(
      false,
    );
    expect(
      refusedForReadOnlyAuth({
        exposed: false,
        method: "POST",
        tags: [WRITES_AS_CALLER],
        auth: ro,
      }),
    ).toBe(true);
  });

  it("a purpose alone marks it read-only; a person's AuthData (or none) passes", () => {
    expect(isReadOnlyAuth({ purpose: "ai.workflow.coach_brief" })).toBe(true);
    expect(isReadOnlyAuth({ readOnly: true })).toBe(true);
    expect(isReadOnlyAuth({})).toBe(false);
    expect(isReadOnlyAuth({ purpose: null, readOnly: false })).toBe(false);
    expect(isReadOnlyAuth(null)).toBe(false);
    for (const auth of [{}, null])
      expect(
        refusedForReadOnlyAuth({ exposed: true, method: "POST", tags: [WRITES_AS_CALLER], auth }),
      ).toBe(false);
  });
});
