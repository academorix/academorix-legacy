import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  currentStepOf,
  dueTopics,
  failureOf,
  figuresOf,
  matchOf,
  payoutBankShown,
  payoutRowBank,
  scheduleParts,
  setupSteps,
  statementAddsUp,
  statementRows,
  weekdayKey,
  type SetupLike,
} from "../pay-model.ts";

const balance = {
  balanceMinor: 10_000,
  availableMinor: 8_000,
  onTheWayMinor: 2_500,
  heldMinor: 500,
  nextPayout: { amountMinor: 8_000, arrivalDate: "2026-11-20", status: "in_transit" },
};

describe("figuresOf", () => {
  it("uses Stripe's figures when Stripe was read", () => {
    const f = figuresOf(balance, "ok");
    assert.equal(f.source, "stripe");
    assert.equal(f.availableMinor, 8_000);
    assert.equal(f.onTheWayMinor, 2_500);
    assert.equal(f.heldMinor, 500);
    assert.equal(f.nextPayout?.amountMinor, 8_000);
  });
  it("treats an older server (no state) with Stripe figures as read", () => {
    assert.equal(figuresOf(balance, undefined).source, "stripe");
  });
  it("falls back to the ledger and invents nothing when Stripe was not read", () => {
    const f = figuresOf(balance, "unavailable");
    assert.equal(f.source, "ledger");
    assert.equal(f.availableMinor, 10_000);
    assert.equal(f.onTheWayMinor, null);
    assert.equal(f.nextPayout, null);
    assert.equal(f.heldMinor, 500);
  });
  it("falls back to the ledger when Stripe says ok but sent no figure", () => {
    assert.equal(figuresOf({ balanceMinor: 7 }, "ok").source, "ledger");
  });
  it("keeps a real zero on the way as zero, not unknown", () => {
    assert.equal(figuresOf({ ...balance, onTheWayMinor: 0 }, "ok").onTheWayMinor, 0);
  });
});

const statement = {
  openingMinor: 1_000,
  collectedMinor: 20_000,
  feesMinor: 300,
  stripeFeesMinor: 600,
  refundedMinor: 2_000,
  heldMinor: 500,
  paidOutMinor: 9_000,
  otherMinor: -100,
  closingMinor: 9_000,
};

describe("statement", () => {
  it("signs the movements and ends on the closing balance", () => {
    const rows = statementRows(statement);
    assert.deepEqual(
      rows.map((r) => r.id),
      ["opening", "collected", "fees", "stripeFees", "refunded", "paidOut", "other", "closing"],
    );
    assert.equal(rows.find((r) => r.id === "fees")?.minor, -300);
    // A zero movement stays zero, never minus zero.
    assert.ok(
      Object.is(
        statementRows({ ...statement, feesMinor: 0 }).find((r) => r.id === "fees")?.minor,
        0,
      ),
    );
    assert.equal(rows.find((r) => r.id === "paidOut")?.minor, -9_000);
    assert.equal(rows.at(-1)?.minor, 9_000);
  });
  it("adds up, and says so when it does not", () => {
    assert.equal(statementAddsUp(statement), true);
    assert.equal(statementAddsUp({ ...statement, closingMinor: 9_001 }), false);
  });
});

describe("matchOf", () => {
  it("never run", () => assert.equal(matchOf({}).state, "never"));
  it("no drift", () =>
    assert.equal(
      matchOf({ lastReconciledAt: "2026-11-17T00:00:00Z", driftMinor: 0 }).state,
      "matches",
    ));
  it("a drift keeps its size", () => {
    const m = matchOf({ lastReconciledAt: "2026-11-17T00:00:00Z", driftMinor: -250 });
    assert.deepEqual(m, { state: "differs", driftMinor: -250 });
  });
});

describe("schedule and failure words", () => {
  it("reads each interval", () => {
    assert.equal(scheduleParts(null), null);
    assert.deepEqual(
      scheduleParts({
        interval: "weekly",
        delayDays: 2,
        weeklyAnchor: "friday",
        monthlyAnchor: null,
      }),
      { kind: "weekly", days: 2, weekday: "friday", day: null },
    );
    assert.equal(
      scheduleParts({ interval: "monthly", delayDays: 7, weeklyAnchor: null, monthlyAnchor: 15 })
        ?.day,
      15,
    );
    assert.equal(
      scheduleParts({
        interval: "manual",
        delayDays: null,
        weeklyAnchor: null,
        monthlyAnchor: null,
      })?.kind,
      "manual",
    );
    assert.equal(weekdayKey("Friday"), "friday");
    assert.equal(weekdayKey("someday"), null);
  });
  it("words a failed payout, and only a failed one", () => {
    assert.equal(failureOf("paid", "declined"), null);
    assert.equal(failureOf("failed", "invalid_account_number"), "invalid_account_number");
    assert.equal(failureOf("failed", "brand_new_code"), "other");
    assert.equal(failureOf("failed", null), "other");
  });
});

const fresh: SetupLike = {
  state: "not_started",
  paused: false,
  connected: false,
  detailsSubmitted: false,
  payoutsEnabled: false,
  currentlyDue: [],
};

