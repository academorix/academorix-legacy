import { expect, test } from "@playwright/test";

import {
  describeMissing,
  isRealName,
  openInvoicesPaidBy,
  registerOpensInWindow,
  seedAnchor,
} from "./seed-expectations";

/* The setup step's pure helpers (no backend). */
const now = new Date("2026-10-17T10:00:00.000Z");
const at = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();

test("a register opens in the window: 30 minutes before the start, until the end", () => {
  expect(registerOpensInWindow({ startsAt: at(20), endsAt: at(80) }, now, 60)).toBe(true);
  expect(registerOpensInWindow({ startsAt: at(-30), endsAt: at(30) }, now, 60)).toBe(true);
  expect(registerOpensInWindow({ startsAt: at(120), endsAt: at(180) }, now, 60)).toBe(false);
  expect(registerOpensInWindow({ startsAt: at(-90), endsAt: at(-30) }, now, 60)).toBe(false);
});

/*
 * Item 47: the seed makes today's sessions 20 minutes after its step and an hour long; the world is restored hours
 * later (train 12: 76 minutes), so the check is judged from the seed's time, which the sessions themselves give.
 */
test("the seed's today session passes the window at any hour after the seed, until a day has passed", () => {
  const seededAt = new Date("2026-10-17T01:01:00.000Z");
  const session = {
    startsAt: new Date(seededAt.getTime() + 20 * 60_000).toISOString(),
    endsAt: new Date(seededAt.getTime() + 80 * 60_000).toISOString(),
  };
  const sinceSeed = (min: number) => new Date(seededAt.getTime() + min * 60_000);
  // 10 minutes, 76 minutes (train 12), 5 hours and 10 hours after the seed: the same anchor, the same verdict.
  for (const min of [10, 76, 5 * 60, 10 * 60]) {
    const anchor = seedAnchor([session], sinceSeed(min));
    expect(anchor?.toISOString(), `${min} min after the seed`).toBe(seededAt.toISOString());
    expect(registerOpensInWindow(session, anchor!)).toBe(true);
  }
  // The old reading against the wall clock: the session ends 80 minutes after the seed, so a check that runs
  // later than that (the dump is restored after the seed AND the dump step) fails: what item 47 was.
  expect(registerOpensInWindow(session, sinceSeed(79))).toBe(true);
  expect(registerOpensInWindow(session, sinceSeed(85))).toBe(false);
  expect(registerOpensInWindow(session, sinceSeed(10 * 60))).toBe(false);
  // A world restored more than a day after its dump has no today session in range: still a failure.
  expect(seedAnchor([session], sinceSeed(26 * 60))).toBeNull();
});

test("a seed with no today session of its own shape has no anchor", () => {
  const long = {
    startsAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
    endsAt: new Date(now.getTime() + 140 * 60_000).toISOString(), // two hours: not the seed's session
  };
  expect(seedAnchor([long], now)).toBeNull();
  expect(seedAnchor([], now)).toBeNull();
});

test("a real name has a first and a last name and is never the placeholder", () => {
  expect(isRealName("Sara Al Mansoori")).toBe(true);
  expect(isRealName("Guardian")).toBe(false);
  expect(isRealName("Guardian Rahman")).toBe(false);
  expect(isRealName("Nadia")).toBe(false);
  expect(isRealName(null)).toBe(false);
});

test("open invoices count only the caller's, in an open state", () => {
  const inv = (payerUserId: string, status: string) => ({ payerUserId, status });
  expect(
    openInvoicesPaidBy(
      [inv("u1", "issued"), inv("u1", "overdue"), inv("u1", "paid"), inv("u2", "issued")],
      "u1",
    ),
  ).toBe(2);
});

test("the failure names the account and the data", () => {
  const msg = describeMissing([
    { account: "sara", needs: "2 open invoices", found: "1 open invoices" },
  ]);
  expect(msg).toContain("sara@elite.academy: 2 open invoices — found 1 open invoices");
});
