import { expect, test } from "@playwright/test";

import { asRecord } from "../api/support/api-client";
import { API_URL, isLocalApi } from "../api/support/env";
import { list, MOBILE, mobileSignIn, read } from "../mobile-contract/support";

/*
 * Pilot, week 1: a guardian sees the family's invoices and their states. DISPLAY ONLY: every call
 * here is a read (GET /commerce/family/invoices and /:id, the two reads behind the phone app's
 * `/family/payments` and `/invoices/[id]` screens); nothing is paid, no payment is started, and the
 * test never calls a write. The guardian is Sara (the J1 / E1 seed: Adam and Layla, two open
 * invoices she pays). A family is mobile-app only, so this runs at the API like
 * tests/e2e/mobile-contract and needs no browser; the console refuses a guardian.
 *
 * LOCAL ONLY (lead's e2e safety guard): the whole file skips unless the API is on this machine
 * (`isLocalApi`), so it can never run against staging or any deployed host; it only reads, so it
 * sends no email, text or push.
 *
 * FOR THE TESTBED: needs `encore run` seeded (`GET /dev/demo-accounts`), like the mobile-contract
 * project. Project wiring: see the note at the end of this file.
 */

const STATUSES = new Set(["draft", "issued", "partially_paid", "paid", "overdue", "void"]);
const OPEN = new Set(["issued", "partially_paid", "overdue"]);
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

type Money = { amountMinor: number; currency: string };

function money(v: unknown, what: string): Money {
  const m = asRecord(v);
  expect(Number.isInteger(m.amountMinor), `${what}: amountMinor is an integer (minor units)`).toBe(
    true,
  );
  expect(m.currency, `${what}: a currency`).toMatch(/^[A-Z]{3}$/);
  return { amountMinor: m.amountMinor as number, currency: m.currency as string };
}

/** Today in the academy's zone, as YYYY-MM-DD (the seed academy is in Dubai). */
const today = (): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

test.beforeEach(() => {
  test.skip(!isLocalApi, `local services only: ${API_URL} is not a local API`);
});

