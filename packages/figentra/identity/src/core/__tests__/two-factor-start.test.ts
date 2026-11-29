import { describe, expect, it } from "vitest";

import { twoFactorEnrolStart } from "../two-factor-start";

describe("twoFactorEnrolStart", () => {
  it("an account with no password starts at once; any other answer asks for the password", () => {
    expect(twoFactorEnrolStart(false)).toBe("direct");
    expect(twoFactorEnrolStart(true)).toBe("password");
    expect(twoFactorEnrolStart(undefined)).toBe("password");
    expect(twoFactorEnrolStart(null)).toBe("password");
  });
});
