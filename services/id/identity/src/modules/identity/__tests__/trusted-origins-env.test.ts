import { describe, expect, it } from "vitest";

import {
  assertNoTrustedOriginsEnv,
  TRUSTED_ORIGINS_ENV,
} from "../functions/trusted-origins-env.function";

describe("BETTER_AUTH_TRUSTED_ORIGINS (F72)", () => {
  it("refuses to start outside a local run while the variable is set, even blank", () => {
    for (const value of [
      "https://evil.example",
      "",
      " ",
      "*",
      "https://a.example,https://b.example",
    ]) {
      expect(
        () => assertNoTrustedOriginsEnv({ [TRUSTED_ORIGINS_ENV]: value }, false),
        value,
      ).toThrow(TRUSTED_ORIGINS_ENV);
    }
  });

  it("never prints the value it refused", () => {
    let message = "";
    try {
      assertNoTrustedOriginsEnv({ [TRUSTED_ORIGINS_ENV]: "https://secret-origin.example" }, false);
    } catch (error) {
      message = String((error as Error).message);
    }
    expect(message).not.toBe("");
    expect(message).not.toContain("secret-origin");
  });

  it("starts when the variable is not set, outside a local run", () => {
    expect(() => assertNoTrustedOriginsEnv({}, false)).not.toThrow();
    expect(() => assertNoTrustedOriginsEnv({ OTHER: "x" }, false)).not.toThrow();
    expect(() =>
      assertNoTrustedOriginsEnv({ [TRUSTED_ORIGINS_ENV]: undefined }, false),
    ).not.toThrow();
  });

  it("is allowed in a local run (encore run and encore test)", () => {
    expect(() =>
      assertNoTrustedOriginsEnv({ [TRUSTED_ORIGINS_ENV]: "http://localhost:9999" }, true),
    ).not.toThrow();
  });
});
