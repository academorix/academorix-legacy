/*
 * The invoices list against the FinanceInvoices board (ACA-2646): the head (Accountant CSV and New
 * invoice), the four tiles and the filters they toggle, the views strip (Open, Overdue with its
 * warning, Drafts, Void) as built-in views of the shared table, and the family-first columns. The
 * invoice record (a drawer on this page) is held for an owner decision and not checked here.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { isOpenNotDue, isOverdue, owedNow } from "../overview-model.ts";

const view = readFileSync(new URL("../../finance-view.tsx", import.meta.url), "utf8");
const list = view.slice(
  view.indexOf("export function FinanceView"),
  view.indexOf("// --- payments"),
);
const table = readFileSync(new URL("../../crud/resource-table.tsx", import.meta.url), "utf8");

describe("the invoices list head and tiles", () => {
  it("offers Accountant CSV and New invoice, and no import or key cap on a button face", () => {
    assert.match(list, /console\.money\.taxExport\.button/);
    assert.doesNotMatch(list, /<ShortcutButton/);
    assert.doesNotMatch(view, /openingBalances\.import"\)}\s*shortcut=/);
  });
  it("draws billed this month, collected, open not yet due and overdue (warning words)", () => {
    for (const key of ["kpi.billedIn", "kpi.collected", "kpi.notDue", "kpi.overdue"])
      assert.ok(list.includes(`console.finance.invoices.${key}`), key);
    assert.match(list, /tone=\{summary\.owed\.overdueCount \? "warning" : undefined\}/);
  });
  it("counts the same invoices the toggled filter shows", () => {
    assert.match(list, /\{\.\.\.toggle\("notDue"\)\}/);
    assert.match(list, /\{\.\.\.toggle\("overdue"\)\}/);
    assert.match(list, /v === "notDue"\s*\? isOpenNotDue\(r, today\)/);
    assert.match(list, /v === "overdue"\s*\? isOverdue\(r, today\)/);
    const today = "2026-11-14";
    const rows = [
      { status: "issued", dueOn: "2026-11-12", issuedOn: "2026-11-01" },
      { status: "issued", dueOn: "2026-11-20", issuedOn: "2026-11-01" },
      { status: "overdue", dueOn: "2026-11-05", issuedOn: "2026-10-20" },
    ].map((r) => ({
      ...r,
      total: { amountMinor: 100, currency: "AED" },
      amountDue: { amountMinor: 100, currency: "AED" },
      tax: { amountMinor: 0, currency: "AED" },
    }));
    const owed = owedNow(rows, today, "AED");
    assert.equal(owed.overdueCount, rows.filter((r) => isOverdue(r, today)).length);
    assert.equal(owed.notDueCount, rows.filter((r) => isOpenNotDue(r, today)).length);
  });
});

describe("the views strip and the columns", () => {
  it("adds Open, Overdue (with the amount overdue), Drafts and Void after All", () => {
    assert.match(list, /presetViews=\{\[/);
    for (const id of ["open", "overdue", "drafts", "void"])
      assert.ok(list.includes(`id: "${id}"`), id);
    assert.match(list, /console\.finance\.invoices\.view\.overdueNote/);
  });
  it("treats a built-in view as a tab with a count, never as a personal view", () => {
    assert.match(table, /presetViews\?: readonly PresetView\[\]/);
    assert.match(table, /resolveTab\(allViews, x\.view\)/);
    assert.match(table, /if \(!isPreset\(v\.id\)\) remember\(\{ hidden: v\.hidden \}\)/);
  });
  it("leads with the family, then status, due, amount and balance", () => {
    const cols = view.slice(
      view.indexOf("const invoiceColumns"),
      view.indexOf("function InvoiceDetail"),
    );
    const at = (id: string) => cols.indexOf(`id: "${id}"`);
    assert.ok(at("number") < at("family"));
    assert.ok(at("family") < at("status"));
    assert.ok(at("status") < at("due"));
    assert.ok(at("due") < at("total"));
    assert.ok(at("total") < at("amountDue"));
    assert.match(cols, /console\.finance\.invoices\.issuedOn/);
  });
});
