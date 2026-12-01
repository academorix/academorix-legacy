import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { liftRowActions, type LiftDeps } from "../bulk-from-rows.ts";
import type { RowAction } from "../types.ts";

type Row = { id: string; open: boolean };
const rows: Row[] = [
  { id: "a", open: true },
  { id: "b", open: false },
  { id: "c", open: true },
];

function deps() {
  const calls: { ran: string[]; skipped: number }[] = [];
  const d: LiftDeps<Row> = {
    run: async (sel, write, applies) => {
      const ok = applies ? sel.filter(applies) : sel;
      for (const r of ok) await write(r);
      calls.push({ ran: ok.map((r) => r.id), skipped: sel.length - ok.length });
    },
    confirm: (action, count, tone) => ({
      title: `${action}:${count}`,
      body: "",
      confirmLabel: action,
      tone,
    }),
    noneApply: "none",
  };
  return { d, calls };
}

describe("liftRowActions", () => {
  it("lifts only the row actions marked bulk, after the declared ones", () => {
    const { d } = deps();
    const actions: RowAction<Row>[] = [
      { id: "edit", label: "Edit", onAction: () => {} },
      { id: "close", label: "Close", bulk: true, onAction: () => {} },
    ];
    const out = liftRowActions(actions, rows, [{ id: "x", label: "X", onAction: () => {} }], d);
    assert.deepEqual(
      out.map((a) => a.id),
      ["x", "close"],
    );
  });

  it("a declared bulk action with the same id wins", () => {
    const { d } = deps();
    const out = liftRowActions(
      [{ id: "close", label: "Close", bulk: true, onAction: () => {} }],
      rows,
      [{ id: "close", label: "Declared", onAction: () => {} }],
      d,
    );
    assert.equal(out.length, 1);
    assert.equal(out[0]!.label, "Declared");
  });

  it("runs the row write over the rows it applies to, one at a time", async () => {
    const { d, calls } = deps();
    const seen: string[] = [];
    const [a] = liftRowActions(
      [
        {
          id: "close",
          label: "Close",
          bulk: { label: "Close selected" },
          isAvailable: (r) => r.open,
          onAction: async (r) => {
            seen.push(r.id);
          },
        },
      ],
      rows,
      [],
      d,
    );
    assert.equal(a!.label, "Close selected");
    assert.equal(a!.confirm, undefined);
    await a!.onAction(rows);
    assert.deepEqual(seen, ["a", "c"]);
    assert.deepEqual(calls, [{ ran: ["a", "c"], skipped: 1 }]);
  });

  it("a destructive action asks with the count of rows it applies to", () => {
    const { d } = deps();
    const [a] = liftRowActions(
      [
        {
          id: "delete",
          label: "Delete",
          tone: "danger",
          bulk: true,
          isAvailable: (r) => r.open,
          onAction: () => {},
        },
      ],
      rows,
      [],
      d,
    );
    const spec = a!.confirm!(rows)!;
    assert.equal(spec.title, "Delete:2");
    assert.equal(spec.tone, "danger");
  });

  it("a list's own bulk confirm sees the applicable rows and may not ask", () => {
    const { d } = deps();
    const seen: string[][] = [];
    const [a] = liftRowActions(
      [
        {
          id: "toggle",
          label: "Toggle",
          isAvailable: (r) => r.id !== "b",
          bulk: {
            confirm: (sel) => {
              seen.push(sel.map((r) => r.id));
              const off = sel.filter((r) => r.open).length;
              return off > 0
                ? { title: `off:${off}`, body: "", confirmLabel: "Toggle" }
                : undefined;
            },
          },
          onAction: () => {},
        },
      ],
      rows,
      [],
      d,
    );
    assert.equal(a!.confirm!(rows)!.title, "off:2");
    assert.equal(a!.confirm!([rows[1]!]), undefined);
    assert.deepEqual(seen, [["a", "c"], []]);
  });

  it("runs the bulk write instead of the row handler when given", async () => {
    const { d } = deps();
    const row: string[] = [];
    const bulk: string[] = [];
    const [a] = liftRowActions(
      [
        {
          id: "toggle",
          label: "Toggle",
          bulk: {
            write: async (r) => {
              bulk.push(r.id);
            },
          },
          onAction: (r) => {
            row.push(r.id);
          },
        },
      ],
      rows,
      [],
      d,
    );
    await a!.onAction(rows);
    assert.deepEqual(bulk, ["a", "b", "c"]);
    assert.deepEqual(row, []);
  });

  it("shows disabled with the reason when it applies to none of the selection", () => {
    const { d } = deps();
    const [a] = liftRowActions(
      [{ id: "close", label: "Close", bulk: true, isAvailable: (r) => r.open, onAction: () => {} }],
      [rows[1]!],
      [],
      d,
    );
    assert.equal(a!.notNow, "none");
  });
});
