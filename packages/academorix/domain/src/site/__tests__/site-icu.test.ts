import { describe, expect, it } from "vitest";

import { checkIcu, hasIcuBranches, icuShape, parseIcu } from "../site-icu";

describe("parseIcu", () => {
  it("reads plain, formatted and plural arguments", () => {
    const p = parseIcu(
      "Hi {name}, you have {count, plural, one {# child} other {# children}} on {date, date}",
    );
    expect(p.errors).toEqual([]);
    expect(p.args.map((a) => `${a.name}|${a.kind}`)).toEqual([
      "name|plain",
      "count|plural",
      "date|date",
    ]);
    expect(Object.keys(p.args[1]!.branches!)).toEqual(["one", "other"]);
  });

  it("reads nested arguments and select", () => {
    const p = parseIcu("{g, select, f {{n} her} other {{n} their}}");
    expect(p.errors).toEqual([]);
    expect([...icuShape(p.args)].sort()).toEqual(["g|select", "n|plain"]);
  });

  it("treats quoted braces as text", () => {
    expect(parseIcu("Use '{name}' as written").args).toEqual([]);
    expect(parseIcu("It''s {x}").args.map((a) => a.name)).toEqual(["x"]);
  });

  it("reports unbalanced and unclosed braces", () => {
    expect(parseIcu("Hi {name").errors.length).toBeGreaterThan(0);
    expect(parseIcu("Hi name}").errors).toContain("unbalanced }");
    expect(parseIcu("{n, plural, one {x}").errors.length).toBeGreaterThan(0);
  });

  it("finds ICU structure in a text", () => {
    expect(hasIcuBranches("{n, plural, one {a} other {b}}")).toBe(true);
    expect(hasIcuBranches("Hello {name}")).toBe(false);
  });
});

describe("checkIcu: a translation against its English", () => {
  const en = "{count, plural, one {# branch} other {# branches}} for {academy}";

  it("passes the same arguments with the forms of the language", () => {
    const ru =
      "{count, plural, one {# филиал} few {# филиала} many {# филиалов} other {# филиала}} для {academy}";
    expect(checkIcu(en, ru, "ru")).toEqual({ errors: [], warnings: [] });
    expect(checkIcu(en, "{count, plural, other {# 个分支}} {academy}", "zh-Hans").errors).toEqual(
      [],
    );
  });

  it("refuses a broken message", () => {
    expect(checkIcu(en, "{count, plural, one {# x} other {# y}", "de").errors).toEqual([
      { code: "icu_broken" },
    ]);
  });

  it("refuses different placeholders, naming them", () => {
    const r = checkIcu("Hello {name}", "Hallo {nom}", "de");
    expect(r.errors).toEqual([{ code: "icu_placeholders_differ", names: ["name", "nom"] }]);
    expect(checkIcu("Hello {name}", "Hallo", "de").errors[0]?.code).toBe("icu_placeholders_differ");
  });

  it("refuses a plural turned plain and a plain turned plural", () => {
    expect(checkIcu("{n} children", "{n, plural, one {x} other {y}}", "de").errors[0]?.code).toBe(
      "icu_placeholders_differ",
    );
  });

  it("refuses a plural without other, or with a form the language does not have", () => {
    const noOther = checkIcu(en, "{count, plural, one {# a} few {# b}} {academy}", "ru");
    expect(noOther.errors).toContainEqual({ code: "icu_plural_other_missing", names: ["count"] });
    const bad = checkIcu(en, "{count, plural, one {# a} few {# b} other {# c}} {academy}", "de");
    expect(bad.errors).toContainEqual({
      code: "icu_plural_form_invalid",
      names: ["count"],
      forms: ["few"],
    });
    const zh = checkIcu(en, "{count, plural, one {# a} other {# b}} {academy}", "zh-Hans");
    expect(zh.errors).toContainEqual({
      code: "icu_plural_form_invalid",
      names: ["count"],
      forms: ["one"],
    });
  });

  it("accepts an exact value branch and warns about a missing form in a language with many", () => {
    const ar = checkIcu(
      en,
      "{count, plural, =0 {لا فروع} one {فرع} other {# فروع}} {academy}",
      "ar",
    );
    expect(ar.errors).toEqual([]);
    expect(ar.warnings[0]).toMatchObject({ code: "icu_plural_form_missing" });
    expect(ar.warnings[0]!.forms).toEqual(["zero", "two", "few", "many"]);
    // Two-form languages never warn.
    expect(checkIcu(en, "{count, plural, one {# a} other {# b}} {academy}", "hi").warnings).toEqual(
      [],
    );
  });

  it("French, Spanish and Portuguese allow many", () => {
    for (const l of ["fr", "es", "pt-BR"] as const)
      expect(
        checkIcu(en, "{count, plural, one {#} many {#} other {#}} {academy}", l).errors,
      ).toEqual([]);
  });
});
