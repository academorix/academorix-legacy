/*
 * The FinanceOverview and FinanceInvoices boards' money figures (ACA-2646): billed and collected for
 * a period, what is owed now, overdue by age, billed against collected per month, revenue by
 * programme, the money brief's sentences, and where the overview draws each part.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  billedByMonth,
  isOpenNotDue,
  isOverdue,
  moneyBriefLines,
  overdueByAge,
  owedNow,
  periodBilling,
  revenueByProgramme,
  shares,
  sportByTeamName,
  type BilledInvoice,
} from "../overview-model.ts";

const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });
const inv = (
  status: string,
  issuedOn: string,
  dueOn: string,
  total: number,
  due: number,
  tax = 0,
  team: string | null = null,
): BilledInvoice & { teamName: string | null } => ({
  status,
  issuedOn,
  dueOn,
  total: aed(total),
  amountDue: aed(due),
  tax: aed(tax),
  teamName: team,
});
const today = "2026-11-14";
const rows = [
  inv("paid", "2026-11-01", "2026-11-08", 40000, 0, 1905, "U12 Girls"),
  inv("partially_paid", "2026-11-03", "2026-11-20", 45000, 22500, 2143, "U10 Boys"),
  inv("overdue", "2026-10-20", "2026-11-05", 45000, 45000, 0, "Swim A"),
  inv("issued", "2026-11-10", "2026-11-12", 30000, 30000),
  inv("issued", "2026-08-01", "2026-09-01", 10000, 10000),
  inv("draft", "2026-11-11", "2026-11-25", 38000, 38000),
  inv("void", "2026-11-10", "2026-11-25", 45000, 0),
  {
    ...inv("issued", "2026-11-04", "2026-11-30", 99900, 99900),
    total: { amountMinor: 99900, currency: "USD" },
    amountDue: { amountMinor: 99900, currency: "USD" },
  },
];
const at = (i: number) => {
  const r = rows[i];
  assert.ok(r);
  return r;
};

describe("billed, collected and owed", () => {
  it("adds up the invoices issued in the period, never drafts, voids or another currency", () => {
    assert.deepEqual(
      periodBilling(rows, { from: "2026-11-01", to: "2026-11-30", currency: "AED" }),
      {
        count: 3,
        billedMinor: 115000,
        collectedMinor: 62500,
        share: 62500 / 115000,
      },
    );
    assert.equal(
      periodBilling(rows, { from: "2026-12-01", to: "2026-12-31", currency: "AED" }).share,
      null,
    );
  });
  it("splits what is owed today into not yet due and overdue, with the oldest's age", () => {
    assert.deepEqual(owedNow(rows, today, "AED"), {
      notDueCount: 1,
      notDueMinor: 22500,
      overdueCount: 3,
      overdueMinor: 85000,
      oldestDays: 74,
    });
    assert.equal(isOverdue(at(3), today), true);
    assert.equal(isOpenNotDue(at(1), today), true);
    assert.equal(isOverdue(at(0), today), false);
  });
  it("puts overdue money in the board's four ages", () => {
    const age = overdueByAge(rows, today, "AED");
    assert.deepEqual(
      age.buckets.map((b) => [b.id, b.count, b.minor]),
      [
        ["week", 1, 30000],
        ["month", 1, 45000],
        ["twoMonths", 0, 0],
        ["older", 1, 10000],
      ],
    );
    assert.equal(age.count, 3);
    assert.equal(age.minor, 85000);
  });
  it("pairs billed with collected per issue month, in the order asked", () => {
    assert.deepEqual(billedByMonth(rows, ["2026-10", "2026-11"], "AED"), [
      { month: "2026-10", billedMinor: 45000, collectedMinor: 0 },
      { month: "2026-11", billedMinor: 115000, collectedMinor: 62500 },
    ]);
  });
});

describe("revenue by programme and bar shares", () => {
  const teams = [
    { name: "U12 Girls", sportKey: "football" },
    { name: "U10 Boys", sportKey: "football" },
    { name: "Swim A", sportKey: "swimming" },
    { name: "Mixed", sportKey: "football" },
    { name: "Mixed", sportKey: "tennis" },
  ];
  const sportOf = sportByTeamName(teams);
  it("names a team's sport, and none for a name two sports share", () => {
    assert.equal(sportOf("Swim A"), "swimming");
    assert.equal(sportOf("Mixed"), null);
    assert.equal(sportOf(null), null);
  });
  it("sums revenue net of VAT per programme, unattributed last", () => {
    const lines = revenueByProgramme(
      rows,
      { from: "2026-10-01", to: "2026-11-30", currency: "AED" },
      (r) => sportOf(r.teamName),
    );
    assert.deepEqual(
      lines.map((l) => [l.key, l.minor]),
      [
        ["football", 40000 - 1905 + 45000 - 2143],
        ["swimming", 45000],
        [null, 30000],
      ],
    );
    assert.equal(Math.round(lines.reduce((s, l) => s + l.share, 0) * 1000), 1000);
  });
  it("gives shares of nothing as nothing", () => {
    assert.deepEqual(shares([{ key: "a", minor: 0 }]), [{ key: "a", minor: 0, share: 0 }]);
  });
});

describe("the money brief", () => {
  const input = {
    collectedShare: "78%",
    notDue: "AED 17,340.00",
    overdue: { count: 11, amount: "AED 3,375.00" },
    profit: { negative: false, amount: "AED 4,088.57" },
  };
  it("says what is in, what is overdue and the profit, figures only", () => {
    assert.deepEqual(
      moneyBriefLines(input).map((l) => l.key),
      [
        "console.finance.overview.brief.collected",
        "console.finance.overview.brief.overdue",
        "console.finance.overview.brief.profit",
      ],
    );
    assert.deepEqual(moneyBriefLines(input)[1]?.values, { amount: "AED 3,375.00", count: 11 });
  });
  it("says nothing billed, nothing overdue and a loss in words of their own", () => {
    const keys = moneyBriefLines({
      ...input,
      collectedShare: null,
      overdue: { count: 0, amount: "AED 0.00" },
      profit: { negative: true, amount: "AED 500.00" },
    }).map((l) => l.key);
    assert.deepEqual(keys, [
      "console.finance.overview.brief.nothingBilled",
      "console.finance.overview.brief.overdueNone",
      "console.finance.overview.brief.loss",
    ]);
    assert.deepEqual(
      moneyBriefLines({ collectedShare: null, notDue: "", overdue: null, profit: null }).map(
        (l) => l.key,
      ),
      ["console.finance.overview.brief.nothingYet"],
    );
  });
});

describe("where the overview draws the board's parts", () => {
  const view = readFileSync(new URL("../overview-view.tsx", import.meta.url), "utf8");
  const order = (a: string, b: string) =>
    assert.ok(view.indexOf(a) < view.indexOf(b), `${a} before ${b}`);
  it("puts the brief first, then the KPI row, then the widgets in the board's order", () => {
    order("<MoneyBrief", "<KpiStrip");
    order("<KpiStrip", "<CollectedPanel");
    order("<CollectedPanel", "<OverduePanel");
    order("<OverduePanel", "<ProgrammePanel");
    order("<ProgrammePanel", "<BranchPanel");
    order("<BranchPanel", "<ProfitStrip");
  });
  it("keeps the ledger chip beside the title and the period, branch and export in the head", () => {
    assert.match(view, /titleMeta=\{/);
    assert.match(view, /actions=\{\s*<div[^>]*>\s*<ViewSegment/);
    assert.match(view, /<SelectField/);
    assert.doesNotMatch(view, /filters=\{/);
  });
  it("sets a budget in a route drawer (ui.md 5f), never in a form on the page", () => {
    const router = readFileSync(new URL("../../../../app/router.tsx", import.meta.url), "utf8");
    assert.match(view, /export const BUDGET_ROUTE = "\/finance\/overview\/budgets\/new";/);
    assert.match(view, /navigate\(\{\s*pathname: BUDGET_ROUTE/);
    assert.match(view, /<RouteDrawer[\s\S]*<BudgetDrawer/);
    assert.match(view, /<ResourceDrawer[\s\S]*id=\{BUDGET_FORM\}/);
    assert.match(view, /overlay\.handleSuccess\(\);/);
    assert.doesNotMatch(view, /<OverlaySheet|useState\(false\)/);
    assert.match(
      router,
      /path: "finance\/overview",[\s\S]{0,160}children: \[\{ path: "budgets\/new", element: <FinanceBudget \/> \}\]/,
    );
  });
  it("opens the Assistant only with the person's press, and names no one", () => {
    assert.match(
      view,
      /assistant\?\.open\(\{ prompt: t\("console\.finance\.overview\.brief\.prompt"\)/,
    );
    assert.match(view, /console\.finance\.overview\.brief\.privacy/);
  });
});
