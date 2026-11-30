import { ApiError } from "@academorix/api";
import { HttpApiError } from "@academorix/api/http";
import { describe, expect, it, vi } from "vitest";

import type { T } from "@/src/types/message.type";

import { optionalUpload, uploadsUnavailableText } from "../uploads-unavailable.function";

/* ACA-2192: every mobile upload surface says "Uploads aren't available yet" for the refusal. */

const catalogue: Record<string, string> = {
  "error.code.files_scanning_unavailable":
    "Uploads aren't available yet. You can carry on without one.",
};
const t = Object.assign((key: string) => catalogue[key] ?? key, {
  has: (key: string) => key in catalogue,
  dynamic: (key: string, fallback: string) => catalogue[key] ?? fallback,
}) as unknown as T;

const refusal = () =>
  new HttpApiError(
    "failed_precondition",
    "Uploads aren't available yet. You can carry on without one.",
    [],
    "failed_precondition",
    400,
    "files_scanning_unavailable",
  );

describe("uploadsUnavailableText", () => {
  it("maps the refusal to the catalogue sentence, and nothing else", () => {
    expect(uploadsUnavailableText(t, refusal())).toBe(
      "Uploads aren't available yet. You can carry on without one.",
    );
    expect(uploadsUnavailableText(t, new ApiError("unavailable", "down"))).toBeNull();
    expect(uploadsUnavailableText(t, new Error("boom"))).toBeNull();
  });

  it("uses the surface's own line where the upload is the point (ACA-2224)", () => {
    expect(uploadsUnavailableText(t, refusal(), "The photo can't be sent yet.")).toBe(
      "The photo can't be sent yet.",
    );
    expect(uploadsUnavailableText(t, new Error("boom"), "The photo can't be sent yet.")).toBeNull();
  });
});

describe("optionalUpload", () => {
  it("answers the upload when it goes through", async () => {
    const onUnavailable = vi.fn();
    expect(await optionalUpload(async () => "file_1", onUnavailable)).toBe("file_1");
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it("answers null and says why when uploads aren't available, so the record saves without it", async () => {
    const onUnavailable = vi.fn();
    const out = await optionalUpload(async () => {
      throw refusal();
    }, onUnavailable);
    expect(out).toBeNull();
    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("rethrows every other failure", async () => {
    const onUnavailable = vi.fn();
    await expect(
      optionalUpload(async () => {
        throw new ApiError("invalid_argument", "Too big");
      }, onUnavailable),
    ).rejects.toThrow("Too big");
    expect(onUnavailable).not.toHaveBeenCalled();
  });
});
