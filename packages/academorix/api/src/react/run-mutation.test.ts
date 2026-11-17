import { describe, expect, it } from "vitest";

import { ApiError, MaintenanceError, NotAvailableError } from "../errors";
import { describeMutationError, settleMutation } from "./run-mutation";

const keys = { generic: "error.generic", reload: "error.reload" } as const;

describe("describeMutationError", () => {
  it("gives an ApiError its own message", () => {
    expect(describeMutationError(new ApiError("invalid_argument", "Enter a name."), keys)).toEqual({
      kind: "message",
      message: "Enter a name.",
      code: "invalid_argument",
    });
    expect(
      describeMutationError(new ApiError("permission_denied", "Missing grant."), keys),
    ).toEqual({ kind: "message", message: "Missing grant.", code: "permission_denied" });
  });

  it("treats aborted as a reload, whatever its message says", () => {
    expect(describeMutationError(new ApiError("aborted", "version mismatch"), keys)).toEqual({
      kind: "reload",
      key: "error.reload",
      code: "aborted",
    });
  });

  it("keeps the subclasses' words", () => {
    expect(describeMutationError(new NotAvailableError("Export"), keys).kind).toBe("message");
    expect(describeMutationError(new MaintenanceError(null), keys).kind).toBe("message");
  });

  it("falls back to the generic key for anything else", () => {
    for (const e of [new Error("boom"), new TypeError("Failed to fetch"), "x", null, undefined])
      expect(describeMutationError(e, keys)).toEqual({ kind: "generic", key: "error.generic" });
  });

  it("falls back to the generic key for an ApiError with no words", () => {
    expect(describeMutationError(new ApiError("unavailable", "  "), keys)).toEqual({
      kind: "generic",
      key: "error.generic",
    });
  });
});

describe("settleMutation", () => {
  it("returns the value of a write that worked", async () => {
    expect(await settleMutation(async () => 7)).toEqual({ ok: true, value: 7 });
  });

  it("folds a throw into the result", async () => {
    const error = new ApiError("aborted", "x");
    expect(await settleMutation(() => Promise.reject(error))).toEqual({ ok: false, error });
  });
});
