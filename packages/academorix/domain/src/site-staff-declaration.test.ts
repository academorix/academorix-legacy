import { describe, expect, it } from "vitest";

import {
  NO_STAFF_DECLARATION,
  declarationDay,
  declarationStartsTicked,
  sameDeclarationDay,
  toStaffDeclarationStatus,
} from "./site-staff-declaration";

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