describe("due topics", () => {
  it("groups Stripe keys into plain topics, bank first, each once", () => {
    assert.deepEqual(
      dueTopics([
        "individual.dob.day",
        "external_account",
        "individual.id_number",
        "tos_acceptance.date",
      ]),
      ["bank", "identity", "terms"],
    );
    assert.deepEqual(dueTopics(["something.new"]), ["other"]);
    assert.deepEqual(dueTopics([]), []);
  });
});

describe("setupSteps", () => {
  it("nothing started: all Not active", () => {
    assert.deepEqual(setupSteps(fresh), ["not_active", "not_active", "not_active", "not_active"]);
    assert.equal(currentStepOf(setupSteps(fresh)), 0);
  });
  it("connected, details not submitted: business needs information", () => {
    const s = setupSteps({ ...fresh, state: "onboarding", connected: true });
    assert.deepEqual(s, ["active", "needs_info", "not_active", "not_active"]);
  });
  it("bank still due after the details: the bank step needs information", () => {
    const s = setupSteps({
      ...fresh,
      state: "restricted",
      connected: true,
      detailsSubmitted: true,
      currentlyDue: ["external_account"],
    });
    assert.deepEqual(s, ["active", "active", "needs_info", "needs_info"]);
  });
  it("submitted and nothing due but not live: In review", () => {
    const s = setupSteps({
      ...fresh,
      state: "onboarding",
      connected: true,
      detailsSubmitted: true,
    });
    assert.deepEqual(s, ["active", "active", "in_review", "in_review"]);
  });
  it("live: every step Active and no next step", () => {
    const s = setupSteps({
      ...fresh,
      state: "active",
      connected: true,
      detailsSubmitted: true,
      payoutsEnabled: true,
    });
    assert.deepEqual(s, ["active", "active", "active", "active"]);
    assert.equal(currentStepOf(s), -1);
  });
  it("paused is never Active at the last step", () => {
    const s = setupSteps({
      ...fresh,
      state: "active",
      paused: true,
      connected: true,
      detailsSubmitted: true,
      payoutsEnabled: true,
    });
    assert.equal(s[3], "in_review");
  });
});

describe("figuresOf with a statement", () => {
  it("shows the statement closing when Stripe was not read", () => {
    const f = figuresOf(
      { balanceMinor: 10_000, statement: { closingMinor: 9_000 } },
      "unavailable",
    );
    assert.equal(f.availableMinor, 9_000);
    assert.equal(f.fromStatement, true);
  });
  it("keeps the ledger balance when there is no statement", () => {
    const f = figuresOf({ balanceMinor: 10_000 }, "not_connected");
    assert.equal(f.availableMinor, 10_000);
    assert.equal(f.fromStatement, false);
  });
  it("keeps Stripe's figure when Stripe was read", () => {
    const f = figuresOf({ ...balance, statement: { closingMinor: 1 } }, "ok");
    assert.equal(f.availableMinor, 8_000);
    assert.equal(f.fromStatement, false);
  });
});

describe("payout bank (ACA-1067, CN-17)", () => {
  const bank = { last4: "4321", bankName: "Emirates NBD" };
  it("words all four payoutRead states for the status", () => {
    assert.deepEqual(payoutBankShown({ payoutBank: bank, payoutRead: "read" }), {
      kind: "bank",
      ...bank,
    });
    assert.deepEqual(payoutBankShown({ payoutBank: null, payoutRead: "read" }), { kind: "none" });
    assert.deepEqual(payoutBankShown({ payoutBank: null, payoutRead: "failed" }), {
      kind: "failed",
    });
    assert.deepEqual(payoutBankShown({ payoutBank: null, payoutRead: "withheld" }), {
      kind: "withheld",
    });
    assert.deepEqual(payoutBankShown({ payoutBank: null, payoutRead: "not_read" }), {
      kind: "notRead",
    });
  });

  it("a failed or withheld read never shows a bank or 'none'", () => {
    assert.equal(payoutBankShown({ payoutBank: bank, payoutRead: "failed" }).kind, "failed");
    assert.equal(payoutBankShown({ payoutBank: bank, payoutRead: "withheld" }).kind, "withheld");
  });

  it("an older server without payoutRead shows the bank it sent", () => {
    assert.equal(payoutBankShown({ payoutBank: bank }).kind, "bank");
    assert.equal(payoutBankShown({ payoutBank: null }).kind, "notRead");
    assert.equal(payoutBankShown(undefined).kind, "notRead");
  });

  it("each payout row shows its own currency's bank, or why there is none", () => {
    assert.deepEqual(payoutRowBank({ bank }, "read"), { kind: "bank", ...bank });
    assert.equal(payoutRowBank({ bank: null }, "read").kind, "none");
    assert.equal(payoutRowBank({ bank: null }, "failed").kind, "failed");
    assert.equal(payoutRowBank({ bank: null }, "withheld").kind, "withheld");
    assert.equal(payoutRowBank({}, "not_read").kind, "notRead");
  });
});
