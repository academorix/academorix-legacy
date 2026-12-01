import { OPS_PROPOSAL_MOVES } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  checkMove,
  checkProposal,
  cleanAddOns,
  cleanCharges,
  cleanNote,
  proposalState,
  trailAction,
  utcDay,
} from "../modules/support/actions/proposal-rule";

/* Ops proposals (R1-32c, ACA-1015), the pure rules. */

const NOW = Date.parse("2026-11-28T10:00:00Z");

const draft = {
  plan: "pro",
  billedPlan: "pro",
  period: "month",
  currency: "AED",
  athletes: 120,
  academies: 1,
  branches: 2,
  staffLogins: 6,
  addOns: [{ id: "branded_app", units: 0 }],
  priceBookVersion: "2026.11",
  charges: [
    { key: "plan", cadence: "period", amountMinor: 49_900 },
    { key: "athletes", cadence: "monthly", amountMinor: 2_000 },
    { key: "add_on:branded_app", cadence: "yearly", amountMinor: 120_000 },
    { key: "setup:branded_app", cadence: "once", amountMinor: 50_000 },
  ],
  validUntil: "2026-12-28",
  note: "  Founding academy in Dubai Marina.  ",
};

describe("checkProposal", () => {
  it("keeps the terms, trims the note and works out the totals from the charges", () => {
    const r = checkProposal(draft, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      plan: "pro",
      billedPlan: "pro",
      period: "month",
      currency: "AED",
      athletes: 120,
      note: "Founding academy in Dubai Marina.",
      periodMinor: 49_900,
      monthlyMinor: 2_000,
      yearlyMinor: 120_000,
      onceMinor: 50_000,
      perYearMinor: 49_900 * 12 + 2_000 * 12 + 120_000,
    });
  });

  it("a yearly quote counts its period charge once a year", () => {
    const r = checkProposal(
      {
        ...draft,
        period: "year",
        charges: [{ key: "plan", cadence: "period", amountMinor: 499_000 }],
      },
      NOW,
    );
    expect(r.ok && r.value.perYearMinor).toBe(499_000);
  });

  it("the billed plan is the plan or the next one up, never another", () => {
    expect(checkProposal({ ...draft, billedPlan: "business" }, NOW).ok).toBe(true);
    expect(checkProposal({ ...draft, billedPlan: "starter" }, NOW)).toMatchObject({
      ok: false,
      code: "support_proposal_invalid",
    });
    expect(checkProposal({ ...draft, billedPlan: "enterprise" }, NOW).ok).toBe(false);
  });

  it("refuses ids that are not the catalogue's", () => {
    for (const over of [
      { plan: "platinum" },
      { currency: "EUR" },
      { period: "week" },
      { addOns: [{ id: "free_money", units: 0 }] },
    ])
      expect(checkProposal({ ...draft, ...over }, NOW)).toMatchObject({
        ok: false,
        code: "support_proposal_invalid",
      });
  });

  it("refuses counts that are not whole or below their floor", () => {
    for (const over of [
      { athletes: -1 },
      { academies: 0 },
      { branches: 1.5 },
      { staffLogins: "3" },
    ])
      expect(checkProposal({ ...draft, ...over }, NOW).ok).toBe(false);
  });

  it("the offer stands from today to 180 days on", () => {
    expect(checkProposal({ ...draft, validUntil: "2026-11-28" }, NOW).ok).toBe(true);
    expect(checkProposal({ ...draft, validUntil: "2026-11-27" }, NOW).ok).toBe(false);
    expect(checkProposal({ ...draft, validUntil: "2027-05-27" }, NOW).ok).toBe(true);
    expect(checkProposal({ ...draft, validUntil: "2027-05-28" }, NOW).ok).toBe(false);
    expect(checkProposal({ ...draft, validUntil: "2026-02-30" }, NOW).ok).toBe(false);
    expect(checkProposal({ ...draft, validUntil: "28/12/2026" }, NOW).ok).toBe(false);
  });

  it("refuses a missing price book version", () => {
    expect(checkProposal({ ...draft, priceBookVersion: "" }, NOW).ok).toBe(false);
  });

  it("refuses personal data in the note", () => {
    for (const note of ["Call reem@example.com", "Ring +971 50 123 4567", "Ask usr_0123abc"])
      expect(checkProposal({ ...draft, note }, NOW)).toMatchObject({
        ok: false,
        code: "support_proposal_personal_data",
      });
  });
});

