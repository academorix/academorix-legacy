import { ApiError } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { ERROR_COPY, errorKind } from "../error-kind";

describe("errorKind", () => {
  it("is no connection when the phone is offline, whatever the error", () => {
    expect(errorKind(new Error("boom"), false)).toBe("network");
    expect(errorKind(new ApiError("not_found", "x"), false)).toBe("network");
  });

  it("is no connection when the request never reached the server", () => {
    expect(errorKind(new TypeError("Network request failed"), true)).toBe("network");
    expect(errorKind(new TypeError("Failed to fetch"), true)).toBe("network");
  });

  it("is a server failure for an unavailable service, a timeout or any other error", () => {
    expect(errorKind(new ApiError("unavailable", "x"), true)).toBe("server");
    expect(errorKind(new Error("timeout of 10000ms exceeded"), true)).toBe("server");
    expect(errorKind(new ApiError("resource_exhausted", "x"), true)).toBe("server");
    expect(errorKind("weird", true)).toBe("server");
  });

  it("is not allowed for a permission or sign-in refusal", () => {
    expect(errorKind(new ApiError("permission_denied", "x"), true)).toBe("forbidden");
    expect(errorKind(new ApiError("unauthenticated", "x"), true)).toBe("forbidden");
  });

  it("is gone for a not-found answer", () => {
    expect(errorKind(new ApiError("not_found", "x"), true)).toBe("notFound");
  });
});

describe("ERROR_COPY", () => {
  it("shows Try again for no connection and for a server failure", () => {
    expect(ERROR_COPY.network.action).toBe("retry");
    expect(ERROR_COPY.server.action).toBe("retry");
  });

  it("shows no Try again, a way back, for not allowed and not found", () => {
    expect(ERROR_COPY.forbidden.action).toBe("back");
    expect(ERROR_COPY.notFound.action).toBe("back");
  });

  it("gives each kind its own shared description", () => {
    const keys = Object.values(ERROR_COPY).map((c) => c.descriptionKey);
    expect(new Set(keys).size).toBe(4);
  });
});
