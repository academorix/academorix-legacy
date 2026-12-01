import assert from "node:assert/strict";
import { test } from "node:test";

import type { OpsProposalStatus } from "@academorix/api";

import {
  composeReady,
  daysLeft,
  DEFAULT_VALID_DAYS,
  isOpen,
  moveChoices,
  noteToSend,
  proposalCounts,
  shownStatus,
  statusTone,
  utcDay,
  validDaysOf,
  validUntilFor,
  VALID_DAY_CHOICES,
} from "../proposals.ts";

/* Ops > Proposals (R1-32c, ACA-1015), the pure model. */

const NOW = Date.parse("2026-11-28T10:00:00Z");
const TODAY = "2026-11-28";

// The contract's list (OPS_PROPOSAL_MOVES), as the screen passes it in.
const MOVES: Record<OpsProposalStatus, readonly OpsProposalStatus[]> = {
  draft: ["sent", "withdrawn"],
  sent: ["accepted", "declined", "withdrawn"],
  accepted: [],
  declined: [],
  withdrawn: [],
};

test("a sent proposal past its last day reads as expired; the last day still stands", () => {
  assert.equal(shownStatus({ status: "sent", validUntil: "2026-11-27" }, TODAY), "expired");
  assert.equal(shownStatus({ status: "sent", validUntil: TODAY }, TODAY), "sent");
  assert.equal(shownStatus({ status: "draft", validUntil: "2026-11-01" }, TODAY), "draft");
  assert.equal(shownStatus({ status: "accepted", validUntil: "2026-11-01" }, TODAY), "accepted");
});

test("tones: each shown status has one, the words still say it", () => {
  assert.equal(statusTone("draft"), "default");
  assert.equal(statusTone("sent"), "accent");
  assert.equal(statusTone("accepted"), "success");
  assert.equal(statusTone("declined"), "danger");
  assert.equal(statusTone("withdrawn"), "default");
  assert.equal(statusTone("expired"), "warning");
});

test("open means draft or sent", () => {
  assert.equal(isOpen({ status: "draft" }), true);
  assert.equal(isOpen({ status: "sent" }), true);
  for (const s of ["accepted", "declined", "withdrawn"] as const)
    assert.equal(isOpen({ status: s }), false);
});

test("the page offers the contract's moves, without accepting an expired proposal", () => {
  assert.deepEqual(moveChoices({ status: "draft", validUntil: TODAY }, MOVES, TODAY), [
    "sent",
    "withdrawn",
  ]);
  assert.deepEqual(moveChoices({ status: "sent", validUntil: TODAY }, MOVES, TODAY), [
    "accepted",
    "declined",
    "withdrawn",
  ]);
  assert.deepEqual(moveChoices({ status: "sent", validUntil: "2026-11-01" }, MOVES, TODAY), [
    "declined",
    "withdrawn",
  ]);
  assert.deepEqual(moveChoices({ status: "accepted", validUntil: TODAY }, MOVES, TODAY), []);
});

test("days: UTC today, the last day from a choice, days left", () => {
  assert.equal(utcDay(NOW), TODAY);
  assert.equal(validUntilFor(30, NOW), "2026-12-28");
  assert.equal(validUntilFor(-3, NOW), TODAY);
  assert.ok(VALID_DAY_CHOICES.includes(DEFAULT_VALID_DAYS));
  assert.equal(validDaysOf("60"), 60);
  assert.equal(validDaysOf("45"), null);
  assert.equal(validDaysOf(""), null);
  assert.equal(daysLeft("2026-12-28", TODAY), 30);
  assert.equal(daysLeft(TODAY, TODAY), 0);
  assert.equal(daysLeft("2026-11-26", TODAY), -2);
  assert.equal(daysLeft("not a day", TODAY), 0);
});

test("counts: drafts, sent and still standing, accepted in 30 days", () => {
  const items = [
    { status: "draft" as const, validUntil: "2026-12-01", closedAt: null },
    { status: "sent" as const, validUntil: "2026-12-01", closedAt: null },
    { status: "sent" as const, validUntil: "2026-11-01", closedAt: null },
    { status: "accepted" as const, validUntil: "2026-12-01", closedAt: "2026-11-20T09:00:00Z" },
    { status: "accepted" as const, validUntil: "2026-10-01", closedAt: "2026-09-01T09:00:00Z" },
    { status: "declined" as const, validUntil: "2026-12-01", closedAt: "2026-11-25T09:00:00Z" },
  ];
  assert.deepEqual(proposalCounts(items, NOW), { drafts: 1, awaiting: 1, accepted30d: 1 });
  assert.deepEqual(proposalCounts([], NOW), { drafts: 0, awaiting: 0, accepted30d: 0 });
});

test("the compose form needs an academy and a quote; the note is optional", () => {
  const base = { tenantId: "ten_1", chargeCount: 2, note: "", noteMax: 1000 };
  assert.equal(composeReady(base), true);
  assert.equal(composeReady({ ...base, tenantId: null }), false);
  assert.equal(composeReady({ ...base, chargeCount: 0 }), false);
  assert.equal(composeReady({ ...base, note: "x".repeat(1001) }), false);
  assert.equal(noteToSend("  "), undefined);
  assert.equal(noteToSend("  Two pitches "), "Two pitches");
});
