import { ApiError } from "@academorix/api";
import { HttpApiError } from "@academorix/api/http";
import { describe, expect, it } from "vitest";

import type { T } from "@/src/types/message.type";

import { errorText } from "../error-text.function";

/* Backlog K1: a toast shows the catalogue's text for a known stable code, else the server's words. */
const catalogue: Record<string, string> = {
  "error.code.missing_permission": "You don't have permission to do this.",
  "error.code.rate_limited": "Too many attempts. Wait a moment, then try again.",
  "mobile.labels.error.aborted": "This changed while you were working. Reload and try again.",
  "mobile.labels.error.generic": "Something went wrong. Try again.",
};
const t = Object.assign((key: string) => catalogue[key] ?? key, {
  has: (key: string) => key in catalogue,
  dynamic: (key: string, fallback: string) => catalogue[key] ?? fallback,
}) as unknown as T;

const live = (code: ApiError["code"], message: string, status: number, errorCode?: string) =>
  new HttpApiError(code, message, [], code, status, errorCode as never);

describe("errorText", () => {
  it("shows the catalogue's text for a known stable code", () => {
    const e = live(
      "permission_denied",
      "missing permission: athletes.create",
      403,
      "missing_permission",
    );
    expect(errorText(t, e)).toBe("You don't have permission to do this.");
  });

  it("names a 429 without a code the rate limit", () => {
    expect(
      errorText(t, live("resource_exhausted", "too many attempts; try again later", 429)),
    ).toBe("Too many attempts. Wait a moment, then try again.");
  });

  it("falls back to the server's message when the code has no catalogue entry", () => {
    const e = live("invalid_argument", "First name is required", 400, "people_first_name_required");
    expect(errorText(t, e)).toBe("First name is required");
    expect(errorText(t, new ApiError("not_found", "That athlete was not found"))).toBe(
      "That athlete was not found",
    );
  });

  it("keeps the reload sentence for a conflict and the generic one for anything else", () => {
    expect(errorText(t, new ApiError("aborted", "version mismatch"))).toBe(
      "This changed while you were working. Reload and try again.",
    );
    expect(errorText(t, new Error("boom"))).toBe("Something went wrong. Try again.");
  });
});
