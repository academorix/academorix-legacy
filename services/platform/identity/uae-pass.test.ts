import { describe, expect, it } from "vitest";
import {
  isVerifiedLevel,
  mapUaePassProfile,
  uaePassLevel,
  uaePassOAuth,
  verifiedNames,
} from "./uae-pass";

describe("uae pass verification level (16.6)", () => {
  it("only SOP2/3 count as verified; unknown is SOP1", () => {
    expect(uaePassLevel("SOP3")).toBe("sop3");
    expect(uaePassLevel("SOP2")).toBe("sop2");
    expect(uaePassLevel("SOP1")).toBe("sop1");
    expect(uaePassLevel(undefined)).toBe("sop1");
    expect(uaePassLevel("visitor")).toBe("sop1");
    expect(isVerifiedLevel("sop2")).toBe(true);
    expect(isVerifiedLevel("sop1")).toBe(false);
    expect(isVerifiedLevel(null)).toBe(false);
  });
  it("takes EN / AR names from full or split fields", () => {
    expect(
      verifiedNames({ firstnameEN: "Sara", lastnameEN: "Ali", fullnameAR: " سارة علي " }),
    ).toEqual({
      en: "Sara Ali",
      ar: "سارة علي",
    });
    expect(verifiedNames({})).toEqual({ en: null, ar: null });
  });
});

describe("uae pass provider", () => {
  it("is off without both credentials", () => {
    expect(uaePassOAuth({ clientId: "x" })).toBeUndefined();
    expect(uaePassOAuth({ clientSecret: "x" })).toBeUndefined();
  });
  it("uses staging vs production hosts and Basic auth", () => {
    expect(uaePassOAuth({ clientId: "a", clientSecret: "b" }, false)?.tokenUrl).toBe(
      "https://stg-id.uaepass.ae/idshub/token",
    );
    const prod = uaePassOAuth({ clientId: "a", clientSecret: "b" }, true);
    expect(prod?.authorizationUrl).toBe("https://id.uaepass.ae/idshub/authorize");
    expect(prod?.authentication).toBe("basic");
  });
  it("maps the profile and never carries the Emirates ID", () => {
    const u = mapUaePassProfile({
      uuid: "u1",
      email: "a@b.ae",
      fullnameEN: "Sara Ali",
      idn: "784-1",
    });
    expect(u).toEqual({ id: "u1", name: "Sara Ali", email: "a@b.ae", emailVerified: true });
    expect(JSON.stringify(u)).not.toContain("784");
  });
});
