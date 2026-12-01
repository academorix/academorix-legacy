import { describe, expect, it } from "vitest";

import { ShowBlocksInput } from "../assistant-blocks";

/* The answer block catalogue (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md §2.6). */

const ok = (blocks: unknown[]) => ShowBlocksInput.safeParse({ blocks }).success;
const ref = { call: "billing_overview", path: "children[0].sessionsAvailable" };

describe("ShowBlocksInput", () => {
  it("accepts each kind with references and handles", () => {
    expect(
      ok([
        { kind: "kpi", label: "Sessions left", value: ref, unit: "count" },
        {
          kind: "trend",
          label: "Attendance",
          series: { call: "athlete_summary", path: "trend" },
          chart: "line",
        },
        { kind: "record_list", title: "Today", items: ["r1", "r2"] },
        { kind: "timeline", title: "This week", items: { call: "family_week", path: "sessions" } },
        { kind: "action", action: "pay_invoice", record: "r3" },
        { kind: "action", action: "studio_proposal", record: "r4", instruction: "Add a 4v4 rondo" },
      ]),
    ).toBe(true);
  });

  it("never takes a typed number, HTML, an unknown kind or an id instead of a handle", () => {
    expect(ok([{ kind: "kpi", label: "Sessions", value: 4 }])).toBe(false);
    expect(ok([{ kind: "html", html: "<b>hi</b>" }])).toBe(false);
    expect(ok([{ kind: "record_list", title: "Today", items: ["evt_123"] }])).toBe(false);
    expect(ok([{ kind: "kpi", label: "x", value: { call: "a", path: "a; DROP" } }])).toBe(false);
    expect(ok([{ kind: "kpi", label: "x", value: ref, extra: 1 }])).toBe(false);
  });

  it("at most 6 blocks, 8 items, a 40-character label", () => {
    const kpi = { kind: "kpi", label: "Sessions", value: ref };
    expect(ok(Array.from({ length: 7 }, () => kpi))).toBe(false);
    expect(ok([])).toBe(false);
    expect(
      ok([
        { kind: "record_list", title: "x", items: Array.from({ length: 9 }, (_, i) => `r${i}`) },
      ]),
    ).toBe(false);
    expect(ok([{ ...kpi, label: "x".repeat(41) }])).toBe(false);
  });
});
