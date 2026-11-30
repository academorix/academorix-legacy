import { describe, expect, it } from "vitest";

import { requirementRows, type RequirementItemState } from "@academorix/domain";

import {
  computeSteps,
  goLiveBlocker,
  type ReadinessFacts,
} from "../functions/readiness-rules.function";

/** The requirement rows of an academy that takes card payments, with `states` applied (the rest `todo`). */
const rowsWith = (states: RequirementItemState[], foundingOffer = false) =>
  requirementRows("academy", { cardPayments: true, foundingOffer }, states);
const ALL_DONE: RequirementItemState[] = [
  "terms",
  "dpa",
  "privacy_notice",
  "trade_licence",
  "owner_identity",
  "safeguarding_lead",
].map((key) => ({ key, status: "done" }) as RequirementItemState);

const ready: ReadinessFacts = {
  requirements: { rows: rowsWith(ALL_DONE) },
  company: { hasEntity: true, complete: true },
  profile: { logo: true, sports: 1 },
  plan: { status: "active" },
  teams: 1,
  coach: { pending: 0, accepted: 1, staffLogins: 2 },
  athletes: 3,
  families: { pending: 0, accepted: 1 },
  pay: { state: "active", payoutsEnabled: true, dueCount: 0 },
  sampleRecords: 0,
  domainVerified: false,
};
const get = (f: ReadinessFacts, id: string) => computeSteps(f).find((s) => s.id === id)!;

