import { describe, expect, it } from "vitest";

import {
  assertDifferentOperator,
  kindOrThrow,
  TEMPLATE_MAX,
  validBody,
  validCounsel,
  validNote,
} from "../functions/starter-policy-rules.function";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { details?: { fields?: { message: string }[] } }).details?.fields?.[0]?.message;
  }
  return undefined;
};

describe("starter policy record rules", () => {
  it("knows its kinds", () => {
    expect(kindOrThrow("terms")).toBe("terms");
    expect(code(() => kindOrThrow("cookies"))).toBe("tenancy_starter_policy_kind_unknown");
  });

  it("accepts a text with known words and normalises line ends and trailing space", () => {
    expect(validBody("Terms of {academyName}\r\nFees in {currency}.  \n\n")).toBe(
      "Terms of {academyName}\nFees in {currency}.",
    );
  });

  it("refuses an empty text, a text that is too long and a word the code cannot fill", () => {
    for (const bad of ["", "   \n", undefined, 5])
      expect(code(() => validBody(bad))).toBe("tenancy_starter_policy_body_invalid");
    expect(code(() => validBody("x".repeat(TEMPLATE_MAX + 1)))).toBe(
      "tenancy_starter_policy_body_invalid",
    );
    expect(code(() => validBody("Hello {childName}"))).toBe("tenancy_starter_policy_body_invalid");
    expect(validBody("x".repeat(TEMPLATE_MAX))).toHaveLength(TEMPLATE_MAX);
  });

  it("refuses braces that are not exactly one of the words (they would reach an academy as typed)", () => {
    for (const stray of [
      "{academy_name}",
      "{{academyName}}",
      "{academy name}",
      "{ academyName }",
      "{}",
    ])
      expect(
        code(() => validBody(`Hello ${stray}`)),
        stray,
      ).toBe("tenancy_starter_policy_body_invalid");
    expect(
      validBody("Hello {academyName}{inCountry}, fees in {currency}. {contactLine}"),
    ).toContain("{contactLine}");
  });

  it("holds the change note to 10 to 500 characters", () => {
    expect(validNote("  Counsel's wording for clause 3.  ")).toBe(
      "Counsel's wording for clause 3.",
    );
    expect(code(() => validNote("short"))).toBe("tenancy_starter_policy_body_invalid");
    expect(code(() => validNote("x".repeat(501)))).toBe("tenancy_starter_policy_body_invalid");
  });

  it("needs counsel's name and a reference", () => {
    expect(validCounsel(" A. Counsel ", " matter 2026-114 ")).toEqual({
      name: "A. Counsel",
      reference: "matter 2026-114",
    });
    expect(code(() => validCounsel("", "ref 1"))).toBe("tenancy_starter_policy_counsel_needed");
    expect(code(() => validCounsel("A. Counsel", "x"))).toBe(
      "tenancy_starter_policy_counsel_needed",
    );
    expect(code(() => validCounsel(undefined, undefined))).toBe(
      "tenancy_starter_policy_counsel_needed",
    );
  });

  it("the operator who last edited a draft cannot record its approval", () => {
    expect(code(() => assertDifferentOperator("usr_a", "usr_a"))).toBe(
      "tenancy_starter_policy_approver_must_differ",
    );
    expect(() => assertDifferentOperator("usr_a", "usr_b")).not.toThrow();
  });
});
