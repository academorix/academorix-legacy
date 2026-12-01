import { ApiError } from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/src/functions/haptics.function", () => ({
  notificationAsync: () => Promise.resolve(),
  NotificationFeedbackType: { Error: "error", Success: "success", Warning: "warning" },
}));

import { codedMessage, toastFailure } from "../feedback";

/*
 * Check WARN on the toast batch: a refusal with a stable code shows the catalogue's line in the
 * member's language (`error.code.<code>`, as `errorText` does), not the server's English message.
 */
const withCode = (message: string, errorCode: string, status = 400) =>
  Object.assign(new ApiError("failed_precondition", message), { errorCode, status });

describe("codedMessage", () => {
  it("returns the catalogue line for a code the catalogue knows", () => {
    expect(codedMessage(withCode("server text", "rate_limited"))).toBe(
      "Too many attempts. Wait a moment, then try again.",
    );
  });

  it("a 429 without a code is the shared rate limit", () => {
    const e = Object.assign(new ApiError("resource_exhausted", "slow down"), { status: 429 });
    expect(codedMessage(e)).toBe("Too many attempts. Wait a moment, then try again.");
  });

  it("is null for a code with no line, a plain Error and a missing code", () => {
    expect(codedMessage(withCode("server text", "no_such_code_xyz"))).toBeNull();
    expect(codedMessage(new Error("x"))).toBeNull();
    expect(codedMessage(new ApiError("not_found", "gone"))).toBeNull();
  });
});

describe("toastFailure description", () => {
  const shown = (e: unknown) => {
    const calls: { description?: string }[] = [];
    toastFailure({ show: (o) => calls.push(o) }, "Label", e);
    return calls[0]!.description;
  };

  it("prefers the coded catalogue line over the server's message", () => {
    expect(shown(withCode("English server text", "rate_limited"))).toBe(
      "Too many attempts. Wait a moment, then try again.",
    );
  });

  it("keeps the server's message when the code has no catalogue line", () => {
    expect(shown(withCode("English server text", "no_such_code_xyz"))).toBe("English server text");
  });
});
