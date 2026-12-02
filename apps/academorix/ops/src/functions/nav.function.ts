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
  | "requirements"
  | "path"
  | "invites"
  | "subscriptions"
  | "prices"
  | "payments"
  | "flags"
  | "settings"
  | "policies"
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
  | "ai"
  | "tours"
  | "copy"
  | "website";

export interface NavItem {
  id: string;
  to: string;
  labelKey: AcademorixMessageKey;
  icon: NavIcon;
  /** The roster capability this item needs; absent = every operator. */
  cap?: string;
  /** The page's name in the breadcrumb and the tab, when it is longer than the rail's label. */
  crumbKey?: AcademorixMessageKey;
  /**
   * The item is visible to every operator (reads are open) but, without this roster capability,
   * the sidebar shows it read-only with a lock (Website > Approvals needs `website`).
   */
  readOnlyWithout?: string;
  /**
   * The sidebar counts something waiting on this item: `approvals` (changes for a second operator),
   * `leads` (academies not paying yet), `support` (support access open now), `requirements` (what
   * academies sent that waits for a review). The numbers come from the operator reads
   * (`lib/rail-counts.ts`); no count is shown until its read is in.
   */
  badge?: NavBadge;
  /**
   * "About this page" (board OpsRail page header): the shared-catalogue text that says what the
   * page is for. Website pages keep theirs in their own bundles (`about`), so they leave it out.
   */
  aboutKey?: AcademorixMessageKey;
}

/** What a sidebar item counts (see `NavItem.badge`). */
export type NavBadge = "approvals" | "leads" | "support" | "requirements";

export interface NavSection {
  id: string;
  labelKey: AcademorixMessageKey;
  items: readonly NavItem[];
  /**
   * The section is one collapsible group (Website): its label is a row with the glyph `icon`
   * that opens its pages; it opens by itself when one of its pages is the current one and shows
   * the count of what waits for the operator while it is closed.
   */
  group?: { icon: NavIcon };
}

