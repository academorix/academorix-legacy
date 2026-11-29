import { describe, expect, it } from "vitest";

import {
  customAttributeLabel,
  customAttributesFor,
  isBreakingCustomAttributeChange,
  mergeCustomAttributeValues,
  sport,
  validateCustomAttributeDraft,
  validateCustomAttributeValue,
  validateCustomAttributeValues,
  withCardValues,
  type CustomAttributeDef,
  type CustomAttributeDraft,
} from "../index";

const draft = (over: Partial<CustomAttributeDraft> = {}): CustomAttributeDraft => ({
  key: "kit_size",
  entityType: "enrollment",
  sportKey: null,
  type: "select",
  label: { en: "Kit size", ar: "مقاس الطقم" },
  validation: { options: ["S", "M", "L"] },
  ...over,
});
const def = (over: Partial<CustomAttributeDef> = {}): CustomAttributeDef => ({
  ...draft(),
  version: 1,
  archived: false,
  ...over,
});

describe("custom attribute drafts", () => {
  it("accepts a valid select field", () => {
    expect(validateCustomAttributeDraft(draft(), [])).toBeNull();
  });

  it("refuses bad keys, duplicates and coded sport keys", () => {
    expect(validateCustomAttributeDraft(draft({ key: "Kit Size" }), [])).toMatch(/Key/);
    expect(validateCustomAttributeDraft(draft(), [def()])).toMatch(/already exists/);
    const coded = sport("football").attributeSet.attributes[0]!.key;
    expect(validateCustomAttributeDraft(draft({ key: coded, sportKey: "football" }), [])).toMatch(
      /sport attribute/,
    );
  });

  it("needs an English label and options for a choice field", () => {
    expect(validateCustomAttributeDraft(draft({ label: { en: " " } }), [])).toMatch(/English/);
    expect(validateCustomAttributeDraft(draft({ validation: { options: [] } }), [])).toMatch(
      /at least one option/,
    );
    expect(
      validateCustomAttributeDraft(draft({ validation: { options: ["A", "A"] } }), []),
    ).toMatch(/unique/);
  });

  it("keeps rules to the types they fit", () => {
    expect(
      validateCustomAttributeDraft(draft({ type: "text", validation: { min: 1 } }), []),
    ).toMatch(/number/);
    expect(
      validateCustomAttributeDraft(draft({ type: "number", validation: { min: 5, max: 1 } }), []),
    ).toMatch(/Minimum/);
    expect(
      validateCustomAttributeDraft(draft({ type: "text", validation: { options: ["x"] } }), []),
    ).toMatch(/choice/);
  });
});

describe("breaking changes", () => {
  it("removing an option, a new type, required or a tighter bound is breaking", () => {
    const before = def();
    expect(isBreakingCustomAttributeChange(before, { ...before })).toBe(false);
    expect(
      isBreakingCustomAttributeChange(before, {
        type: "select",
        validation: { options: ["S", "M", "L", "XL"] },
      }),
    ).toBe(false);
    expect(
      isBreakingCustomAttributeChange(before, {
        type: "select",
        validation: { options: ["S", "M"] },
      }),
    ).toBe(true);
    expect(isBreakingCustomAttributeChange(before, { type: "text", validation: {} })).toBe(true);
    expect(
      isBreakingCustomAttributeChange(before, {
        type: "select",
        validation: { options: ["S", "M", "L"], required: true },
      }),
    ).toBe(true);
    const n = def({ type: "number", validation: { min: 0, max: 10 } });
    expect(
      isBreakingCustomAttributeChange(n, { type: "number", validation: { min: 0, max: 20 } }),
    ).toBe(false);
    expect(
      isBreakingCustomAttributeChange(n, { type: "number", validation: { min: 1, max: 10 } }),
    ).toBe(true);
  });
});

describe("values", () => {
  it("checks each type", () => {
    expect(validateCustomAttributeValue(def(), "M")).toBeNull();
    expect(validateCustomAttributeValue(def(), "XL")).toMatch(/options/);
    expect(validateCustomAttributeValue(def(), undefined)).toBeNull();
    expect(
      validateCustomAttributeValue(def({ validation: { options: ["S"], required: true } }), ""),
    ).toMatch(/required/);
    const n = def({ type: "number", validation: { min: 0, max: 10 } });
    expect(validateCustomAttributeValue(n, 11)).toMatch(/at most 10/);
    expect(validateCustomAttributeValue(n, "5")).toMatch(/number/);
    const d = def({ type: "date", validation: {} });
    expect(validateCustomAttributeValue(d, "2026-10-18")).toBeNull();
    expect(validateCustomAttributeValue(d, "18/10/2026")).toMatch(/date/);
    expect(validateCustomAttributeValue(def({ type: "boolean", validation: {} }), "yes")).toMatch(
      /yes or no/,
    );
  });

  it("validates only live fields for the record's sport", () => {
    const defs = [
      def(),
      def({ key: "school", type: "text", validation: { required: true }, sportKey: "swimming" }),
      def({ key: "old", archived: true, validation: { options: ["x"], required: true } }),
    ];
    const live = customAttributesFor(defs, "enrollment", "football");
    expect(live.map((d) => d.key)).toEqual(["kit_size"]);
    expect(validateCustomAttributeValues(live, { kit_size: "L", pace: 70 })).toBeNull();
    expect(validateCustomAttributeValues(live, { kit_size: "XXL" })).toMatch(/options/);
  });

  it("labels fall back to English", () => {
    expect(customAttributeLabel({ en: "Kit size", ar: "مقاس" }, "ar-AE")).toBe("مقاس");
    expect(customAttributeLabel({ en: "Kit size" }, "ru")).toBe("Kit size");
  });
});

describe("custom attribute round-trip", () => {
  const kit = def();
  const notes = def({ key: "notes", type: "text", validation: { maxLength: 5 } });

  it("writes live fields and keeps coded and archived values", () => {
    const r = mergeCustomAttributeValues(
      [kit, notes],
      { pac: 80, old_field: "x", notes: "hi" },
      { kit_size: "M", notes: "" },
    );
    expect(r).toEqual({ ok: true, attributes: { pac: 80, old_field: "x", kit_size: "M" } });
  });

  it("refuses an unknown key or an invalid value", () => {
    expect(mergeCustomAttributeValues([kit], {}, { pac: 99 })).toEqual({
      ok: false,
      why: expect.stringMatching(/not a field/),
    });
    expect(mergeCustomAttributeValues([kit], {}, { kit_size: "XXL" })).toMatchObject({
      ok: false,
    });
  });

  it("enforces required fields", () => {
    const req = def({ validation: { options: ["S"], required: true } });
    expect(mergeCustomAttributeValues([req], {}, {})).toMatchObject({ ok: false });
  });

  it("a card update replaces coded values and keeps custom ones", () => {
    const coded = sport("football").attributeSet.attributes[0]!.key;
    expect(withCardValues("football", { [coded]: 50, kit_size: "M" }, { [coded]: 70 })).toEqual({
      [coded]: 70,
      kit_size: "M",
    });
    expect(withCardValues("football", { [coded]: 50 }, {})).toEqual({});
  });
});
