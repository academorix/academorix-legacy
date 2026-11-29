import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  athleteHref,
  groupCatalogue,
  hasOpenEntry,
  type CatalogueInput,
  type DefinitionLike,
} from "../reports-catalogue-model";

const def = (key: string, over: Partial<DefinitionLike> = {}): DefinitionLike => ({
  key,
  title: key,
  description: `${key} words`,
  financeSensitive: false,
  available: true,
  reason: null,
  ...over,
});

const input = (over: Partial<CatalogueInput> = {}): CatalogueInput => ({
  reports: [
    def("attendance"),
    def("revenue", { financeSensitive: true }),
    def("arrears", { financeSensitive: true }),
    def("retention"),
  ],
  athleteReports: [{ key: "term_review", title: "Term review", description: "d" }],
  can: { finance: true },
  onboarding: true,
  ...over,
});

const ids = (sections: ReturnType<typeof groupCatalogue>, group: string) =>
  sections.find((s) => s.group === group)?.entries.map((e) => e.id);

describe("groupCatalogue", () => {
  it("sorts the cards into academy, finance and per-athlete sections in that order", () => {
    const sections = groupCatalogue(input());
    assert.deepEqual(
      sections.map((s) => s.group),
      ["academy", "finance", "athlete"],
    );
    assert.deepEqual(ids(sections, "academy"), [
      "attendance",
      "retention",
      "onboarding",
      "eventMaps",
    ]);
    assert.deepEqual(ids(sections, "finance"), [
      "revenue",
      "arrears",
      "pnl",
      "sessionFunding",
      "budgets",
      "ledgerExport",
      "currencies",
    ]);
    assert.deepEqual(ids(sections, "athlete"), ["term_review"]);
  });

  it("links each card to where it opens", () => {
    const all = groupCatalogue(input()).flatMap((s) => s.entries);
    const href = (id: string) => all.find((e) => e.id === id)?.href;
    assert.equal(href("attendance"), "/attendance/analytics");
    assert.equal(href("revenue"), "/reports/revenue");
    assert.equal(href("pnl"), "/finance/overview");
    assert.equal(href("sessionFunding"), "/reports/finance?tab=sessions");
    assert.equal(href("budgets"), "/reports/finance?tab=budgets");
    assert.equal(href("ledgerExport"), "/reports/finance?tab=ledger");
    assert.equal(href("currencies"), "/reports/finance?tab=currencies");
    assert.equal(href("term_review"), "/reports/term-review");
    assert.equal(href("eventMaps"), "/studio/event-map");
  });

  it("locks a finance report with the finance words when the server says no finance", () => {
    const sections = groupCatalogue(
      input({
        can: { finance: false },
        reports: [
          def("revenue", { financeSensitive: true, available: false, reason: "English reason" }),
        ],
      }),
    );
    const revenue = sections.flatMap((s) => s.entries).find((e) => e.id === "revenue");
    assert.deepEqual(revenue?.lock, { kind: "finance" });
    assert.equal(revenue?.href, null);
    const pnl = sections.flatMap((s) => s.entries).find((e) => e.id === "pnl");
    assert.deepEqual(pnl?.lock, { kind: "finance" });
    assert.equal(pnl?.href, null);
    const budgets = sections.flatMap((s) => s.entries).find((e) => e.id === "budgets");
    assert.deepEqual(budgets?.lock, { kind: "finance" });
    assert.equal(budgets?.href, null);
  });

  it("keeps the server's reason for any other closed report", () => {
    const sections = groupCatalogue(
      input({ reports: [def("retention", { available: false, reason: "Needs the CRM" })] }),
    );
    const retention = sections.flatMap((s) => s.entries).find((e) => e.id === "retention");
    assert.deepEqual(retention?.lock, { kind: "server", reason: "Needs the CRM" });
    assert.equal(retention?.href, null);
  });

  it("leaves out the onboarding card and an empty section", () => {
    const sections = groupCatalogue(input({ onboarding: false, athleteReports: [] }));
    assert.equal(ids(sections, "academy")?.includes("onboarding"), false);
    assert.equal(
      sections.some((s) => s.group === "athlete"),
      false,
    );
  });
});

describe("athleteHref", () => {
  it("swaps underscores for hyphens", () => {
    assert.equal(athleteHref("term_review"), "/reports/term-review");
  });
});

describe("hasOpenEntry", () => {
  it("is true while any card opens", () => {
    assert.equal(hasOpenEntry(groupCatalogue(input())), true);
  });
  it("is false when every card is closed", () => {
    const sections = groupCatalogue({
      reports: [def("retention", { available: false })],
      athleteReports: [],
      can: { finance: false },
      onboarding: false,
    }).map((s) => ({
      ...s,
      entries: s.entries.filter((e) => e.lock !== null),
    }));
    assert.equal(hasOpenEntry(sections), false);
  });
});
