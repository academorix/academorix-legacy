import { describe, expect, it } from "vitest";
import { mapUaePassProfile, uaePassOAuth } from "./uae-pass";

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