describe("go-live readiness rules", () => {
  it("everything done: Go live is allowed (the optional domain doesn't block)", () => {
    expect(goLiveBlocker(computeSteps(ready))).toBeNull();
  });

  it("online payments off (pilot): the Stripe steps are not required, the rest still are", () => {
    const off: ReadinessFacts = { ...ready, onlinePayments: false, pay: null, teams: 0 };
    expect(get(off, "payments").required).toBe(false);
    expect(get(off, "payouts").required).toBe(false);
    // Only the team step is left; payments / payouts never appear as the blocker.
    expect(goLiveBlocker(computeSteps(off))).toMatch(
      /1 required step left. Start with: Create your first team/,
    );
    expect(goLiveBlocker(computeSteps({ ...off, teams: 1 }))).toBeNull();
  });

  it("online payments on (or unset) keeps the Stripe steps required", () => {
    for (const onlinePayments of [true, undefined]) {
      const f: ReadinessFacts = { ...ready, onlinePayments, pay: null };
      expect(get(f, "payments").required).toBe(true);
      expect(get(f, "payouts").required).toBe(true);
      expect(goLiveBlocker(computeSteps(f))).toMatch(/2 required steps left/);
    }
  });

  it("a coach invite sent is in progress, not done; an accepted one is done (#53)", () => {
    const sent = { ...ready, coach: { pending: 1, accepted: 0, staffLogins: 1 } };
    expect(get(sent, "coach")).toMatchObject({ state: "in_progress", count: 1 });
    expect(get(ready, "coach").state).toBe("done");
    expect(
      get({ ...sent, coach: { pending: 0, accepted: 0, staffLogins: 1 } }, "coach").state,
    ).toBe("not_started");
  });

  it("families need an invite SENT, a record alone doesn't tick", () => {
    expect(get({ ...ready, families: { pending: 0, accepted: 0 } }, "families").state).toBe(
      "not_started",
    );
    expect(get({ ...ready, families: { pending: 2, accepted: 0 } }, "families").state).toBe(
      "in_progress",
    );
  });

  it("payments follow the Stripe account: needs info, then live; payouts wait for it", () => {
    const due = {
      ...ready,
      pay: { state: "restricted" as const, payoutsEnabled: false, dueCount: 3 },
    };
    expect(get(due, "payments")).toMatchObject({ state: "in_progress", count: 3 });
    expect(get(due, "payouts").state).toBe("in_progress");
    const none = {
      ...ready,
      pay: { state: "not_started" as const, payoutsEnabled: false, dueCount: 0 },
    };
    expect(get(none, "payments").state).toBe("not_started");
    expect(get(none, "payouts").state).toBe("blocked");
    expect(get({ ...ready, pay: null }, "payments").state).toBe("blocked");
  });

  it("sample data left blocks Go live and names the way out", () => {
    const steps = computeSteps({ ...ready, sampleRecords: 12 });
    expect(steps.find((s) => s.id === "sampleData")).toMatchObject({
      state: "in_progress",
      count: 12,
    });
    expect(goLiveBlocker(steps)).toMatch(/12 sample records/);
  });

  describe("requirement steps (ACA-2165)", () => {
    const todo = (...except: string[]) =>
      ALL_DONE.filter((s) => !except.includes(s.key)).map((s) => s);

    it("all three are required and done when the gate is open", () => {
      for (const id of ["verification", "agreements", "safeguardingLead"] as const) {
        expect(get(ready, id)).toMatchObject({ state: "done", required: true, reason: null });
      }
    });

    it("a fresh academy: each group open, each linked to its first open item", () => {
      const f: ReadinessFacts = { ...ready, requirements: { rows: rowsWith([]) } };
      expect(get(f, "verification")).toMatchObject({
        state: "not_started",
        required: true,
        link: "/settings/requirements#trade_licence",
        count: 2,
      });
      expect(get(f, "agreements")).toMatchObject({
        state: "not_started",
        link: "/settings/requirements#terms",
        count: 3,
      });
      expect(get(f, "safeguardingLead")).toMatchObject({
        state: "not_started",
        link: "/settings/requirements#safeguarding_lead",
        count: 1,
      });
      expect(goLiveBlocker(computeSteps(f))).toMatch(/3 required steps left/);
    });

    it("Go live is blocked by each group alone, and names that group first", () => {
      for (const [except, group] of [
        ["trade_licence", "verification"],
        ["owner_identity", "verification"],
        ["dpa", "agreements"],
        ["safeguarding_lead", "safeguardingLead"],
      ] as const) {
        const f: ReadinessFacts = {
          ...ready,
          requirements: { rows: rowsWith(todo(except)) },
        };
        expect(get(f, group).state).not.toBe("done");
        expect(goLiveBlocker(computeSteps(f))).toMatch(/1 required step left/);
        expect(goLiveBlocker(computeSteps(f))).toContain(get(f, group).reason!);
      }
    });

    it("items waiting for review read as in progress, with a waiting reason", () => {
      const f: ReadinessFacts = {
        ...ready,
        requirements: {
          rows: rowsWith([
            ...todo("trade_licence", "owner_identity"),
            { key: "trade_licence", status: "in_review" },
            { key: "owner_identity", status: "in_review" },
          ]),
        },
      };
      expect(get(f, "verification")).toMatchObject({
        state: "in_progress",
        reason: "Waiting for Academorix to review what you sent.",
      });
    });

    it("the founding agreement joins the agreements group only with an offer", () => {
      const withOffer: ReadinessFacts = {
        ...ready,
        requirements: { rows: rowsWith(ALL_DONE, true) },
      };
      expect(get(withOffer, "agreements")).toMatchObject({
        state: "in_progress",
        link: "/settings/requirements#founding_agreement",
        count: 1,
      });
    });

    it("payout details, the sender name and background checks never block", () => {
      const f: ReadinessFacts = { ...ready, requirements: { rows: rowsWith(ALL_DONE) } };
      expect(goLiveBlocker(computeSteps(f))).toBeNull();
    });

    it("requirements that could not be read block, never pass", () => {
      const f: ReadinessFacts = { ...ready, requirements: null };
      for (const id of ["verification", "agreements", "safeguardingLead"] as const)
        expect(get(f, id)).toMatchObject({ state: "blocked", required: true });
      expect(goLiveBlocker(computeSteps(f))).toMatch(/3 required steps left/);
    });
  });

  it("an academy provisioned by us (no plan record) has nothing to choose", () => {
    expect(get({ ...ready, plan: { status: null } }, "plan").state).toBe("done");
    expect(get({ ...ready, plan: { status: "read_only" } }, "plan").state).toBe("blocked");
  });
});