describe("cleanCharges", () => {
  it("needs 1 to 60 charges, each key once, with a whole positive amount", () => {
    expect(cleanCharges(draft.charges)).toHaveLength(4);
    expect(cleanCharges([])).toBeNull();
    expect(cleanCharges([draft.charges[0], draft.charges[0]])).toBeNull();
    expect(cleanCharges([{ key: "plan", cadence: "period", amountMinor: 0 }])).toBeNull();
    expect(cleanCharges([{ key: "plan", cadence: "period", amountMinor: 10.5 }])).toBeNull();
    expect(cleanCharges([{ key: "plan", cadence: "weekly", amountMinor: 100 }])).toBeNull();
    expect(cleanCharges([{ key: "Plan <b>", cadence: "period", amountMinor: 100 }])).toBeNull();
    expect(
      cleanCharges(
        Array.from({ length: 61 }, (_, i) => ({
          key: `meter:m${i}`,
          cadence: "monthly",
          amountMinor: 1,
        })),
      ),
    ).toBeNull();
  });
});

describe("cleanAddOns", () => {
  it("each catalogue add-on once with whole units; none is fine", () => {
    expect(cleanAddOns(undefined)).toEqual([]);
    expect(cleanAddOns([{ id: "branded_app" }])).toEqual([{ id: "branded_app", units: 0 }]);
    expect(cleanAddOns([{ id: "branded_app" }, { id: "branded_app" }])).toBeNull();
    expect(cleanAddOns([{ id: "branded_app", units: -2 }])).toBeNull();
  });
});

describe("cleanNote", () => {
  it("empty is no note; too long is refused", () => {
    expect(cleanNote("   ")).toEqual({ ok: true, value: null });
    expect(cleanNote(undefined)).toEqual({ ok: true, value: null });
    expect(cleanNote("x".repeat(1001)).ok).toBe(false);
  });
});

describe("checkMove", () => {
  const sent = { status: "sent" as const, validUntil: "2026-12-28" };

  it("follows the moves list", () => {
    expect(
      checkMove({ status: "draft", validUntil: "2026-12-28" }, { status: "sent" }, NOW),
    ).toEqual({
      ok: true,
      value: { status: "sent", note: null },
    });
    expect(checkMove(sent, { status: "declined", note: "Chose to wait a season" }, NOW)).toEqual({
      ok: true,
      value: { status: "declined", note: "Chose to wait a season" },
    });
    expect(
      checkMove({ status: "draft", validUntil: "2026-12-28" }, { status: "accepted" }, NOW),
    ).toMatchObject({
      ok: false,
      code: "support_proposal_move_not_allowed",
    });
    for (const done of ["accepted", "declined", "withdrawn"] as const) {
      expect(OPS_PROPOSAL_MOVES[done]).toEqual([]);
      expect(
        checkMove({ status: done, validUntil: "2026-12-28" }, { status: "sent" }, NOW),
      ).toMatchObject({
        ok: false,
        code: "support_proposal_move_not_allowed",
      });
    }
  });

  it("a sent proposal past its last day cannot be accepted, but can be declined or withdrawn", () => {
    const old = { status: "sent" as const, validUntil: "2026-11-27" };
    expect(checkMove(old, { status: "accepted" }, NOW)).toMatchObject({
      ok: false,
      code: "support_proposal_expired",
    });
    expect(checkMove(old, { status: "withdrawn" }, NOW).ok).toBe(true);
    // The last day itself still counts.
    expect(checkMove({ ...old, validUntil: "2026-11-28" }, { status: "accepted" }, NOW).ok).toBe(
      true,
    );
  });

  it("refuses an unknown status and personal data in the note", () => {
    expect(checkMove(sent, { status: "lost" }, NOW)).toMatchObject({
      code: "support_proposal_invalid",
    });
    expect(checkMove(sent, { status: "declined", note: "per_abc123 said no" }, NOW)).toMatchObject({
      code: "support_proposal_personal_data",
    });
  });
});

describe("small helpers", () => {
  it("the list filter falls back to all; the trail names the status; the day is UTC", () => {
    expect(proposalState("open")).toBe("open");
    expect(proposalState("nope")).toBe("all");
    expect(trailAction("sent")).toBe("proposal.sent");
    expect(utcDay(Date.parse("2026-11-28T23:30:00-02:00"))).toBe("2026-11-29");
  });
});
