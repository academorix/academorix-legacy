#!/usr/bin/env node
/* Spec 056: row action visibility per row. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { visibleRowActions } from "../../src/components/dashboard/crud/row-actions-visibility.ts";

const makeAction = (id, label, isAvailable) => ({ id, label, onAction: () => {}, isAvailable });

test("an action without isAvailable is always visible", () => {
  const actions = [
    makeAction("edit", "Edit", undefined),
    makeAction("delete", "Delete", undefined),
  ];
  const row = { id: 1, name: "Test" };
  assert.deepEqual(visibleRowActions(actions, row), actions);
});

test("isAvailable false hides the action for that row only", () => {
  const actions = [
    makeAction("edit", "Edit", undefined),
    makeAction("refund", "Refund", (row) => row.paid),
    makeAction("delete", "Delete", undefined),
  ];
  const paidRow = { id: 1, name: "Paid", paid: true };
  const unpaidRow = { id: 2, name: "Unpaid", paid: false };

  // Paid row sees all actions
  assert.equal(visibleRowActions(actions, paidRow).length, 3);
  assert.deepEqual(
    visibleRowActions(actions, paidRow).map((a) => a.id),
    ["edit", "refund", "delete"],
  );

  // Unpaid row doesn't see refund
  assert.equal(visibleRowActions(actions, unpaidRow).length, 2);
  assert.deepEqual(
    visibleRowActions(actions, unpaidRow).map((a) => a.id),
    ["edit", "delete"],
  );
});

test("order is kept", () => {
  const actions = [
    makeAction("a", "A", (row) => row.showA),
    makeAction("b", "B", (row) => row.showB),
    makeAction("c", "C", (row) => row.showC),
    makeAction("d", "D", (row) => row.showD),
  ];
  const row = { showA: true, showB: false, showC: true, showD: false };
  const visible = visibleRowActions(actions, row);
  assert.deepEqual(
    visible.map((a) => a.id),
    ["a", "c"],
  );
});

test("a row with no visible action gets an empty list", () => {
  const actions = [
    makeAction("edit", "Edit", (row) => row.canEdit),
    makeAction("delete", "Delete", (row) => row.canDelete),
  ];
  const row = { canEdit: false, canDelete: false };
  assert.deepEqual(visibleRowActions(actions, row), []);
});
