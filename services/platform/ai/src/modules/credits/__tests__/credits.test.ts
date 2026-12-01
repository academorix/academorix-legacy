import { describe, expect, it } from "vitest";

import {
  creditGate,
  creditsOf,
  paidFrom,
  pauseMessage,
  questionCredits,
  questionRows,
  rowCredits,
} from "../functions/credits.function";

const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);

describe("credits from cost (ADR 0038 §3)", () => {
  it("rounds a question's cost to the nearest credit (US$0.01), half up, at least 1", () => {
    expect(creditsOf(30_800)).toBe(3);
    expect(creditsOf(14_999)).toBe(1);
    expect(creditsOf(15_000)).toBe(2);
    expect(creditsOf(4_999)).toBe(0);
    expect(questionCredits(55, true)).toBe(1); // a Haiku title on its own: minimum 1
    expect(questionCredits(0, true)).toBe(1);
    expect(questionCredits(90_000, false)).toBe(0); // nothing answered: nothing charged
  });

  it("the rows of one question sum to its rounded credits, whatever the split", () => {
    const cases = [
      [9_000, 9_000, 9_000, 9_000], // 3.6 → 4
      [1_000, 1_000, 1_000], // 0.3 → minimum 1
      [12_000, 600, 17_320], // 2.992 → 3
      [237_600], // the largest question: 24
      [4_999, 1], // 0.5 → 1
    ];
    for (const costs of cases) {
      const rows = questionRows(costs.map((costMicros) => ({ costMicros, outcome: "ok" })));
      for (const r of rows) expect(Number.isInteger(r) && r >= 0).toBe(true);
      expect(sum(rows)).toBe(questionCredits(sum(costs), true));
    }
  });

  it("the minimum of 1 is charged once: the first answered row carries it", () => {
    expect(
      questionRows([1_000, 1_000, 1_000].map((c) => ({ costMicros: c, outcome: "ok" }))),
    ).toEqual([1, 0, 0]);
  });

  it("error, held (refused) and aborted rows are charged 0 and do not count as answered", () => {
    expect(
      rowCredits({ okCostMicros: 0, answered: false }, { costMicros: 90_000, outcome: "error" }),
    ).toBe(0);
    expect(
      rowCredits({ okCostMicros: 0, answered: false }, { costMicros: 90_000, outcome: "aborted" }),
    ).toBe(0);
    const rows = questionRows([
      { costMicros: 20_000, outcome: "ok" },
      { costMicros: 50_000, outcome: "aborted" },
    ]);
    expect(rows).toEqual([2, 0]);
    expect(questionRows([{ costMicros: 50_000, outcome: "error" }])).toEqual([0]);
  });

  it("a side task (the conversation title) is folded into the question it serves", () => {
    // Three steps at 2.6 credits, then the title on the small model (55 µ$) as one more step.
    const steps = [10_000, 8_000, 8_000].map((c) => ({ costMicros: c, outcome: "ok" }));
    const withTitle = questionRows([...steps, { costMicros: 55, outcome: "ok" }]);
    expect(sum(withTitle)).toBe(3);
    expect(withTitle.at(-1)).toBe(0); // no extra credit for the title
  });

  it("pays from the plan while any is left, then from top-ups", () => {
    expect(paidFrom(990, 4, 1_000)).toEqual({ source: "plan", fromTopUp: 0 });
    expect(paidFrom(998, 4, 1_000)).toEqual({ source: "top_up", fromTopUp: 2 });
    expect(paidFrom(1_200, 3, 1_000)).toEqual({ source: "top_up", fromTopUp: 3 });
    expect(paidFrom(5_000, 3, null)).toEqual({ source: "plan", fromTopUp: 0 });
    expect(paidFrom(1_200, 0, 1_000)).toEqual({ source: "plan", fromTopUp: 0 });
  });

  it("checks member cap → academy cap → allowance → top-ups; top-ups never lift a cap", () => {
    const base = {
      memberUsed: 10,
      memberCap: 150,
      academyUsed: 100,
      academyCap: null,
      allowance: 1_000,
      topUpsLeft: 0,
    };
    expect(creditGate(base)).toEqual({ stop: null, fromTopUp: false });
    expect(creditGate({ ...base, memberUsed: 150, topUpsLeft: 500 }).stop).toBe("member_cap");
    expect(creditGate({ ...base, memberCap: 0, memberUsed: 9_999 }).stop).toBeNull();
    expect(creditGate({ ...base, academyCap: 100, topUpsLeft: 500 }).stop).toBe("academy_cap");
    expect(creditGate({ ...base, academyUsed: 1_000 }).stop).toBe("allowance");
    expect(creditGate({ ...base, academyUsed: 1_000, topUpsLeft: 1 })).toEqual({
      stop: null,
      fromTopUp: true,
    });
    expect(creditGate({ ...base, allowance: null, academyUsed: 1e6 }).stop).toBeNull();
  });

  it("the pause line says who can add credits and when they reset", () => {
    const at = new Date("2026-12-01T00:00:00Z");
    expect(pauseMessage("member_cap", 150, at)).toBe(
      "You've used your 150 AI credits for this month. They reset on 1 December 2026.",
    );
    expect(pauseMessage("allowance", null, at)).toMatch(/owner can add credits/);
    expect(pauseMessage("academy_cap", 50, at)).toMatch(/1 December 2026/);
  });
});
