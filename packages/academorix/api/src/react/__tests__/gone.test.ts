import { describe, expect, it } from "vitest";

import { ApiError } from "../../core/errors";
import { withoutGone } from "../gone";

describe("withoutGone", () => {
  const live = { id: "clv_1", playback: { url: "https://video.test/x.m3u8" } };

  it("drops the copy from before once the record answers not_found", () => {
    const q = { data: live, isError: true, error: new ApiError("not_found", "gone") };
    expect(withoutGone(q).data).toBeUndefined();
    expect(withoutGone(q).error).toBe(q.error);
  });

  it("keeps the last answer through any other failure (offline, a server fault)", () => {
    const offline = { data: live, isError: true, error: new Error("Network request failed") };
    expect(withoutGone(offline)).toBe(offline);
    const fault = { data: live, isError: true, error: new ApiError("unavailable", "x") };
    expect(withoutGone(fault)).toBe(fault);
  });

  it("leaves a healthy or still-loading query alone", () => {
    const ok = { data: live, isError: false, error: null };
    expect(withoutGone(ok)).toBe(ok);
    const loading = { data: undefined, isError: false, error: null };
    expect(withoutGone(loading)).toBe(loading);
  });
});
