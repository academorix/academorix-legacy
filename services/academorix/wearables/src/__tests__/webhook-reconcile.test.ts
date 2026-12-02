import { describe, expect, it } from "vitest";

import {
  detailAllowance,
  mayPoll,
  planMissing,
  reconcileLink,
  runReconcile,
  RECONCILE_BUDGET_RESERVE,
  RECONCILE_LOOKBACK_DAYS,
  RECONCILE_MAX_DETAILS,
  RECONCILE_MAX_LINKS,
  type ListedSession,
  type ReconcileDeps,
  type ReconcileLink,
} from "../modules/wearables/functions/webhook-reconcile.function";

/*
 * The daily Footbar reconcile (ACA-2983): which sessions are missing, what the weekly request
 * budget allows, and the run over injected ports. Pure: no Encore, no network, no Footbar.
 */

const NOW = Date.parse("2026-12-01T10:00:00Z");
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();
const listed = (...pairs: [number, number][]): ListedSession[] =>
  pairs.map(([id, daysAgo]) => ({ id, startDate: at(daysAgo) }));

const link = (over: Partial<ReconcileLink> = {}): ReconcileLink => ({
  externalUserId: "4242",
  connectionId: "connection_a",
  tenantId: "tenant_a",
  staleEvents: 2,
  ...over,
});

describe("planMissing", () => {
  it("returns the sessions the link does not hold, oldest first", () => {
    const plan = planMissing(listed([3, 1], [2, 2], [1, 3]), new Set(["2"]), NOW, 5);
    expect(plan).toEqual({ fetch: [1, 3], later: [] });
  });

  it("ignores sessions older than the look-back and unreadable dates", () => {
    const items: ListedSession[] = [
      ...listed([1, RECONCILE_LOOKBACK_DAYS + 1], [2, RECONCILE_LOOKBACK_DAYS - 1]),
      { id: 3, startDate: "not a date" },
    ];
    expect(planMissing(items, new Set(), NOW, 5).fetch).toEqual([2]);
  });

  it("fetches no more than the allowance and the per-link cap, and leaves the rest for later", () => {
    const items = listed(...[1, 2, 3, 4, 5, 6, 7].map((id): [number, number] => [id, id]));
    const plan = planMissing(items, new Set(), NOW, 100);
    expect(plan.fetch).toHaveLength(RECONCILE_MAX_DETAILS);
    expect(plan.later).toHaveLength(2);
    expect(planMissing(items, new Set(), NOW, 2)).toMatchObject({ fetch: [7, 6] });
    expect(planMissing(items, new Set(), NOW, 0).fetch).toEqual([]);
  });
});

describe("the weekly request budget", () => {
  it("polls an uncapped tier freely", () => {
    expect(mayPoll(null)).toBe(true);
    expect(detailAllowance(null)).toBe(RECONCILE_MAX_DETAILS);
  });

  it("keeps the reserve free for webhook re-fetches", () => {
    expect(mayPoll(RECONCILE_BUDGET_RESERVE + 1)).toBe(false);
    expect(mayPoll(RECONCILE_BUDGET_RESERVE + 2)).toBe(true);
    expect(detailAllowance(RECONCILE_BUDGET_RESERVE)).toBe(0);
    expect(detailAllowance(RECONCILE_BUDGET_RESERVE + 3)).toBe(3);
    expect(detailAllowance(0)).toBe(0);
  });
});

/** Ports over an in-memory world; every Footbar call is counted against `left`. */
function world(opts: {
  links?: ReconcileLink[];
  held?: string[];
  listing?: ListedSession[];
  left?: number | null;
  athlete?: string | null;
  consent?: boolean;
  failOn?: number;
}) {
  const calls = {
    list: 0,
    imported: [] as number[],
    settled: [] as string[],
    failed: [] as string[],
  };
  let left = opts.left === undefined ? 100 : opts.left;
  const spend = () => {
    if (left !== null) left -= 1;
  };
  const deps: ReconcileDeps = {
    now: () => NOW,
    links: async () => opts.links ?? [link()],
    remainingBudget: async () => left,
    connectedAthlete: async () => (opts.athlete === undefined ? "athlete_a" : opts.athlete),
    consented: async () => opts.consent ?? true,
    listSessions: async () => {
      calls.list += 1;
      spend();
      return opts.listing ?? [];
    },
    heldIds: async () => new Set(opts.held ?? []),
    importOne: async (_l, _a, id) => {
      spend();
      if (id === opts.failOn) throw new Error("footbar down");
      calls.imported.push(id);
    },
    settle: async (l) => {
      calls.settled.push(l.connectionId);
    },
    onFailure: (l) => calls.failed.push(l.connectionId),
  };
  return { deps, calls };
}

