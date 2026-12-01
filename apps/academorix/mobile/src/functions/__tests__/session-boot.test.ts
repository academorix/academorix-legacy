import { ApiError } from "@academorix/api";
import { IdentityError } from "@academorix/identity";
import { describe, expect, it } from "vitest";

import { bootFailure } from "../session-boot.function";

describe("bootFailure (cold-start session read, ACA-2949)", () => {
  it("a real refusal signs the member out", () => {
    expect(bootFailure(new IdentityError("unauthenticated"))).toBe("refused");
    expect(bootFailure(new ApiError("unauthenticated", "Sign in again"))).toBe("refused");
    expect(bootFailure(new IdentityError("console_only"))).toBe("refused");
  });

  it("no connection, a timeout or a 5xx never signs the member out", () => {
    expect(bootFailure(new IdentityError("network", "Network request failed"))).toBe("unreachable");
    expect(bootFailure(new TypeError("Network request failed"))).toBe("unreachable");
    expect(bootFailure(new ApiError("unavailable", "Service unavailable"))).toBe("unreachable");
    expect(bootFailure(new IdentityError("unknown", "Internal Server Error"))).toBe("unreachable");
    expect(bootFailure(new IdentityError("rate_limited"))).toBe("unreachable");
  });

  it("an error nobody has seen yet is still not a sign-out", () => {
    expect(bootFailure(new Error("boom"))).toBe("unreachable");
    expect(bootFailure(undefined)).toBe("unreachable");
    expect(bootFailure("nope")).toBe("unreachable");
  });
});
