import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  MONEY_SECTIONS,
  moneyTabHref,
  moneyTabOf,
  sandboxWords,
  zatcaStateIndex,
  zatcaStateOf,
  zatcaStateView,
} from "../money-model.ts";

describe("money tabs", () => {
  it("maps addresses to a tab", () => {
    assert.equal(moneyTabOf("/settings/payments"), "payments");
    assert.equal(moneyTabOf("/settings/pay"), "payments");
    assert.equal(moneyTabOf("/settings/invoicing/entities/new"), "invoicing");
    assert.equal(moneyTabOf("/settings/sales-billing"), "invoicing");
    assert.equal(moneyTabOf("/settings/general"), null);
    assert.equal(moneyTabHref("invoicing"), "/settings/invoicing");
  });
  it("draws every page the old Sales & invoicing page drew", () => {
    const pages = new Set(Object.values(MONEY_SECTIONS).flatMap((s) => s.map((x) => x.page)));
    for (const p of [
      "invoices",
      "tax",
      "currency",
      "payments",
      "refunds",
      "documents",
      "financeEmails",
    ])
      assert.ok(pages.has(p), p);
  });
});

describe("zatca states", () => {
  it("never leaves a state to colour alone", () => {
    for (const s of ["cleared", "reported", "pending", "rejected", "failed", "weird"]) {
      const v = zatcaStateView(s);
      assert.ok(v.icon);
      assert.ok(v.state);
    }
    assert.equal(zatcaStateView("Cleared").tone, "success");
    assert.equal(zatcaStateView("rejected").tone, "danger");
    assert.equal(zatcaStateView("weird").state, "unknown");
  });
  it("finds an invoice by id or number, and says nothing when the server has no row", () => {
    const idx = zatcaStateIndex([
      // Newest first: the first row of a document wins.
      { documentId: "inv_1", number: "INV-1", status: "cleared" },
      { documentId: "inv_1", number: "INV-1", status: "pending" },
      { documentId: "cn_1", documentKind: "creditNote", number: "INV-3", status: "rejected" },
    ]);
    assert.equal(zatcaStateOf(idx, { id: "inv_3", number: "INV-3" }), null);
    assert.equal(zatcaStateOf(idx, { id: "inv_1", number: "x" })?.state, "cleared");
    assert.equal(zatcaStateOf(idx, { id: "other", number: "INV-1" })?.state, "cleared");
    assert.equal(zatcaStateOf(idx, { id: "inv_2", number: "INV-2" }), null);
    assert.equal(zatcaStateOf(zatcaStateIndex(undefined), { id: "a", number: "b" }), null);
  });
  it("a missing invoice is unknown, not a blank, when the queue was cut at its cap (Y5)", () => {
    const idx = zatcaStateIndex([{ documentId: "inv_1", number: "INV-1", status: "cleared" }]);
    assert.equal(zatcaStateOf(idx, { id: "inv_9", number: "INV-9" }, false)?.state, "unknown");
    assert.equal(zatcaStateOf(idx, { id: "inv_9", number: "INV-9" }, true), null);
    // Found in the list: its own state, whatever the cap.
    assert.equal(zatcaStateOf(idx, { id: "inv_1", number: "x" }, false)?.state, "cleared");
  });
});

describe("sandbox words", () => {
  it("separates pass, warning and error", () => {
    assert.equal(sandboxWords({ status: "PASS", httpStatus: 200, messages: [] }).outcome, "ok");
    assert.equal(
      sandboxWords({ status: "REPORTED", httpStatus: 202, messages: ["note"] }).outcome,
      "warning",
    );
    assert.equal(
      sandboxWords({ status: "WARNING", httpStatus: 202, messages: [" a ", ""] }).messages[0],
      "a",
    );
    assert.equal(sandboxWords({ status: "PASS", httpStatus: 400, messages: [] }).outcome, "error");
    assert.equal(sandboxWords({ status: "ERROR", httpStatus: 200, messages: [] }).outcome, "error");
  });

  it("a status it does not know is unknown, never a green tick (Y2)", () => {
    const w = sandboxWords({ status: "NEW_STATE", httpStatus: 200, messages: [] });
    assert.equal(w.outcome, "unknown");
    assert.notEqual(w.tone, "success");
    assert.notEqual(w.icon, "check");
    assert.equal(sandboxWords({ status: "", httpStatus: 200, messages: [] }).outcome, "unknown");
  });
});
