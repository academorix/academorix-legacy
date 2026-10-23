import { describe, expect, it } from "vitest";

import { computeSteps, goLiveBlocker, type ReadinessFacts } from "./readiness-rules";

const ready: ReadinessFacts = {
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

  it("an academy provisioned by us (no plan record) has nothing to choose", () => {
    expect(get({ ...ready, plan: { status: null } }, "plan").state).toBe("done");
    expect(get({ ...ready, plan: { status: "read_only" } }, "plan").state).toBe("blocked");
  });
});
