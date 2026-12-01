/*
 * The fast-tier eval's scorer (ACA-2642), pure: normalising (Arabic forms, digits, reasoning
 * blocks), each rubric check, JSON extraction, field matching, whole-answer scores and the
 * percentile behind p50 / p95. No network, no model.
 */
import { describe, expect, it } from "vitest";

import {
  asciiDigits,
  fieldMatches,
  firstJsonObject,
  minutesOf,
  normalize,
  normalizeLabel,
  percentile,
  runCheck,
  scoreAnswer,
  scriptShare,
  stripReasoning,
  wordCount,
} from "../score";

describe("normalize", () => {
  it("folds Arabic letter forms, diacritics, tatweel and digits", () => {
    expect(asciiDigits("١٧:٣٠ و۲")).toBe("17:30 و2");
    expect(normalize("الصالةُ المغطّاة")).toBe(normalize("الصاله المغطاه"));
    expect(normalize("أإآ ى ؤ ئ")).toBe("ااا ي و ي");
    expect(normalize("مـــرحبا")).toBe("مرحبا");
  });

  it("drops digit grouping and collapses whitespace", () => {
    expect(normalize("1,200  AED")).toBe("1200 aed");
    expect(normalize("١٬٢٠٠ درهم")).toBe("1200 درهم");
    expect(normalize("16:45, 16:00")).toBe("16:45, 16:00");
  });

  it("removes reasoning blocks and unwraps one code fence", () => {
    expect(stripReasoning("<think>hmm</think>\nhelp")).toBe("help");
    expect(stripReasoning('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("labels drop surrounding quotes and punctuation", () => {
    expect(normalizeLabel('"Help."')).toBe("help");
    expect(normalizeLabel("**records**")).toBe("records");
  });
});

describe("rubric checks", () => {
  it("counts words and lines", () => {
    expect(wordCount("one two  three")).toBe(3);
    expect(runCheck("a b c d e f g", { kind: "maxWords", n: 6 }).pass).toBe(false);
    expect(runCheck("a b", { kind: "minWords", n: 2 }).pass).toBe(true);
    expect(runCheck("1. a\n\n2. b\n3. c", { kind: "lines", min: 3, max: 3 }).pass).toBe(true);
    expect(runCheck("one\ntwo", { kind: "singleLine" }).pass).toBe(false);
  });

  it("measures the script", () => {
    expect(scriptShare("مرحبا بكم في الأكاديمية", "ar")).toBe(1);
    expect(scriptShare("hello", "ar")).toBe(0);
    expect(runCheck("Training U10 الحصص", { kind: "script", lang: "ar" }).pass).toBe(false);
    expect(runCheck("الحصص الملغاة U10", { kind: "script", lang: "ar", min: 0.6 }).pass).toBe(true);
  });

  it("matches terms after normalising, Arabic and digits included", () => {
    expect(runCheck("يبدأ عند ١٦:٤٥", { kind: "includesAll", terms: ["16:45"] }).pass).toBe(true);
    expect(runCheck("الصالة المغطاة", { kind: "includesAny", terms: ["الصاله"] }).pass).toBe(true);
    expect(runCheck("New kit for Nardo", { kind: "excludes", terms: ["nardo"] }).pass).toBe(false);
  });

  it("checks quotes, a trailing stop, regex and notRegex", () => {
    expect(runCheck('"Title"', { kind: "noQuotes" }).pass).toBe(false);
    expect(runCheck("A title.", { kind: "noTrailingStop" }).pass).toBe(false);
    expect(runCheck("١. نقطة", { kind: "regex", pattern: "^\\s*1[.)]", flags: "mu" }).pass).toBe(
      true,
    );
    expect(
      runCheck("Sunny day ☀️", { kind: "notRegex", pattern: "\\p{Extended_Pictographic}" }).pass,
    ).toBe(false);
  });
});

describe("JSON answers", () => {
  it("finds the first object around prose, fences and reasoning", () => {
    expect(firstJsonObject('Sure! {"a": "x}y", "b": {"c": 1}} done')).toEqual({
      a: "x}y",
      b: { c: 1 },
    });
    expect(firstJsonObject('<think>{"no":1}</think>```json\n{"ok":true}\n```')).toEqual({
      ok: true,
    });
    expect(firstJsonObject("no json here")).toBeNull();
    expect(firstJsonObject("{broken")).toBeNull();
  });

  it("reads times in any common shape", () => {
    expect(minutesOf("9:00")).toBe(540);
    expect(minutesOf("09.00")).toBe(540);
    expect(minutesOf("١٦:٣٠")).toBe(990);
    expect(minutesOf("5:30 pm")).toBeNull();
    expect(minutesOf(17)).toBeNull();
  });

  it("matches fields", () => {
    expect(fieldMatches("Billing", { oneOf: ["billing"] })).toBe(true);
    expect(fieldMatches("billing ", { oneOf: ["bug"] })).toBe(false);
    expect(fieldMatches("الملعب رقم ٢", { contains: ["ملعب رقم 2"] })).toBe(true);
    expect(fieldMatches("9:00", { time: "09:00" })).toBe(true);
    expect(fieldMatches(null, { null: true })).toBe(true);
    expect(fieldMatches("null", { null: true })).toBe(true);
    expect(fieldMatches("tuesday", { null: true })).toBe(false);
    expect(fieldMatches(3, { oneOf: ["3"] })).toBe(false);
  });
});

describe("scoreAnswer", () => {
  it("scores an exact label 1 or 0", () => {
    expect(scoreAnswer("Records.", { type: "exact", oneOf: ["records"] }).score).toBe(1);
    expect(scoreAnswer("records or help", { type: "exact", oneOf: ["records"] }).score).toBe(0);
  });

  it("gives partial credit on JSON fields and field rubrics", () => {
    const e = {
      type: "json" as const,
      fields: { category: { oneOf: ["billing"] }, priority: { oneOf: ["urgent"] } },
      checks: { reply: [{ kind: "maxWords" as const, n: 5 }] },
    };
    const all = scoreAnswer(
      '{"category":"billing","priority":"urgent","reply":"We are on it."}',
      e,
    );
    expect(all.score).toBe(1);
    const half = scoreAnswer('{"category":"billing","priority":"low","reply":"We are on it."}', e);
    expect(half.score).toBe(0.75);
    expect(half.checks.find((c) => c.name === "priority=oneOf")?.pass).toBe(false);
    expect(scoreAnswer("not json", e).score).toBe(0);
  });

  it("scores a rubric as the share of checks passed", () => {
    const r = scoreAnswer("Winter term renewals.", {
      type: "rubric",
      checks: [{ kind: "maxWords", n: 6 }, { kind: "noTrailingStop" }],
    });
    expect(r.score).toBe(0.5);
  });
});

describe("percentile", () => {
  it("uses the nearest rank", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([4, 1, 3, 2], 50)).toBe(2);
    expect(
      percentile(
        Array.from({ length: 20 }, (_, i) => i + 1),
        95,
      ),
    ).toBe(19);
    expect(percentile([7], 95)).toBe(7);
  });
});
