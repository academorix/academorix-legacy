import { describe, expect, it } from "vitest";

import { pickerOptions } from "../picker-options.function";

describe("pickerOptions", () => {
  it("a staff official photo is always a square crop, without EXIF", () => {
    const o = pickerOptions("staff-photo");
    expect(o.allowsEditing).toBe(true);
    expect(o.aspect).toEqual([1, 1]);
    expect(o.exif).toBe(false);
    // A caller's aspect never changes it.
    expect(pickerOptions("staff-photo", [4, 3]).aspect).toEqual([1, 1]);
  });

  it("documents and goal check-ins keep the whole picture", () => {
    expect(pickerOptions("document").allowsEditing).toBe(false);
    expect(pickerOptions("goal-photo").allowsEditing).toBe(false);
  });

  it("other purposes keep the caller's aspect", () => {
    expect(pickerOptions("pickup-photo", [1, 1]).aspect).toEqual([1, 1]);
    expect(pickerOptions("card-photo").aspect).toBeUndefined();
  });
});
