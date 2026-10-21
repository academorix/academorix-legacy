import { expect, test } from "@playwright/test";

import {
  describeMissing,
  isRealName,
  openInvoicesPaidBy,
  registerOpensInWindow,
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
