import { describe, expect, it } from "vitest";
import { classRank } from "../classification";
import { DATA_CLASSES, auditClassOf, defineFieldClasses, isFieldClass } from "../field-classes";

describe("field classes", () => {
  it("knows the five classes", () => {
    expect([...DATA_CLASSES]).toEqual(["public", "internal", "personal", "special", "secret"]);
    expect(isFieldClass("secret")).toBe(true);
    expect(isFieldClass("pii")).toBe(false);
    expect(isFieldClass(3)).toBe(false);
  });

  it("returns the declared table unchanged", () => {
    const t = defineFieldClasses({ BookingRow: { customerName: "personal", status: "internal" } });
    expect(t.BookingRow.customerName).toBe("personal");
  });

  it("refuses a class that is not one of the five", () => {
    expect(() =>
      defineFieldClasses({
        BookingRow: {
          // @ts-expect-error: "pii" is the audit package's older word, not a field class.
          customerName: "pii",
        },
      }),
    ).toThrow(/BookingRow\.customerName/);
  });

  it("maps to an audit class that is never looser than the data class", () => {
    expect(auditClassOf("public")).toBe("public");
    expect(auditClassOf("internal")).toBe("internal");
    expect(auditClassOf("personal")).toBe("pii");
    expect(auditClassOf("special")).toBe("special");
    expect(auditClassOf("secret")).toBe("special");
    expect(classRank(auditClassOf("secret"))).toBeGreaterThan(classRank(auditClassOf("personal")));
  });
});
