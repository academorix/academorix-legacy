import type { BlockInput } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { Handles } from "./agent/handles";
import { blockWords, parseShowBlocks, readPath, resolveBlocks } from "./blocks";

/*
 * Answer blocks resolved on the server (blocks.ts; docs/plans/ai-assistant-phases-2026-11-11.md
 * §2.6): numbers come from the tools' raw results, never from the model; money stays in integer
 * minor units; handles resolve to records the caller's tools returned; anything that doesn't
 * resolve is dropped; the server adds the sources.
 */

const raws = {
  billing_overview: {
    children: [{ firstName: "Maya", sessionsAvailable: 4 }],
    invoices: [{ number: "INV-7", amountDue: { amountMinor: 52500, currency: "AED" } }],
  },
  athlete_summary: {
    trend: [
      { x: "Sep", y: 80 },
      { x: "Oct", y: 90 },
    ],
  },
  family_week: { sessions: [{ handle: "r2", startsAt: "2026-11-14T09:00:00Z" }] },
};

function handles() {
  const h = new Handles();
  h.add({
    kind: "invoice",
    id: "inv_1",
    label: "INV-7",
    data: {
      amountDue: { amountMinor: 52500, currency: "AED" },
      number: "INV-7",
      status: "overdue",
    },
  });
  h.add({ kind: "session", id: "evt_1", label: "U10 training" });
  h.add({ kind: "invoice", id: "inv_2", label: "INV-8", data: { status: "paid" } });
  return h;
}

const kpi = (path: string, call = "billing_overview", label = "Sessions left"): BlockInput => ({
  kind: "kpi",
  label,
  value: { call, path },
});

describe("readPath", () => {
  it("walks keys and indexes only", () => {
    expect(readPath(raws.billing_overview, "children[0].sessionsAvailable")).toBe(4);
    expect(readPath(raws.billing_overview, "children[3].sessionsAvailable")).toBeUndefined();
    expect(readPath(raws.billing_overview, "constructor")).toBeUndefined();
    expect(readPath(raws.billing_overview, "children.length")).toBeUndefined();
    expect(readPath({ a: { b: 1 } }, "a.b")).toBe(1);
  });
});

describe("resolveBlocks", () => {
  it("reads numbers and money from the tool results; never from the model", () => {
    const r = resolveBlocks(
      [
        kpi("children[0].sessionsAvailable"),
        kpi("invoices[0].amountDue", "billing_overview", "Due"),
      ],
      raws,
      handles(),
      ["billing_overview"],
    );
    expect(r.blocks[0]).toEqual({ kind: "kpi", label: "Sessions left", value: 4 });
    expect(r.blocks[1]).toEqual({
      kind: "kpi",
      label: "Due",
      money: { amountMinor: 52500, currency: "AED" },
      unit: "money",
    });
    expect(r.dropped).toBe(0);
  });

  it("drops a block whose reference doesn't resolve or has the wrong type", () => {
    const r = resolveBlocks(
      [
        kpi("children[0].firstName"),
        kpi("nothing.here"),
        kpi("children[0].sessionsAvailable", "made_up_tool"),
        {
          kind: "trend",
          label: "x",
          series: { call: "billing_overview", path: "children" },
          chart: "line",
        },
        { kind: "record_list", title: "Made up", items: ["r9"] },
      ],
      raws,
      handles(),
      [],
    );
    expect(r.blocks).toEqual([]);
    expect(r.dropped).toBe(5);
  });

  it("resolves series, record lists and timelines through handles", () => {
    const r = resolveBlocks(
      [
        {
          kind: "trend",
          label: "Attendance",
          series: { call: "athlete_summary", path: "trend" },
          chart: "line",
        },
        { kind: "record_list", title: "Coming up", items: ["r2", "r2", "r9"] },
        { kind: "timeline", title: "This week", items: { call: "family_week", path: "sessions" } },
      ],
      raws,
      handles(),
      [],
    );
    expect(r.blocks[0]!.series).toHaveLength(2);
    expect(r.blocks[1]!.items).toEqual([{ kind: "session", id: "evt_1", label: "U10 training" }]);
    expect(r.blocks[2]!.items).toEqual([
      { kind: "session", id: "evt_1", label: "U10 training", at: "2026-11-14T09:00:00Z" },
    ]);
  });

  it("a pay action needs an open invoice handle; amounts come from the record", () => {
    const r = resolveBlocks(
      [
        { kind: "action", action: "pay_invoice", record: "r1" },
        { kind: "action", action: "pay_invoice", record: "r3" },
        { kind: "action", action: "pay_invoice", record: "r2" },
        { kind: "action", action: "studio_proposal", record: "r2", instruction: "Add a rondo" },
      ],
      raws,
      handles(),
      [],
    );
    expect(r.blocks).toEqual([
      {
        kind: "action",
        action: {
          kind: "pay_invoice",
          invoiceId: "inv_1",
          number: "INV-7",
          amountDue: { amountMinor: 52500, currency: "AED" },
        },
      },
    ]);
    expect(r.dropped).toBe(3);
  });

  it("adds one source block naming the tools used", () => {
    const r = resolveBlocks(null, raws, handles(), [
      "family_week",
      "billing_overview",
      "family_week",
    ]);
    expect(r.blocks).toEqual([
      {
        kind: "source",
        items: [
          { kind: "tool", id: "family_week", label: "family_week" },
          { kind: "tool", id: "billing_overview", label: "billing_overview" },
        ],
      },
    ]);
  });
});

describe("parseShowBlocks and blockWords", () => {
  it("accepts only the catalogue; exposes labels for the output checks", () => {
    expect(parseShowBlocks({ blocks: [{ kind: "html", html: "<b>x</b>" }] })).toBeNull();
    const b = parseShowBlocks({ blocks: [kpi("children[0].sessionsAvailable")] });
    expect(b).not.toBeNull();
    expect(blockWords(b)).toBe("Sessions left");
  });
});
