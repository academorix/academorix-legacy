import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { EXCEPTION_LIST_CAP, INVOICE_LIST_CAP, listCut } from "#components/platform/list-cut-model.ts";
import {
  dueWords,
  familyOf,
  invoiceActionsByCost,
  invoiceAttention,
  paidPercent,
  planFor,
  planProgress,
  type InvoiceLike,
} from "../finance-model.ts";

const inv = (
  id: string,
  status: string,
  dueOn: string,
  due: number,
  payer = "u1",
): InvoiceLike => ({
  id,
  status,
  payerUserId: payer,
  dueOn,
  amountDue: { amountMinor: due, currency: "AED" },
  total: { amountMinor: 1000, currency: "AED" },
});

describe("dueWords", () => {
  it("reads overdue, today, tomorrow and soon on open invoices", () => {
    assert.deepEqual(dueWords("2026-11-14", "2026-11-17", "overdue"), { kind: "overdue", days: 3 });
    assert.deepEqual(dueWords("2026-11-17", "2026-11-17", "issued"), { kind: "today", days: 0 });
    assert.deepEqual(dueWords("2026-11-18", "2026-11-17", "issued"), { kind: "tomorrow", days: 1 });
    assert.deepEqual(dueWords("2026-11-22", "2026-11-17", "partially_paid"), {
      kind: "soon",
      days: 5,
    });
  });
  it("says nothing on a settled invoice", () => {
    assert.equal(dueWords("2026-11-01", "2026-11-17", "paid").kind, "none");
    assert.equal(dueWords("2026-11-01", "2026-11-17", "void").kind, "none");
  });
});

describe("invoiceAttention", () => {
  it("sums only what is open", () => {
    const a = invoiceAttention(
      [
        inv("a", "overdue", "2026-11-01", 300),
        inv("b", "issued", "2026-11-20", 200),
        inv("c", "partially_paid", "2026-12-30", 100),
        inv("d", "paid", "2026-11-01", 0),
      ],
      "2026-11-17",
    );
    assert.equal(a.overdueCount, 1);
    assert.equal(a.overdueMinor, 300);
    assert.equal(a.dueSoonCount, 1);
    assert.equal(a.dueSoonMinor, 200);
    assert.equal(a.partPaidCount, 1);
    assert.equal(a.cut, null);
  });

  it("says the totals are over a cut list when the server's page is full (N1)", () => {
    const rows = Array.from({ length: INVOICE_LIST_CAP }, (_, n) =>
      inv(`i${n}`, "paid", "2026-11-01", 0),
    );
    // Nothing open in the newest 200 is not "all clear": the note must show.
    const a = invoiceAttention(rows, "2026-11-17");
    assert.equal(a.overdueCount, 0);
    assert.equal(a.cut, INVOICE_LIST_CAP);
    assert.equal(familyOf(rows, rows[0]!).cut, INVOICE_LIST_CAP);
    assert.equal(familyOf(rows.slice(1), rows[1]!).cut, null);
  });
});

describe("listCut", () => {
  it("names the cap only when the list reached it", () => {
    assert.equal(listCut(199, 200), null);
    assert.equal(listCut(200, 200), 200);
    assert.equal(listCut(0, EXCEPTION_LIST_CAP), null);
  });
});

describe("familyOf", () => {
  it("groups by payer and totals the open balance in the invoice's currency", () => {
    const rows = [
      inv("a", "issued", "2026-11-20", 400),
      inv("b", "overdue", "2026-11-01", 250),
      inv("c", "paid", "2026-11-01", 0),
      inv("z", "issued", "2026-11-20", 999, "u2"),
    ];
    const f = familyOf(rows, rows[0]!);
    assert.deepEqual(
      f.others.map((r) => r.id),
      ["b", "c"],
    );
    assert.equal(f.openCount, 2);
    assert.equal(f.openMinor, 650);
  });
});

describe("plans", () => {
  const plan = (status: string, ...st: string[]) => ({
    id: status,
    invoiceId: "a",
    status,
    instalments: st.map((s, i) => ({
      n: i + 1,
      status: s,
      dueOn: `2026-1${i + 1}-01`,
      paidOn: null,
    })),
  });
  it("ignores a cancelled plan", () => {
    assert.equal(planFor([plan("cancelled", "paid")], "a"), null);
    assert.equal(planFor([plan("cancelled", "paid"), plan("active", "paid")], "a")?.id, "active");
    assert.equal(planFor([plan("active", "paid")], "b"), null);
  });
  it("counts paid, overdue and the next due date", () => {
    const p = planProgress(plan("active", "paid", "overdue", "scheduled"));
    assert.deepEqual(p, { paid: 1, count: 3, overdue: 1, nextDueOn: "2026-12-01" });
  });
});

describe("paidPercent", () => {
  it("is whole numbers inside 0 to 100", () => {
    assert.equal(paidPercent(1000, 250), 75);
    assert.equal(paidPercent(1000, 1000), 0);
    assert.equal(paidPercent(1000, 5000), 0);
    assert.equal(paidPercent(0, 0), 0);
  });
});

describe("invoiceActionsByCost", () => {
  it("orders by cost and ends with the irreversible one", () => {
    const ids = invoiceActionsByCost({
      status: "partially_paid",
      canManage: true,
      canRecord: true,
    });
    assert.deepEqual(
      ids.map((a) => a.id),
      ["pdf", "remind", "record", "credit", "void"],
    );
  });
  it("a desk role records but cannot void", () => {
    const ids = invoiceActionsByCost({ status: "issued", canManage: false, canRecord: true });
    assert.deepEqual(
      ids.map((a) => a.id),
      ["record"],
    );
  });
  it("a settled invoice offers only the PDF", () => {
    const ids = invoiceActionsByCost({ status: "paid", canManage: true, canRecord: true });
    assert.deepEqual(
      ids.map((a) => a.id),
      ["pdf"],
    );
  });
});
