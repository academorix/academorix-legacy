import type { OversightSection } from "@academorix/oversight-api";

import type { AppKey } from "../components/i18n/i18n";

/*
 * The rail (design canvas, part CcRail). One list: a section the server does not grant
 * (`session.can.sections`) is not shown, and a section whose screen is not built yet is not
 * listed here, so the rail never leads to a dead page. A new screen is one entry plus its route
 * in `app.tsx`.
 */

export type NavIcon =
  | "audit"
  | "wall"
  | "overview"
  | "national"
  | "register"
  | "map"
  | "alerts"
  | "inspections"
  | "cases"
  | "requests"
  | "approvals"
  | "standards"
  | "evidence"
  | "safeguarding"
  | "participation"
  | "calls"
  | "reports"
  | "assistant";

export interface NavItem {
  section: OversightSection;
  to: string;
  labelKey: AppKey;
  icon: NavIcon;
  /**
   * The item opens a panel docked beside the current page instead of a page of its own (the
   * Assistant). Its `to` is kept for old links, which land on the official's home with the panel
   * open.
   */
  panel?: true;
  /**
   * The screen is a workspace (the map): it fills the whole region under the top bar, with no
   * page column and no page scroll.
   */
  workspace?: true;
  /** Which of the session's open counts shows as the item's badge. */
  count?: "alerts" | "evidence" | "cases" | "requests" | "approvals";
  /** Addresses outside `to` that are views of this item (corrective actions, under Inspections). */
  also?: readonly string[];
}

export interface NavGroup {
  id: string;
  /** `null` for the first, unnamed group. */
  labelKey: AppKey | null;
  items: readonly NavItem[];
}

export const NAV: readonly NavGroup[] = [
  {
    // Board CcRail: one unnamed group (Command centre, Overview, Academies, Map, Alerts), then
    // Work and Insight. The call centre's desk, the auditor's workspace and the national view
    // are the start pages of the roles that have them (boards CcCallCentre, CcAuditor, CcNational).
    id: "main",
    labelKey: null,
    items: [
      { section: "calls", to: "/calls", labelKey: "oversight.nav.calls", icon: "calls" },
      { section: "audit", to: "/audit", labelKey: "oversight.nav.audit", icon: "audit" },
      { section: "wall", to: "/", labelKey: "oversight.nav.wall", icon: "wall" },
      {
        section: "overview",
        to: "/overview",
        labelKey: "oversight.nav.overview",
        icon: "overview",
      },
      {
        section: "national",
        to: "/national",
        labelKey: "oversight.nav.national",
        icon: "national",
      },
      {
        section: "academies",
        to: "/academies",
        labelKey: "oversight.nav.academies",
        icon: "register",
      },
      { section: "map", to: "/map", labelKey: "oversight.nav.map", icon: "map", workspace: true },
      {
        section: "alerts",
        to: "/alerts",
        labelKey: "oversight.nav.alerts",
        icon: "alerts",
        count: "alerts",
      },
    ],
  },
  {
    id: "work",
    labelKey: "oversight.nav.work",
    items: [
      {
        // Packs and the rulebook are two parts of one section (board CcRulebook's tabs).
        section: "standards",
        to: "/standards",
        labelKey: "oversight.nav.standards",
        icon: "standards",
        also: ["/rulebook"],
      },
      {
        section: "evidence",
        to: "/evidence",
        labelKey: "oversight.nav.evidence",
        icon: "evidence",
        count: "evidence",
      },
      {
        section: "inspections",
        to: "/inspections",
        labelKey: "oversight.nav.inspections",
        icon: "inspections",
        also: ["/corrective"],
      },
      {
        section: "cases",
        to: "/cases",
        labelKey: "oversight.nav.cases",
        icon: "cases",
        count: "cases",
      },
      {
        section: "requests",
        to: "/requests",
        labelKey: "oversight.nav.requests",
        icon: "requests",
        count: "requests",
      },
      {
        // The inbox of the approvals engine: what waits for this official's decision (the count),
        // what they asked for, and for whoever may see them all, everyone's.
        section: "approvals",
        to: "/approvals",
        labelKey: "oversight.nav.approvals",
        icon: "approvals",
        count: "approvals",
      },
    ],
  },
  {
    id: "insight",
    labelKey: "oversight.nav.insight",
    items: [
      {
        section: "safeguarding",
        to: "/safeguarding",
        labelKey: "oversight.nav.safeguarding",
        icon: "safeguarding",
      },
      {
        // Board CcRail: Insight lists Safeguarding, Participation and Reports; the pathway is a
        // second view of Participation, in the address.
        section: "participation",
        to: "/participation",
        labelKey: "oversight.nav.participation",
        icon: "participation",
      },
      { section: "reports", to: "/reports", labelKey: "oversight.nav.reports", icon: "reports" },
    ],
  },
];

/*
 * The Assistant is not on the rail: it is opened from the top bar (apps/academorix/docs/src/internal/standards/ui.md "The
 * Assistant's fixed places"), and `/assistant` only lands on the official's home with it open. The
 * entry exists so that the address is a known one and the section names its page.
 */
const ASSISTANT_ENTRY: NavItem = {
  section: "assistant",
  to: "/assistant",
  labelKey: "oversight.nav.assistant",
  icon: "assistant",
  panel: true,
};

export const NAV_ITEMS: readonly NavItem[] = [...NAV.flatMap((g) => g.items), ASSISTANT_ENTRY];

/** The groups an official sees: only the sections the server granted. */
export function visibleNav(sections: readonly OversightSection[]): NavGroup[] {
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => sections.includes(i.section)),
  })).filter((g) => g.items.length > 0);
}

/** The item a path belongs to (the longest matching `to`). */
export function locate(pathname: string): NavItem | null {
  const under = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const hits = NAV_ITEMS.filter((i) =>
    i.to === "/" ? pathname === "/" : under(i.to) || (i.also ?? []).some(under),
  );
  return hits.sort((a, b) => b.to.length - a.to.length)[0] ?? null;
}

/** Where an official lands: the first page they may open (a docked panel is not a page). */
export function homeFor(sections: readonly OversightSection[]): string {
  return NAV_ITEMS.find((i) => !i.panel && sections.includes(i.section))?.to ?? "/";
}

/** Whether an app address has a screen in this build (a link to one that has none is not shown). */
export function isBuilt(target: string): boolean {
  return locate(target.split("?")[0] ?? target) !== null;
}
