/*
 * Actions and sub-pages the command center offers besides the nav and the settings registry
 * (backlog S1, S2): things a person types for ("import", "academorix pay") that live behind a
 * button on some list or inside a settings page. Plain data, tested; `use-commands.tsx` turns each
 * into a `Command` when the caller may open its page (the server still has the last word).
 */

export interface QuickLink {
  /** Command id: `import.*` (an action) or `settings.*` (a settings sub-page). */
  id: string;
  href: string;
  /** Catalogue key of the title (an existing page or drawer title). */
  titleKey:
    | "console.athletes.import.title"
    | "console.guardians.import.title"
    | "console.staff.import.title"
    | "console.teams.import.title"
    | "console.finance.openingBalances.title"
    | "console.pay.title";
  /** English search words on top of the translated ones. */
  keywords: readonly string[];
}

/**
 * Every import the console has, in the order a migrating academy runs them (athletes join teams,
 * guardians join athletes), so "import" finds them all from anywhere.
 */
export const IMPORT_LINKS: readonly QuickLink[] = [
  {
    id: "import.teams",
    href: "/teams/import",
    titleKey: "console.teams.import.title",
    keywords: ["squads", "classes", "groups"],
  },
  {
    id: "import.athletes",
    href: "/people/athletes/import",
    titleKey: "console.athletes.import.title",
    keywords: ["players", "children", "kids", "members"],
  },
  {
    id: "import.guardians",
    href: "/people/guardians/import",
    titleKey: "console.guardians.import.title",
    keywords: ["parents", "families", "payers"],
  },
  {
    id: "import.staff",
    href: "/people/staff/import",
    titleKey: "console.staff.import.title",
    keywords: ["coaches", "employees", "team members"],
  },
  {
    id: "import.opening-balances",
    href: "/finance/invoices/import",
    titleKey: "console.finance.openingBalances.title",
    keywords: ["invoices", "balances", "unpaid", "finance"],
  },
];

/** Settings sub-pages that are not rows of the settings registry. */
export const SETTINGS_SUBPAGE_LINKS: readonly QuickLink[] = [
  {
    id: "settings.pay",
    href: "/settings/pay",
    titleKey: "console.pay.title",
    keywords: ["payments", "stripe", "payouts", "wallet", "balance", "cards", "online payments"],
  },
];

/**
 * A drawer the shell opens by event rather than a page (V2): typing "jobs", "exports" or "running"
 * finds the jobs centre from anywhere. Everyone has one (their own jobs), so it is never gated.
 */
export interface ActionLink {
  id: string;
  titleKey: "console.jobs.title";
  /** Catalogue key of the description line. */
  hintKey: "console.jobs.paletteHint";
  /** English search words on top of the translated ones. */
  keywords: readonly string[];
}

export const JOBS_LINK: ActionLink = {
  id: "action.jobs",
  titleKey: "console.jobs.title",
  hintKey: "console.jobs.paletteHint",
  keywords: [
    "jobs",
    "background",
    "running",
    "progress",
    "imports",
    "exports",
    "downloads",
    "bulk",
    "queue",
  ],
};

/** Entity rows come from the server already matched: the list's own filter must not drop them. */
export const ALWAYS_MATCH = "\u0001";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * The command center's filter: every word typed must appear somewhere in the row's text (title,
 * area, keywords, description), in any order, ignoring case and accents. So "athletes import"
 * and "import athletes" both find "Import athletes".
 */
export function matchesInput(text: string, input: string): boolean {
  if (text.startsWith(ALWAYS_MATCH)) return true;
  const words = fold(input).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(text);
  return words.every((w) => hay.includes(w));
}
