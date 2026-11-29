import { describe, expect, it } from "vitest";

import { ID_PREFIX, isId, type IdKind } from "../ids";

describe("ID_PREFIX", () => {
  it("gives every id kind its own prefix", () => {
    const byPrefix = new Map<string, IdKind[]>();
    for (const [kind, prefix] of Object.entries(ID_PREFIX) as [IdKind, string][])
      byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), kind]);
    const shared = [...byPrefix].filter(([, kinds]) => kinds.length > 1);
    expect(shared).toEqual([]);
  });

  it("uses lower-case letters and digits only, so the text before `_` is the prefix", () => {
    for (const prefix of Object.values(ID_PREFIX)) expect(prefix).toMatch(/^[a-z0-9]+$/);
  });

  it("tells a video track path from a trial-day track", () => {
    expect(ID_PREFIX.videoTrackPath).toBe("vtk");
    expect(ID_PREFIX.videoTrialTrack).toBe("vtt");
    expect(isId("videoTrialTrack", "vtt_1")).toBe(true);
    expect(isId("videoTrialTrack", "vtk_1")).toBe(false);
    expect(isId("videoTrackPath", "vtt_1")).toBe(false);
  });
});
