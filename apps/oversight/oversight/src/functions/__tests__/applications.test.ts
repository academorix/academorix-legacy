import assert from "node:assert/strict";
import { test } from "node:test";

import type { Application } from "@academorix/oversight-api";

import {
  canRequestInformation,
  decisionResult,
  decisionsFor,
  isOpen,
  lastRequest,
  pollMs,
} from "../applications.function.ts";

const app = (status: Application["status"], can = { decide: true, requestInformation: true }) =>
  ({ status, can, timeline: [] }) as unknown as Application;

test("an application is open until it is approved or declined", () => {
  assert.equal(isOpen("received"), true);
  assert.equal(isOpen("in_review"), true);
  assert.equal(isOpen("needs_information"), true);
  assert.equal(isOpen("approved"), false);
  assert.equal(isOpen("declined"), false);
});

test("approving is not offered while information is awaited; declining is", () => {
  assert.deepEqual(decisionsFor(app("in_review")), ["approve", "decline"]);
  assert.deepEqual(decisionsFor(app("received")), ["approve", "decline"]);
  assert.deepEqual(decisionsFor(app("needs_information")), ["decline"]);
});

test("a decided application, or an official who may not decide, has no decision to take", () => {
  assert.deepEqual(decisionsFor(app("approved")), []);
  assert.deepEqual(decisionsFor(app("declined")), []);
  assert.deepEqual(decisionsFor(app("in_review", { decide: false, requestInformation: true })), []);
});

test("more information is asked for while it can be looked at and none is awaited", () => {
  assert.equal(canRequestInformation(app("received")), true);
  assert.equal(canRequestInformation(app("in_review")), true);
  assert.equal(canRequestInformation(app("needs_information")), false);
  assert.equal(canRequestInformation(app("approved")), false);
  assert.equal(
    canRequestInformation(app("in_review", { decide: true, requestInformation: false })),
    false,
  );
});

test("an application is read again while the server's clock may move it", () => {
  assert.equal(pollMs("received"), 5000);
  assert.equal(pollMs("needs_information"), 5000);
  assert.equal(pollMs("in_review"), false);
  assert.equal(pollMs("approved"), false);
  assert.equal(pollMs(undefined), false);
});

test("a decision's answer says whether it was taken or is waiting for a second approver", () => {
  assert.equal(decisionResult("approve", "approved"), "approved");
  assert.equal(decisionResult("decline", "declined"), "declined");
  assert.equal(decisionResult("approve", "in_review"), "second_approval");
  assert.equal(decisionResult("decline", "in_review"), "declined");
});

test("the last request for information is the latest event of its kind", () => {
  const events = [
    { kind: "received", at: "a" },
    { kind: "information_requested", at: "b" },
    { kind: "information_received", at: "c" },
    { kind: "information_requested", at: "d" },
  ];
  assert.equal(lastRequest({ timeline: events } as unknown as Application)?.at, "d");
  assert.equal(lastRequest({ timeline: [] } as unknown as Application), null);
});
