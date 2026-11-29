import { describe, expect, it } from "vitest";

import {
  NO_STAFF_DECLARATION,
  declarationDay,
  declarationStartsTicked,
  sameDeclarationDay,
  staffDeclarationProblem,
  staffSectionPaths,
  toStaffDeclarationStatus,
} from "../site-staff-declaration";

describe("toStaffDeclarationStatus", () => {
  it("is not confirmed before any confirmation", () => {
    expect(toStaffDeclarationStatus(null, "Lina Hart")).toEqual(NO_STAFF_DECLARATION);
    expect(toStaffDeclarationStatus(undefined, null)).toEqual({
      confirmed: false,
      confirmedAt: null,
      confirmedByName: null,
    });
  });

  it("carries the server's time as ISO and the name now", () => {
    expect(
      toStaffDeclarationStatus({ confirmedAt: new Date("2026-11-17T08:30:00Z") }, " Lina Hart "),
    ).toEqual({
      confirmed: true,
      confirmedAt: "2026-11-17T08:30:00.000Z",
      confirmedByName: "Lina Hart",
    });
  });

  it("stays confirmed with no name once the member's account is erased", () => {
    for (const name of [null, undefined, "", "   "])
      expect(toStaffDeclarationStatus({ confirmedAt: "2026-11-17T08:30:00.000Z" }, name)).toEqual({
        confirmed: true,
        confirmedAt: "2026-11-17T08:30:00.000Z",
        confirmedByName: null,
      });
  });

  it("treats a row with an unreadable time as not confirmed", () => {
    expect(toStaffDeclarationStatus({ confirmedAt: "not a time" }, "Lina Hart").confirmed).toBe(
      false,
    );
  });
});

describe("the once-a-day rule", () => {
  it("counts in UTC days", () => {
    expect(declarationDay("2026-11-17T23:59:59.999Z")).toBe("2026-11-17");
    expect(sameDeclarationDay("2026-11-17T00:00:00Z", "2026-11-17T23:59:59Z")).toBe(true);
    expect(sameDeclarationDay("2026-11-17T23:59:59Z", "2026-11-18T00:00:00Z")).toBe(false);
  });
});

describe("declarationStartsTicked", () => {
  it("starts ticked when confirmed, or when the section already shows staff", () => {
    expect(declarationStartsTicked({ confirmed: true }, 0)).toBe(true);
    expect(declarationStartsTicked({ confirmed: false }, 2)).toBe(true);
    expect(declarationStartsTicked(null, 1)).toBe(true);
  });

  it("starts empty with no confirmation and nobody shown (or before the status is read)", () => {
    expect(declarationStartsTicked({ confirmed: false }, 0)).toBe(false);
    expect(declarationStartsTicked(undefined, 0)).toBe(false);
  });
});

describe("staffSectionPaths and staffDeclarationProblem", () => {
  const coaches = (items: unknown[], extra: object = {}) => ({
    kind: "coaches",
    items,
    ...extra,
  });
  const doc = (pages: object[]) => ({ pages }) as never;
  const one = { ref: "stf_abcdef" };

  it("names the visible Coaches sections that choose someone", () => {
    const d = doc([
      { sections: [{ kind: "hero" }, coaches([])] },
      { sections: [coaches([one], { hidden: true }), coaches([one])] },
      { hidden: true, sections: [coaches([one])] },
    ]);
    expect(staffSectionPaths(d)).toEqual(["pages[1].sections[1]"]);
  });

  it("is a problem only without a confirmation, naming the first section", () => {
    const d = doc([{ sections: [{ kind: "hero" }, coaches([one])] }]);
    expect(staffDeclarationProblem(d, false)).toBe(
      "pages[0].sections[1]: confirm that only staff aged 18 or over are shown",
    );
    expect(staffDeclarationProblem(d, true)).toBeNull();
  });

  it("is no problem for a site that shows no staff", () => {
    expect(staffDeclarationProblem(doc([{ sections: [coaches([])] }]), false)).toBeNull();
    expect(staffDeclarationProblem(doc([]), false)).toBeNull();
  });
});
