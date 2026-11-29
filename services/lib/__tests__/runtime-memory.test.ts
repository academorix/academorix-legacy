import { describe, expect, it, vi } from "vitest";

import { applyRuntimeMemoryPolicy, sourceMapsWanted } from "../runtime-memory";

describe("source maps in the backend process (ACA-2096)", () => {
  it("are on for a local run and off in every hosted environment", () => {
    expect(sourceMapsWanted({ cloud: "local" }, undefined)).toBe(true);
    for (const cloud of ["encore", "aws", "gcp", "azure"])
      expect(sourceMapsWanted({ cloud }, undefined), cloud).toBe(false);
  });

  it("follow ACADEMORIX_SOURCE_MAPS when it is 1 or 0, whatever the environment", () => {
    expect(sourceMapsWanted({ cloud: "encore" }, "1")).toBe(true);
    expect(sourceMapsWanted({ cloud: "local" }, "0")).toBe(false);
    expect(sourceMapsWanted({ cloud: "local" }, "yes")).toBe(true);
  });

  it("turn Node's support off only where it is not wanted", () => {
    const set = vi.spyOn(process, "setSourceMapsEnabled").mockImplementation(() => undefined);
    try {
      expect(applyRuntimeMemoryPolicy({ cloud: "local" }, undefined)).toBe(true);
      expect(set).not.toHaveBeenCalled();
      expect(applyRuntimeMemoryPolicy({ cloud: "encore" }, undefined)).toBe(false);
      expect(set).toHaveBeenCalledExactlyOnceWith(false);
    } finally {
      set.mockRestore();
    }
  });
});
