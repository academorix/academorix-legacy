import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * The Ops navigation model (pure): sections of items, each item a route and, where it needs one,
 * the roster capability that shows it. Capability gating is presentation only — the server
 * refuses a route the operator may not use whatever the sidebar shows. The router, the sidebar,
 * the top bar's breadcrumb and the page titles all read this one list.
 */

export type NavIcon =
  | "dashboard"
  | "tenants"
  | "leads"
  | "invites"
  | "subscriptions"
  | "prices"
  | "payments"
  | "flags"
  | "releases"
  | "announcements"
  | "health"
  | "jobs"
  | "tickets"
  | "support"
  | "verification"
  | "operators"
  | "history"
  | "words"
  | "templates"
  | "policies"
  | "ai";

export interface NavItem {
  id: string;
  to: string;
  labelKey: AcademorixMessageKey;
  icon: NavIcon;
  /** The roster capability this item needs; absent = every operator. */
  cap?: string;
  /** The page's name in the breadcrumb and the tab, when it is longer than the rail's label. */
  crumbKey?: AcademorixMessageKey;
}

export interface NavSection {
  id: string;
  labelKey: AcademorixMessageKey;
  items: readonly NavItem[];
}

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: "overview",
    labelKey: "ops.section.overview",
    items: [{ id: "dashboard", to: "/", labelKey: "ops.nav.dashboard", icon: "dashboard" }],
  },
  {
    id: "academies",
    labelKey: "ops.section.academies",
    items: [
      { id: "tenants", to: "/tenants", labelKey: "ops.nav.tenants", icon: "tenants" },
      { id: "leads", to: "/leads", labelKey: "ops.nav.leads", icon: "leads" },
      {
        id: "invites",
        to: "/invites",
        labelKey: "ops.nav.invites",
        icon: "invites",
        cap: "support",
      },
    ],
  },
  {
    id: "revenue",
    labelKey: "ops.section.revenue",
    items: [
      {
        id: "subscriptions",
        to: "/subscriptions",
        labelKey: "ops.nav.subscriptions",
        icon: "subscriptions",
      },
      { id: "prices", to: "/prices", labelKey: "ops.nav.prices", icon: "prices" },
      { id: "payments", to: "/payments", labelKey: "ops.nav.payments", icon: "payments" },
    ],
  },
  {
    // The platform's website words, starter templates and policy templates (boards OpsWordCatalogue,
    // OpsStarterTemplates; the policy templates have no board): for operators with the website capability; publishing needs a second one.
    id: "website",
    labelKey: "ops.section.website",
    items: [
      {
        id: "words",
        to: "/website/words",
        labelKey: "ops.nav.words",
        crumbKey: "ops.words.title",
        icon: "words",
        cap: "website_content",
      },
      {
        id: "templates",
        to: "/website/templates",
        labelKey: "ops.nav.templates",
        crumbKey: "ops.templates.title",
        icon: "templates",
        cap: "website_content",
      },
      {
        id: "policies",
        to: "/website/policies",
        labelKey: "ops.nav.policies",
        crumbKey: "ops.policies.title",
        icon: "policies",
        cap: "website_content",
      },
    ],
  },
  {
    id: "platform",
    labelKey: "ops.section.platform",
    items: [
      // Every operator reads the flags and the release policy; changing them needs
      // `platform_config` / `releases` (the screens hide the controls, the server refuses).
      { id: "flags", to: "/flags", labelKey: "ops.nav.flags", icon: "flags" },
      { id: "releases", to: "/releases", labelKey: "ops.nav.releases", icon: "releases" },
      {
        id: "announcements",
        to: "/announcements",
        labelKey: "ops.nav.announcements",
        icon: "announcements",
        // The screen is the form that sets the platform status: `platform_config` only.
        cap: "platform_config",
      },
      // Change history: flags, platform settings, releases and status for every operator; its
      // operator-trail source needs `roster` (the screen offers only what the server allows).
      { id: "history", to: "/history", labelKey: "ops.nav.history", icon: "history" },
      { id: "health", to: "/health", labelKey: "ops.nav.health", icon: "health" },
      { id: "jobs", to: "/jobs", labelKey: "ops.nav.jobs", icon: "jobs" },
    ],
  },
  {
    id: "ai",
    labelKey: "ops.section.ai",
    items: [
      { id: "aiSpend", to: "/ai/spend", labelKey: "ops.nav.aiSpend", icon: "ai" },
      { id: "aiFeedback", to: "/ai/feedback", labelKey: "ops.nav.aiFeedback", icon: "ai" },
    ],
  },
  {
    id: "support",
    labelKey: "ops.section.support",
    items: [
      {
        id: "tickets",
        to: "/tickets",
        labelKey: "ops.nav.tickets",
        icon: "tickets",
        cap: "support",
      },
      { id: "support", to: "/support", labelKey: "ops.nav.support", icon: "support" },
      {
        id: "verification",
        to: "/verification",
        labelKey: "ops.nav.verification",
        icon: "verification",
      },
    ],
  },
  {
    id: "admin",
    labelKey: "ops.section.admin",
    items: [
      {
        id: "operators",
        to: "/operators",
        labelKey: "ops.nav.operators",
        icon: "operators",
        cap: "roster",
      },
    ],
  },
];

/** Every item, flat (the router builds its routes from this). */
export const NAV_ITEMS: readonly NavItem[] = NAV_SECTIONS.flatMap((s) => s.items);

const visible = (item: NavItem, caps: readonly string[]) => !item.cap || caps.includes(item.cap);

/** The sections an operator with these capabilities sees; a section with no item left is dropped. */
export function visibleSections(caps: readonly string[]): NavSection[] {
  return NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => visible(i, caps)) })).filter(
    (s) => s.items.length > 0,
  );
}

export interface Located {
  section: NavSection;
  item: NavItem;
  /** True on a page below the item's list (an academy, a ticket). */
  detail: boolean;
}

/** The item a path belongs to: `/tenants/abc` is below Academies; `/` is the dashboard only. */
export function locate(pathname: string): Located | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const section of NAV_SECTIONS)
    for (const item of section.items) {
      if (item.to === "/") {
        if (path === "/") return { section, item, detail: false };
      } else if (path === item.to) return { section, item, detail: false };
      else if (path.startsWith(`${item.to}/`)) return { section, item, detail: true };
    }
  return null;
}

export interface Crumb {
  labelKey: AcademorixMessageKey;
  /** Absent on the last crumb (the page you are on). */
  to?: string;
}

/** Section › page (› the item's list when on one of its detail pages). */
export function crumbs(pathname: string): Crumb[] {
  const at = locate(pathname);
  if (!at) return [];
  if (at.item.id === "dashboard") return [{ labelKey: at.item.labelKey }];
  const out: Crumb[] = [{ labelKey: at.section.labelKey }];
  const name = at.item.crumbKey ?? at.item.labelKey;
  if (at.detail) out.push({ labelKey: name, to: at.item.to }, { labelKey: "ops.nav.detail" });
  else out.push({ labelKey: name });
  return out;
}

/** The label for the browser tab and the phone top bar. */
export const titleKey = (pathname: string): AcademorixMessageKey | null => {
  const item = locate(pathname)?.item;
  return item ? (item.crumbKey ?? item.labelKey) : null;
};
