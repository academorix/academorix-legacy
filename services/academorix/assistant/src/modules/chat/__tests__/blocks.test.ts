import type { BlockInput } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { Handles } from "../functions/handles.function";
import {
  STUDIO_INSTRUCTION_MAX,
  blockWords,
  parseShowBlocks,
  partOfMoney,
  readPath,
  resolveBlocks,
  studioInstruction,
} from "../functions/blocks.function";

/*
 * Answer blocks resolved on the server (blocks.ts; cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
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

  it("never shows a part of a Money object as a plain number (minor units under a model label)", () => {
    const r = resolveBlocks(
      [
        kpi("invoices[0].amountDue.amountMinor", "billing_overview", "Amount due"),
        { ...kpi("children[0].sessionsAvailable"), unit: "count" } as BlockInput,
        {
          kind: "kpi",
          label: "Sessions left",
          value: { call: "billing_overview", path: "children[0].sessionsAvailable" },
          delta: { call: "billing_overview", path: "invoices[0].amountDue.amountMinor" },
        } as BlockInput,
        kpi("invoices[0].amountDue", "billing_overview", "Due"),
      ],
      raws,
      handles(),
      [],
    );
    expect(r.blocks).toEqual([
      { kind: "kpi", label: "Sessions left", value: 4, unit: "count" },
      {
        kind: "kpi",
        label: "Due",
        money: { amountMinor: 52500, currency: "AED" },
        unit: "money",
      },
    ]);
    expect(r.dropped).toBe(2);
    // Any number inside a Money object counts, whatever the key is called.
    expect(
      partOfMoney(
        { t: { m: { amountMinor: 1, currency: "AED" } } },
        { call: "t", path: "m.amountMinor" },
      ),
    ).toBe(true);
    expect(partOfMoney({ t: { n: 3 } }, { call: "t", path: "n" })).toBe(false);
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

describe("studio_proposal (item 13, `ai.studio.agent`)", () => {
  const withBoard = () => {
    const h = handles(); // r1 invoice, r2 session, r3 invoice
    h.add({ kind: "board", id: "brd_1", label: "U12 pressing", sub: "U12 Blue" }); // r4
    return h;
  };
  const proposal = (record: string, instruction?: string): BlockInput => ({
    kind: "action",
    action: "studio_proposal",
    record,
    ...(instruction !== undefined ? { instruction } : {}),
  });

  it("resolves for a board the caller's own my_boards returned, with the flag on", () => {
    const r = resolveBlocks(
      [proposal("r4", "Add a 4v4 rondo in the left half")],
      raws,
      withBoard(),
      [],
      {
        studio: true,
      },
    );
    expect(r.blocks).toEqual([
      {
        kind: "action",
        action: {
          kind: "studio_proposal",
          record: { kind: "board", id: "brd_1", label: "U12 pressing", sub: "U12 Blue" },
          instruction: "Add a 4v4 rondo in the left half",
        },
      },
    ]);
    expect(r.dropped).toBe(0);
  });

  it("is dropped with the flag off (the default), exactly as before the feature", () => {
    const b = [proposal("r4", "Add a 4v4 rondo")];
    expect(resolveBlocks(b, raws, withBoard(), []).blocks).toEqual([]);
    expect(resolveBlocks(b, raws, withBoard(), [], { studio: false }).dropped).toBe(1);
  });

  it("is dropped for anything that is not a board handle, or a made-up one", () => {
    for (const h of ["r1", "r2", "r9", "r999"])
      expect(
        resolveBlocks([proposal(h, "Add a rondo")], raws, withBoard(), [], { studio: true }).blocks,
        h,
      ).toEqual([]);
  });

  it("needs a clean instruction: present, at most 500 characters, no health or safeguarding words", () => {
    const run = (i?: string) =>
      resolveBlocks([proposal("r4", i)], raws, withBoard(), [], { studio: true }).blocks.length;
    expect(run(undefined)).toBe(0);
    expect(run("Rest Sam, his knee injury is back")).toBe(0);
    expect(run("Keep the safeguarding concern player out")).toBe(0);
    expect(run("x".repeat(STUDIO_INSTRUCTION_MAX))).toBe(1);
    expect(studioInstruction("x".repeat(STUDIO_INSTRUCTION_MAX + 1))).toBeNull();
    expect(studioInstruction(" Move the\nwinger <b>wider</b>\u0000 ")).toBe(
      "Move the winger b wider /b",
    );
    expect(studioInstruction("   ")).toBeNull();
    expect(studioInstruction(42)).toBeNull();
  });

  it("puts the instruction through the output checks with the answer text", () => {
    expect(blockWords([proposal("r4", "Add a 4v4 rondo")])).toBe("Add a 4v4 rondo");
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