test.describe("Sara reads her family's invoices", () => {
  test("every invoice shows a state the family screens know, with money in integer minor units", async () => {
    const { client } = await mobileSignIn(MOBILE.sara);
    const invoices = list((await read(client, "GET /commerce/family/invoices")).invoices);
    expect(invoices.length, "seed: Sara has invoices").toBeGreaterThanOrEqual(2);

    for (const invoice of invoices) {
      const label = `invoice ${String(invoice.number ?? invoice.id)}`;
      expect(invoice.id, `${label}: an id`).toEqual(expect.any(String));
      expect(invoice.number, `${label}: a number`).toEqual(expect.any(String));
      expect(
        STATUSES.has(String(invoice.status)),
        `${label}: state ${String(invoice.status)}`,
      ).toBe(true);
      expect(String(invoice.issuedOn), `${label}: issued day`).toMatch(ISO_DAY);
      expect(String(invoice.dueOn), `${label}: due day`).toMatch(ISO_DAY);

      const total = money(invoice.total, `${label} total`);
      const due = money(invoice.amountDue, `${label} amount due`);
      expect(due.currency, `${label}: one currency`).toBe(total.currency);
      expect(due.amountMinor, `${label}: never owes more than the total`).toBeLessThanOrEqual(
        total.amountMinor,
      );
      expect(due.amountMinor, `${label}: never negative`).toBeGreaterThanOrEqual(0);
    }
  });

  test("an open invoice owes something and is unpaid; a paid one owes nothing and has a paid day", async () => {
    const { client } = await mobileSignIn(MOBILE.sara);
    const invoices = list((await read(client, "GET /commerce/family/invoices")).invoices);

    const open = invoices.filter((i) => OPEN.has(String(i.status)));
    expect(open.length, "seed: Sara has two open invoices (J1, E1)").toBeGreaterThanOrEqual(2);
    for (const invoice of open) {
      const label = `invoice ${String(invoice.number)} (${String(invoice.status)})`;
      expect(
        money(invoice.amountDue, label).amountMinor,
        `${label}: owes something`,
      ).toBeGreaterThan(0);
      expect(invoice.paidOn ?? null, `${label}: not settled`).toBeNull();
    }

    for (const invoice of invoices.filter((i) => i.status === "paid")) {
      const label = `invoice ${String(invoice.number)} (paid)`;
      expect(money(invoice.amountDue, label).amountMinor, `${label}: owes nothing`).toBe(0);
      expect(String(invoice.paidOn), `${label}: a paid day`).toMatch(ISO_DAY);
    }
  });

  test("an overdue invoice is past its due day, and one still due is not", async () => {
    const { client } = await mobileSignIn(MOBILE.sara);
    const invoices = list((await read(client, "GET /commerce/family/invoices")).invoices);
    const now = today();
    for (const invoice of invoices) {
      const label = `invoice ${String(invoice.number)} (${String(invoice.status)}, due ${String(invoice.dueOn)})`;
      if (invoice.status === "overdue")
        expect(String(invoice.dueOn) < now, `${label}: overdue means the due day has passed`).toBe(
          true,
        );
      if (invoice.status === "issued")
        expect(String(invoice.dueOn) >= now, `${label}: issued and not overdue`).toBe(true);
    }
  });

  test("an invoice opens: same number, state and amount as in the list, with lines in the same currency", async () => {
    const { client } = await mobileSignIn(MOBILE.sara);
    const invoices = list((await read(client, "GET /commerce/family/invoices")).invoices);
    const sample = [
      ...invoices.filter((i) => OPEN.has(String(i.status))).slice(0, 2),
      ...invoices.filter((i) => i.status === "paid").slice(0, 1),
    ];
    expect(sample.length, "something to open").toBeGreaterThan(0);

    for (const listed of sample) {
      const detail = await read(client, "GET /commerce/family/invoices/:id", {
        id: String(listed.id),
      });
      const invoice = asRecord(detail.invoice ?? detail);
      const label = `invoice ${String(listed.number)}`;
      expect(invoice.id, `${label}: same id`).toBe(listed.id);
      expect(invoice.number, `${label}: same number`).toBe(listed.number);
      expect(invoice.status, `${label}: same state`).toBe(listed.status);
      expect(money(invoice.total, `${label} total`), `${label}: same total`).toEqual(
        money(listed.total, `${label} listed total`),
      );
      expect(money(invoice.amountDue, `${label} due`), `${label}: same amount due`).toEqual(
        money(listed.amountDue, `${label} listed due`),
      );

      const lines = list(invoice.lines);
      expect(lines.length, `${label}: at least one line`).toBeGreaterThan(0);
      const currency = money(invoice.total, label).currency;
      for (const line of lines) {
        expect(line.description, `${label}: a line description`).toEqual(expect.any(String));
        expect(money(line.total, `${label} line`).currency, `${label}: line currency`).toBe(
          currency,
        );
      }
    }
  });

  test("reading is only reading: the same invoice answers the same twice and the list does not change", async () => {
    const { client } = await mobileSignIn(MOBILE.sara);
    const before = list((await read(client, "GET /commerce/family/invoices")).invoices);
    const open = before.find((i) => OPEN.has(String(i.status)));
    expect(open, "seed: an open invoice to read").toBeTruthy();

    const id = String(open?.id);
    const first = await read(client, "GET /commerce/family/invoices/:id", { id });
    const second = await read(client, "GET /commerce/family/invoices/:id", { id });
    expect(second, "the second read answers the same").toEqual(first);

    const after = list((await read(client, "GET /commerce/family/invoices")).invoices);
    expect(
      after.map((i) => [i.id, i.status, asRecord(i.amountDue).amountMinor]),
      "reading started no payment: states and amounts are unchanged",
    ).toEqual(before.map((i) => [i.id, i.status, asRecord(i.amountDue).amountMinor]));
  });
});

/*
 * WIRING FOR THE OWNING LANE (not done here: tests/e2e/pilot is a new folder and
 * playwright.config.ts is outside this lane's file list). Add, beside `mobileContractProjects` and
 * with the same `only` switch, a project that runs these specs without a browser:
 *
 *   { name: "pilot-api", testDir: "./pilot", testMatch: /family-billing-view\.spec\.ts/,
 *     timeout: 120_000, retries: 0, use: { baseURL: API_URL, trace: "off", screenshot: "off" } }
 *
 * and the same E2E_ONLY value as mobile-contract (`E2E_ONLY=mobile-contract`), or a new
 * `E2E_ONLY=pilot` script in tests/e2e/package.json. The import spec needs the console project
 * (see import.spec.ts).
 */
