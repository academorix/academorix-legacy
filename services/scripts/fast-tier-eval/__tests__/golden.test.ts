/*
 * The fast-tier golden set itself (ACA-2642): valid, at least 40 cases, balanced English /
 * Arabic, covering classify / extract / short reply and the other fast jobs, synthetic only, and
 * every hand-written reference answer scoring 1.0 (so no rubric asks for the impossible). The
 * candidate list's legal check is tied to the provider list in @academorix/api.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { BEDROCK_MODEL_INFO, MODEL_TIER_ALLOW, MODEL_TIER_PARKED } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { JOBS, MIN_CASES, validateGolden, type GoldenSet } from "../cases";
import { EVAL_MODELS, EVAL_REGION, pickModels } from "../models";
import { scoreAnswer } from "../score";

const here = dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(readFileSync(resolve(here, "../golden.json"), "utf8")) as GoldenSet;

describe("golden set", () => {
  it("is valid", () => {
    expect(validateGolden(golden)).toEqual([]);
  });

  it("has at least 40 cases, balanced English / Arabic, every job covered", () => {
    expect(golden.cases.length).toBeGreaterThanOrEqual(MIN_CASES);
    const en = golden.cases.filter((c) => c.lang === "en").length;
    const ar = golden.cases.filter((c) => c.lang === "ar").length;
    expect(en).toBe(ar);
    for (const job of JOBS) expect(golden.cases.some((c) => c.job === job)).toBe(true);
    expect(golden.cases.some((c) => c.outLang === "ar")).toBe(true);
  });

  it("mirrors fast-tier capabilities only", () => {
    const fast = [
      "assistant.title",
      "assistant.classify",
      "family.translate",
      "family.thread-summary",
      "coach.session-notes",
      "coach.assessment-wording",
      "match.halftime-points",
      "stories.caption",
      "operator.ticket-triage",
    ];
    for (const c of golden.cases) expect(fast).toContain(c.capability);
  });

  it("scores every reference answer 1.0", () => {
    const misses = golden.cases
      .map((c) => ({ id: c.id, r: scoreAnswer(c.reference, c.expect) }))
      .filter((x) => x.r.score !== 1)
      .map(
        (x) =>
          `${x.id}: ${x.r.checks
            .filter((k) => !k.pass)
            .map((k) => k.name)
            .join(", ")}`,
      );
    expect(misses).toEqual([]);
  });

  it("refuses a set that is too small, unbalanced or carries contact data", () => {
    const one = golden.cases[0]!;
    const bad: GoldenSet = {
      ...golden,
      cases: [one, { ...one, id: one.id, prompt: "Call +971 50 123 4567 or a@b.example" }],
    };
    const p = validateGolden(bad);
    expect(p.some((x) => x.includes("at least"))).toBe(true);
    expect(p.some((x) => x.includes("duplicate id"))).toBe(true);
    expect(p.some((x) => x.includes("contact data"))).toBe(true);
  });
});

describe("candidates", () => {
  it("run in eu-north-1 and name the model in effect first", () => {
    expect(EVAL_REGION).toBe("eu-north-1");
    expect(EVAL_MODELS[0]?.id).toBe(MODEL_TIER_ALLOW.fast[0]);
    expect(EVAL_MODELS.map((m) => m.id)).toContain(MODEL_TIER_PARKED.fast);
  });

  it("mark a maker listed only when the provider or sub-processor list names it", () => {
    const listedPrefixes = new Set([
      ...BEDROCK_MODEL_INFO.map((m) => m.id.split(".")[0]),
      ...Object.values(MODEL_TIER_PARKED).map((id) => id.split(".").slice(-2)[0]),
      "amazon", // Amazon Web Services: the Bedrock sub-processor itself
    ]);
    for (const m of EVAL_MODELS) {
      const prefix = m.id.replace(/^eu\./, "").split(".")[0]!;
      expect(m.legal, m.id).toBe(listedPrefixes.has(prefix) ? "listed" : "new-maker");
    }
  });

  it("price every candidate as integers and pick the default set", () => {
    for (const m of EVAL_MODELS) {
      expect(Number.isInteger(m.priceIn) && m.priceIn > 0).toBe(true);
      expect(Number.isInteger(m.priceOut) && m.priceOut > 0).toBe(true);
    }
    expect(pickModels(null).models.length).toBe(EVAL_MODELS.filter((m) => m.inDefaultRun).length);
    expect(pickModels(["zai.glm-4.7-flash", "nope"]).unknown).toEqual(["nope"]);
  });
});
