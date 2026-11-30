import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import * as React from "react";
import ts from "typescript";

import {
  alertState,
  allReachedTicked,
  closeNeedsReached,
  handoffState,
  notDelivered,
  notDeliveredReasonKey,
  rollCallGroups,
  sentToast,
} from "../../src/components/dashboard/safety/emergency-model.ts";

// Execute the real component and toast handler, with hooks and drawer primitives replaced at
// the boundary. No DOM or application shell is needed to inspect the drawer action and press it.
const file = ts.createSourceFile(
  "emergency-view.tsx",
  readFileSync(
    new URL("../../src/components/dashboard/safety/emergency-view.tsx", import.meta.url),
    "utf8",
  ),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const source = file.statements
  .filter(
    (s) =>
      ts.isFunctionDeclaration(s) &&
      ["RollCall", "HandoffSection", "announceSent"].includes(s.name?.text),
  )
  .map((s) => s.getText(file))
  .join("\n");
const compiled = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
}).outputText;
const key = (s) => `console.care.safety.emergency.${s}`;

function render({ running = false, pending = true, answer, recipients = [], ticked } = {}) {
  const b = {
    id: "emb_test",
    title: "Gate closed",
    message: "Stay inside",
    sentByName: "Staff",
    sentAt: "2026-11-14T10:00:00Z",
    notifiedAt: "2026-11-14T10:00:00Z",
    handoffCompletedAt: "2026-11-14T10:00:00Z",
    closedAt: null,
    handedOff: 0,
    recipients,
    sessions: [],
    rollCall: { total: 0, acknowledged: 0 },
    cancelPending: pending,
    cancelRunning: running,
    notCancelled: [],
    sessionsCancelled: 0,
  };
  const calls = [];
  const notices = [];
  const context = {
    React,
    alertState,
    rollCallGroups,
    handoffState,
    CircleCheck: "CircleCheck",
    Clock: "Clock",
    TriangleExclamation: "TriangleExclamation",
    sentToast,
    useT: () => (k) => k,
    useSafetyLabels: () => ({ emergencyKind: () => "Security" }),
    useEmergencyBroadcast: () => ({ data: b }),
    useCloseEmergencyBroadcast: () => ({
      mutateAsync: async (req) => void calls.push(`close:${req.id}`),
    }),
    useConfirmEmergencyReached: () => ({
      mutateAsync: async (req) => void calls.push(`reached:${req.userIds.join(",")}`),
    }),
    notDelivered,
    allReachedTicked,
    closeNeedsReached,
    notDeliveredReasonKey,
    errorMessage: (e) => String(e),
    useDiscardEmergencyBroadcast: () => ({}),
    useResendEmergencyBroadcast: () => ({
      isPending: false,
      mutateAsync: async (req) => {
        calls.push(req.id);
        return { ...b, ...answer };
      },
    }),
    // The close confirmation's ticks come from the test; every other state is its initial value.
    useState: (value) => [
      Object.prototype.toString.call(value) === "[object Set]" && ticked ? ticked : value,
      () => {},
    ],
    useMemo: (fn) => fn(),
    formatWhen: () => "Today",
    notify: Object.fromEntries(
      ["success", "warning", "apiError", "danger"].map((kind) => [
        kind,
        (title) => notices.push({ kind, title }),
      ]),
    ),
    ...Object.fromEntries(
      [
        "ResourceDrawer",
        "StateChip",
        "RollCallSummary",
        "DrawerSection",
        "RecipientList",
        "ConfirmDialog",
        "ReachedChecklist",
      ].map((name) => [name, name]),
    ),
  };
  const component = runInNewContext(`${compiled}\nRollCall`, context);
  const tree = component({ id: b.id });
  const drawer = tree.props.children.find((child) => child.type === "ResourceDrawer");
  const closeDialog = tree.props.children.find((child) => child.type === "ConfirmDialog");
  return { action: drawer.props.secondary?.[0], calls, notices, closeDialog };
}

it("a live cancel lease disables the drawer action and labels it as cancelling", () => {
  const { action, calls } = render({ running: true });
  assert.equal(action.label, key("cancelRunning"));
  assert.equal(action.isDisabled, true);
  assert.deepEqual(calls, []);
});

it("an expired or absent lease offers a retry; a still-pending response warns, never succeeds", async () => {
  for (const cancelRunning of [true, false]) {
    const { action, calls, notices } = render({ answer: { cancelRunning, cancelPending: true } });
    assert.equal(action.label, key("cancelSessionsNow"));
    assert.equal(action.isDisabled, false);
    action.onPress();
    await new Promise(setImmediate);
    assert.deepEqual(calls, ["emb_test"]);
    assert.deepEqual(notices, [{ kind: "warning", title: key("cancelPending") }]);
  }
});

it("a completed retry succeeds and a completed view has no cancel action", async () => {
  const { action, notices } = render({
    answer: { cancelPending: false, cancelRunning: false, sessionsCancelled: 1 },
  });
  action.onPress();
  await new Promise(setImmediate);
  assert.deepEqual(notices, [{ kind: "success", title: key("alertSent") }]);
  assert.equal(render({ pending: false }).action, undefined);
});

// ACA-2251: closing an alert with people it could not reach.
const undelivered = [
  { userId: "usr_a", name: "A", delivery: "not_delivered", deliveryReason: "no_device", ack: null },
  { userId: "usr_b", name: "B", delivery: "not_delivered", deliveryReason: "failed", ack: null },
  { userId: "usr_c", name: "C", delivery: null, ack: null },
];

it("close lists the not-delivered people and stays disabled until each is ticked", () => {
  const { closeDialog } = render({ pending: false, recipients: undelivered });
  assert.equal(closeDialog.props.spec.body.type, "ReachedChecklist");
  assert.deepEqual(
    closeDialog.props.spec.body.props.people.map((r) => r.userId),
    ["usr_a", "usr_b"],
  );
  assert.equal(closeDialog.props.spec.confirmDisabled, true);
  const one = render({ pending: false, recipients: undelivered, ticked: new Set(["usr_a"]) });
  assert.equal(one.closeDialog.props.spec.confirmDisabled, true);
});

it("with everyone ticked, Close confirms them reached first, then closes", async () => {
  const { closeDialog, calls, notices } = render({
    pending: false,
    recipients: undelivered,
    ticked: new Set(["usr_a", "usr_b"]),
  });
  assert.equal(closeDialog.props.spec.confirmDisabled, false);
  await closeDialog.props.onConfirm();
  assert.deepEqual(calls, ["reached:usr_a,usr_b", "close:emb_test"]);
  assert.deepEqual(notices, [{ kind: "success", title: key("alertClosed") }]);
});

it("an alert everyone received closes as before: no checklist, no confirm call", async () => {
  const { closeDialog, calls } = render({ pending: false, recipients: [undelivered[2]] });
  assert.equal(typeof closeDialog.props.spec.body, "string");
  assert.equal(closeDialog.props.spec.confirmDisabled, false);
  await closeDialog.props.onConfirm();
  assert.deepEqual(calls, ["close:emb_test"]);
});