/** The roster capability that lets an operator change anything under Website. */
export const WEBSITE_CAPABILITY = "website";

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: "overview",
    labelKey: "ops.section.overview",
    items: [
      {
        id: "dashboard",
        to: "/",
        labelKey: "ops.nav.dashboard",
        icon: "dashboard",
        aboutKey: "ops.about.dashboard",
      },
    ],
  },
  {
    id: "academies",
    labelKey: "ops.section.academies",
    items: [
      {
        id: "tenants",
        to: "/tenants",
        labelKey: "ops.nav.tenants",
        icon: "tenants",
        aboutKey: "ops.desc.tenants",
      },
      {
        id: "leads",
        to: "/leads",
        labelKey: "ops.nav.leads",
        icon: "leads",
        badge: "leads",
        aboutKey: "ops.leads.note",
      },
      {
        id: "salesPath",
        to: "/sales-path",
        labelKey: "ops.nav.salesPath",
        icon: "path",
        aboutKey: "ops.salesPath.note",
      },
      {
        id: "requirements",
        to: "/requirements",
        labelKey: "ops.nav.requirements",
        icon: "requirements",
        badge: "requirements",
        aboutKey: "ops.requirements.note",
      },
      {
        id: "invites",
        to: "/invites",
        labelKey: "ops.nav.invites",
        icon: "invites",
        cap: "support",
        aboutKey: "ops.invites.note",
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
        aboutKey: "ops.subs.note",
      },
      {
        id: "prices",
        to: "/prices",
        labelKey: "ops.nav.prices",
        icon: "prices",
        aboutKey: "ops.prices.note",
      },
      {
        id: "calculator",
        to: "/calculator",
        labelKey: "ops.nav.calculator",
        icon: "prices",
        aboutKey: "ops.calculator.note",
      },
      // Proposals (R1-32c, ACA-1015): every operator reads; roster `billing` writes and moves them
      // (the screen hides the controls, the server refuses).
      {
        id: "proposals",
        to: "/proposals",
        labelKey: "ops.nav.proposals",
        icon: "prices",
        aboutKey: "ops.desc.proposals",
      },
      {
        id: "payments",
        to: "/payments",
        labelKey: "ops.nav.payments",
        icon: "payments",
        aboutKey: "ops.pay.note",
      },
    ],
  },
  {
    id: "website",
    labelKey: "ops.section.website",
    group: { icon: "website" },
    // Every operator reads Website (the server answers reads to every operator); changing needs
    // the roster capability `website` (the screens hide the controls, the server answers
    // `not_found`). No item is write-only, so the group is never hidden: Approvals alone shows a
    // lock without the capability (board OpsNavWebsite).
    items: [
      {
        id: "websiteOverview",
        to: "/website",
        labelKey: "ops.nav.websiteOverview",
        icon: "website",
      },
      {
        id: "websitePages",
        to: "/website/pages",
        labelKey: "ops.nav.websitePages",
        icon: "website",
      },
      {
        id: "websitePromotions",
        to: "/website/promotions",
        labelKey: "ops.nav.websitePromotions",
        icon: "website",
      },
      {
        id: "websiteApprovals",
        to: "/website/approvals",
        labelKey: "ops.nav.websiteApprovals",
        icon: "website",
        readOnlyWithout: WEBSITE_CAPABILITY,
        badge: "approvals",
      },
      {
        id: "websitePrices",
        to: "/website/prices",
        labelKey: "ops.nav.websitePrices",
        icon: "website",
      },
      {
        id: "websiteStatus",
        to: "/website/status",
        labelKey: "ops.nav.websiteStatus",
        icon: "website",
      },
      {
        id: "websiteProviders",
        to: "/website/providers",
        labelKey: "ops.nav.websiteProviders",
        icon: "website",
      },
      {
        id: "websiteStructure",
        to: "/website/structure",
        labelKey: "ops.nav.websiteStructure",
        icon: "website",
      },
      {
        id: "websiteRedirects",
        to: "/website/redirects",
        labelKey: "ops.nav.websiteRedirects",
        icon: "website",
      },
      // Words, Templates and Policies (boards OpsWordCatalogue, OpsStarterTemplates; the policy
      // templates have no board): the academy-sites lane's screens, for operators with the website
      // content capability; publishing needs a second one.
      {
        id: "words",
        to: "/website/words",
        labelKey: "ops.nav.words",
        crumbKey: "ops.words.title",
        icon: "words",
        cap: "website_content",
        aboutKey: "ops.words.description",
      },
      {
        id: "templates",
        to: "/website/templates",
        labelKey: "ops.nav.templates",
        crumbKey: "ops.templates.title",
        icon: "templates",
        cap: "website_content",
        aboutKey: "ops.templates.description",
      },
      {
        id: "policies",
        to: "/website/policies",
        labelKey: "ops.nav.policies",
        crumbKey: "ops.policies.title",
        icon: "policies",
        cap: "website_content",
        aboutKey: "ops.policies.description",
      },
      {
        id: "websiteActivity",
        to: "/website/activity",
        labelKey: "ops.nav.websiteActivity",
        icon: "website",
      },
    ],
  },
  {
    id: "platform",
    labelKey: "ops.section.platform",
    items: [
      // Every operator reads the flags and the release policy; changing them needs
      // `platform_config` / `releases` (the screens hide the controls, the server refuses).
      {
        id: "flags",
        to: "/flags",
        labelKey: "ops.nav.flags",
        icon: "flags",
        aboutKey: "ops.desc.flags",
      },
      // Platform settings: every operator reads the values and the change history; changing one
      // needs `platform_config` (the screen hides the controls, the server refuses anyway).
      {
        id: "platformSettings",
        to: "/settings",
        labelKey: "ops.nav.platformSettings",
        icon: "settings",
        aboutKey: "ops.desc.platformSettings",
      },
      // Step-up policy (R1-108c): every operator reads which changes ask for a fresh second
      // factor; `platform_config` changes the optional ones (the screen disables the switches,
      // the server refuses anyway).
      {
        id: "stepUpPolicy",
        to: "/step-up-policy",
        labelKey: "ops.nav.stepUpPolicy",
        icon: "settings",
        aboutKey: "ops.desc.stepUpPolicy",
      },
      // Starter policies: every operator reads; `platform_config` writes (the screen hides the
      // controls, the server refuses anyway). Counsel approves outside Ops; another operator
      // records it.
      {
        id: "starterPolicies",
        to: "/starter-policies",
        labelKey: "ops.nav.starterPolicies",
        icon: "policies",
        aboutKey: "ops.desc.starterPolicies",
      },
      // The platform's default notification wording: every operator reads; writing needs
      // `platform_config` (the screen hides the controls, the server refuses anyway).
      {
        id: "notificationCopy",
        to: "/notification-copy",
        labelKey: "ops.nav.notificationCopy",
        icon: "copy",
        aboutKey: "ops.desc.notificationCopy",
      },
      {
        id: "releases",
        to: "/releases",
        labelKey: "ops.nav.releases",
        icon: "releases",
        aboutKey: "ops.releases.note",
      },
      // Tours (stories, What's new, the welcome tour): every operator reads, `platform_config` changes
      // (the screens hide the controls, the server refuses).
      {
        id: "tours",
        to: "/tours",
        labelKey: "ops.nav.tours",
        icon: "tours",
        aboutKey: "ops.tours.note",
      },
      {
        id: "announcements",
        to: "/announcements",
        labelKey: "ops.nav.announcements",
        icon: "announcements",
        // The screen is the form that sets the platform status: `platform_config` only.
        cap: "platform_config",
        aboutKey: "ops.desc.announce",
      },
      // Change history: flags, platform settings, releases and status for every operator; its
      // operator-trail source needs `roster` (the screen offers only what the server allows).
      {
        id: "history",
        to: "/history",
        labelKey: "ops.nav.history",
        icon: "history",
        aboutKey: "ops.history.note",
      },
      {
        id: "health",
        to: "/health",
        labelKey: "ops.nav.health",
        icon: "health",
        aboutKey: "ops.desc.health",
      },
      // Incidents (R1-108d, ACA-1054): every operator reads platform incidents; `support`
      // declares them and posts updates (the screen hides the controls, the server refuses).
      {
        id: "incidents",
        to: "/incidents",
        labelKey: "ops.nav.incidents",
        icon: "health",
        aboutKey: "ops.desc.incidents",
      },
      // Maintenance (ACA-2928): the edge switch that puts the console, Ops and Oversight behind the
      // outage page. `support` (the incident responders) switches it; the Worker and the API refuse
      // anyone else. Its path stays reachable at the edge while maintenance is on.
      {
        id: "maintenance",
        to: "/maintenance",
        labelKey: "ops.nav.maintenance",
        icon: "health",
        cap: "support",
        aboutKey: "ops.desc.maintenance",
      },
      {
        id: "jobs",
        to: "/jobs",
        labelKey: "ops.nav.jobs",
        icon: "jobs",
        aboutKey: "ops.jobs.note",
      },
      // Status email (ACA-2938): the owner-approved status texts to academies' owners and admins for
      // a SEV1 / SEV2 incident or planned maintenance. `support` sends; the API refuses anyone else.
      {
        id: "statusEmail",
        to: "/status-email",
        labelKey: "ops.nav.statusEmail",
        icon: "health",
        cap: "support",
        aboutKey: "ops.desc.statusEmail",
      },
    ],
  },
  {
    id: "ai",
    labelKey: "ops.section.ai",
    items: [
      // The Ops assistant (ACA-1048): every operator may ask; it suggests only what their roster
      // allows, and nothing runs until they confirm a card.
      {
        id: "aiAssistant",
        to: "/ai/assistant",
        labelKey: "ops.nav.aiAssistant",
        icon: "ai",
        aboutKey: "ops.ai.assistant.desc",
      },
      {
        id: "aiSpend",
        to: "/ai/spend",
        labelKey: "ops.nav.aiSpend",
        icon: "ai",
        aboutKey: "ops.ai.spend.desc",
      },
      {
        id: "aiFeedback",
        to: "/ai/feedback",
        labelKey: "ops.nav.aiFeedback",
        icon: "ai",
        aboutKey: "ops.ai.feedback.desc",
      },
      // Kill switch level 5 (ACA-2746): every operator reads the block list; `platform_config`
      // changes it (the page says so, like Tours; the server answers `canEdit`).
      {
        id: "aiClients",
        to: "/ai/clients",
        labelKey: "ops.nav.aiClients",
        icon: "ai",
        aboutKey: "ops.ai.clients.desc",
      },
      {
        id: "videoRuns",
        to: "/ai/video-runs",
        labelKey: "ops.nav.videoRuns",
        icon: "ai",
        aboutKey: "ops.video.runs.desc",
      },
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
        aboutKey: "ops.desc.tickets",
      },
      {
        id: "support",
        to: "/support",
        labelKey: "ops.nav.support",
        icon: "support",
        badge: "support",
        aboutKey: "ops.support.note",
      },
      {
        id: "verification",
        to: "/verification",
        labelKey: "ops.nav.verification",
        icon: "verification",
        aboutKey: "ops.desc.verify",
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
        aboutKey: "ops.operators.note",
      },
      // Operator second-factor recovery (ACA-2707): `platform_config` decides another operator's
      // request (the server answers not_found to anyone else).
      {
        id: "recoveryRequests",
        to: "/recovery-requests",
        labelKey: "ops.nav.recoveryRequests",
        icon: "operators",
        cap: "platform_config",
        aboutKey: "ops.recoveryRequests.desc",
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

/**
 * The item a path belongs to: `/tenants/abc` is below Academies; `/` is the dashboard only. An exact
 * match wins; otherwise the longest item path that is a prefix (`/website/pages/about` is below
 * Pages, not below the Website overview at `/website`).
 */
export function locate(pathname: string): Located | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let best: Located | null = null;
  for (const section of NAV_SECTIONS)
    for (const item of section.items) {
      if (path === item.to) return { section, item, detail: false };
      if (
        item.to !== "/" &&
        path.startsWith(`${item.to}/`) &&
        (!best || item.to.length > best.item.to.length)
      )
        best = { section, item, detail: true };
    }
  return best;
}

/**
 * Who may open a page, for "About this page": every operator (`all`), operators with a roster
 * capability (`cap`), or every operator reading while changes need one this operator lacks
 * (`readOnly`). Presentation only: the server answers every request on its own.
 */
export type AboutAccess =
  | { kind: "all" }
  | { kind: "cap"; cap: string }
  | { kind: "readOnly"; cap: string };

export function aboutAccess(item: NavItem, caps: readonly string[]): AboutAccess {
  if (item.cap) return { kind: "cap", cap: item.cap };
  if (item.readOnlyWithout && !caps.includes(item.readOnlyWithout))
    return { kind: "readOnly", cap: item.readOnlyWithout };
  return { kind: "all" };
}

/** Whether the sidebar shows this item read-only (visible, with a lock) to an operator with these capabilities. */
export const isReadOnlyItem = (item: NavItem, caps: readonly string[]): boolean =>
  Boolean(item.readOnlyWithout) && !caps.includes(item.readOnlyWithout as string);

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