describe("reconcileLink", () => {
  it("imports the missing sessions and settles the link", async () => {
    const w = world({ listing: listed([10, 2], [11, 1]), held: ["11"] });
    expect(await reconcileLink(link(), w.deps)).toEqual({ outcome: "reconciled", imported: 1 });
    expect(w.calls.imported).toEqual([10]);
    expect(w.calls.settled).toEqual(["connection_a"]);
  });

  it("is idempotent: a second run finds everything held, imports nothing, settles", async () => {
    const w = world({ listing: listed([10, 2], [11, 1]), held: ["10", "11"] });
    expect(await reconcileLink(link(), w.deps)).toEqual({
      outcome: "nothing_missing",
      imported: 0,
    });
    expect(w.calls.imported).toEqual([]);
    expect(w.calls.settled).toHaveLength(1);
  });

  it("never reads Footbar for a child without the family's consent, and drops the marker", async () => {
    const w = world({ consent: false, listing: listed([10, 2]) });
    expect(await reconcileLink(link(), w.deps)).toMatchObject({
      outcome: "skipped_family_consent",
    });
    expect(w.calls.list).toBe(0);
    expect(w.calls.settled).toHaveLength(1);
  });

  it("drops the marker of a link that is no longer connected, without a Footbar call", async () => {
    const w = world({ athlete: null });
    expect(await reconcileLink(link(), w.deps)).toMatchObject({
      outcome: "skipped_not_connected",
    });
    expect(w.calls.list).toBe(0);
    expect(w.calls.settled).toHaveLength(1);
  });

  it("spends nothing, and keeps the marker, when the budget is at the reserve", async () => {
    const w = world({ left: RECONCILE_BUDGET_RESERVE + 1, listing: listed([10, 2]) });
    expect(await reconcileLink(link(), w.deps)).toMatchObject({ outcome: "skipped_budget" });
    expect(w.calls.list).toBe(0);
    expect(w.calls.settled).toEqual([]);
  });

  it("imports what the budget allows and keeps the marker for the rest", async () => {
    // 28 left: the list call leaves 27, so 2 fetches fit past the reserve of 25.
    const w = world({
      left: RECONCILE_BUDGET_RESERVE + 3,
      listing: listed([1, 4], [2, 3], [3, 2], [4, 1]),
    });
    expect(await reconcileLink(link(), w.deps)).toEqual({ outcome: "partial", imported: 2 });
    expect(w.calls.imported).toEqual([1, 2]);
    expect(w.calls.settled).toEqual([]);
  });

  it("ignores a session outside the look-back", async () => {
    const w = world({ listing: listed([1, RECONCILE_LOOKBACK_DAYS + 2]) });
    expect(await reconcileLink(link(), w.deps)).toEqual({
      outcome: "nothing_missing",
      imported: 0,
    });
  });
});

describe("runReconcile", () => {
  it("totals the outcomes and gives every link its own try", async () => {
    const w = world({
      links: [
        link({ connectionId: "c1" }),
        link({ connectionId: "c2" }),
        link({ connectionId: "c3" }),
      ],
      listing: listed([10, 2]),
      failOn: 10,
    });
    const summary = await runReconcile(w.deps);
    expect(summary).toEqual({
      checked: 3,
      imported: 0,
      reconciled: 0,
      partial: 0,
      skipped: 0,
      failed: 3,
    });
    expect(w.calls.failed).toEqual(["c1", "c2", "c3"]);
    expect(w.calls.settled).toEqual([]);
  });

  it("counts imports and skips", async () => {
    const w = world({
      links: [link(), link({ connectionId: "c2" })],
      listing: listed([10, 2]),
    });
    const consents = [true, false];
    const deps: ReconcileDeps = { ...w.deps, consented: async () => consents.shift() ?? false };
    expect(await runReconcile(deps)).toEqual({
      checked: 2,
      imported: 1,
      reconciled: 1,
      partial: 0,
      skipped: 1,
      failed: 0,
    });
  });

  it("asks for at most RECONCILE_MAX_LINKS links", async () => {
    let asked = 0;
    const w = world({ links: [] });
    await runReconcile({
      ...w.deps,
      links: async (limit) => {
        asked = limit;
        return [];
      },
    });
    expect(asked).toBe(RECONCILE_MAX_LINKS);
  });
});
