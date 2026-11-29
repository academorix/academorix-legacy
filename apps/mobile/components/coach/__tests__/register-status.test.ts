import { describe, expect, it } from "vitest";

import { afterTilePress, afterToggle, draftMarks, isHere } from "../register-status";

describe("register tile status rules", () => {
  it("present and late are here; absent and excused are not", () => {
    expect(isHere("present")).toBe(true);
    expect(isHere("late")).toBe(true);
    expect(isHere("absent")).toBe(false);
    expect(isHere("excused")).toBe(false);
  });

  it("a press on the tile switches here to absent and anything else to present", () => {
    expect(afterTilePress("present")).toBe("absent");
    expect(afterTilePress("late")).toBe("absent");
    expect(afterTilePress("absent")).toBe("present");
    expect(afterTilePress("excused")).toBe("present");
  });

  it("the Late and Excused toggles set their status and the one that is on returns to present", () => {
    expect(afterToggle("present", "late")).toBe("late");
    expect(afterToggle("late", "late")).toBe("present");
    expect(afterToggle("absent", "excused")).toBe("excused");
    expect(afterToggle("excused", "excused")).toBe("present");
    expect(afterToggle("late", "excused")).toBe("excused");
  });

  it("a draft edit overrides the saved mark and an unedited tile shows the saved mark", () => {
    const saved = { a: "present", b: "absent", c: "late" } as const;
    const shown = draftMarks(saved, {}, { b: "excused" });
    expect(shown.b).toBe("excused");
    expect(shown.a).toBe("present");
    expect(shown.c).toBe("late");
    expect(draftMarks(saved, {}, {})).toEqual(saved);
  });

  it("a queued mark sits on the saved one and the coach's later edit sits on the queued one", () => {
    const saved = { a: "present", b: "present" } as const;
    expect(draftMarks(saved, { a: "absent" }, {}).a).toBe("absent");
    expect(draftMarks(saved, { a: "absent" }, { a: "late" }).a).toBe("late");
    expect(draftMarks(saved, { a: "absent" }, {}).b).toBe("present");
  });
});
