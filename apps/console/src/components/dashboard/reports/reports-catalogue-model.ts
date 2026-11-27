/*
 * Pure helpers of the report catalogue (R1-76): the cards, grouped. The server's catalogue lists
 * the report definitions with whether each is open to the caller, the per-athlete reports and
 * what the caller may do (`can`); the console adds the cards that live in other places (the
 * attendance analytics page, event maps, the onboarding funnel, the profit and loss). Structural
 * types, no imports, so a node:test file can run it directly. Who may open what is the server's
 * answer: this only groups it and says why a card is closed.
 */

export type CatalogueGroup = "academy" | "finance" | "athlete";

/** Why a card is closed: the finance words, or a closed card the server gave a reason for (the screen words it itself). */
export type CatalogueLock = null | { kind: "finance" } | { kind: "server"; reason: string | null };

export interface DefinitionLike {
  key: string;
  title: string;
  description: string;
  financeSensitive: boolean;
  available: boolean;
  reason: string | null;
}

export interface AthleteReportLike {
  key: string;
  title: string;
  description: string;
}

export interface CatalogueInput {
  reports: readonly DefinitionLike[];
  athleteReports: readonly AthleteReportLike[];
  can: { finance: boolean };
  /** The onboarding funnel is the owner's and admin's (no server flag for it yet). */
  onboarding: boolean;
}

/** A card whose words come from the report's own definition, or from a key the screen owns. */
export type CatalogueEntry =
  | {
      id: string;
      group: CatalogueGroup;
      source: "definition" | "athlete";
      key: string;
      title: string;
      description: string;
      href: string | null;
      lock: CatalogueLock;
    }
  | {
      id: string;
      group: CatalogueGroup;
      source: "attendance" | "eventMaps" | "onboarding" | "pnl";
      href: string | null;
      lock: CatalogueLock;
    }
  | {
      id: string;
      group: CatalogueGroup;
      source: "financeTab";
      /** The tab of /reports/finance this card opens (R1-77). */
      tab: FinanceReportTab;
      href: string | null;
      lock: CatalogueLock;
    };

/** The finance reports gathered on /reports/finance (R1-77, ACA-848), one tab each. */
export type FinanceReportTab = "sessions" | "budgets" | "ledger" | "currencies";

/** The /reports/finance tabs as catalogue cards: card id and tab, in the order they show. */
export const FINANCE_REPORT_TABS: readonly { id: string; tab: FinanceReportTab }[] = [
  { id: "sessionFunding", tab: "sessions" },
  { id: "budgets", tab: "budgets" },
  { id: "ledgerExport", tab: "ledger" },
  { id: "currencies", tab: "currencies" },
];

export interface CatalogueSection {
  group: CatalogueGroup;
  entries: CatalogueEntry[];
}

export const CATALOGUE_GROUPS: readonly CatalogueGroup[] = ["academy", "finance", "athlete"];

/** The address of a per-athlete report: its key with hyphens (`term_review` is `term-review`). */
export const athleteHref = (key: string) => `/reports/${key.replace(/_/g, "-")}`;

/** Why a definition's card is closed, or null when it is open. */
function lockOf(d: DefinitionLike, canFinance: boolean): CatalogueLock {
  if (d.available) return null;
  if (d.financeSensitive && !canFinance) return { kind: "finance" };
  return { kind: "server", reason: d.reason };
}

/**
 * The catalogue as sections in a fixed order: academy reports, finance reports, per-athlete reports.
 * Attendance opens its own analytics page and is first; the profit and loss card sits with the
 * finance reports and follows the server's finance answer. An empty section is left out.
 */
export function groupCatalogue(input: CatalogueInput): CatalogueSection[] {
  const entries: CatalogueEntry[] = [];
  for (const d of input.reports) {
    const lock = lockOf(d, input.can.finance);
    if (d.key === "attendance") {
      entries.push({
        id: d.key,
        group: "academy",
        source: "attendance",
        href: lock ? null : "/attendance/analytics",
        lock,
      });
      continue;
    }
    entries.push({
      id: d.key,
      group: d.financeSensitive ? "finance" : "academy",
      source: "definition",
      key: d.key,
      title: d.title,
      description: d.description,
      href: lock ? null : `/reports/${d.key}`,
      lock,
    });
  }
  entries.push({
    id: "pnl",
    group: "finance",
    source: "pnl",
    href: input.can.finance ? "/finance/overview" : null,
    lock: input.can.finance ? null : { kind: "finance" },
  });
  // R1-77 (ACA-848): the finance reports, one tab each on /reports/finance; they follow the
  // server's finance answer like the profit and loss card.
  for (const f of FINANCE_REPORT_TABS)
    entries.push({
      id: f.id,
      group: "finance",
      source: "financeTab",
      tab: f.tab,
      href: input.can.finance ? `/reports/finance?tab=${f.tab}` : null,
      lock: input.can.finance ? null : { kind: "finance" },
    });
  if (input.onboarding)
    entries.push({
      id: "onboarding",
      group: "academy",
      source: "onboarding",
      href: "/reports/onboarding",
      lock: null,
    });
  entries.push({
    id: "eventMaps",
    group: "academy",
    source: "eventMaps",
    href: "/studio/event-map",
    lock: null,
  });
  for (const a of input.athleteReports)
    entries.push({
      id: a.key,
      group: "athlete",
      source: "athlete",
      key: a.key,
      title: a.title,
      description: a.description,
      href: athleteHref(a.key),
      lock: null,
    });
  return CATALOGUE_GROUPS.map((group) => ({
    group,
    entries: entries.filter((e) => e.group === group),
  })).filter((s) => s.entries.length > 0);
}

/** True when at least one card opens (a catalogue of only closed cards is an empty state). */
export function hasOpenEntry(sections: readonly CatalogueSection[]): boolean {
  return sections.some((s) => s.entries.some((e) => e.lock === null));
}
