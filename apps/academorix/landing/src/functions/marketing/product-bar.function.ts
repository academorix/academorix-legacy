/**
 * The product bar (PAGE-TYPES section 3; board LandProductBar, canvas-v21-4): for every page that has
 * one, its name, its sibling group, the topics (anchors on the same page) and the Help Centre article.
 *
 * GENERATED from the design kit's `kit/pages.json` (canvas-v21-4, 15 Nov 2026, late), and MAINTAINED BY HAND
 * since 16 Nov 2026 (owner review: the System status page and the add-on topics are no longer
 * Coming, so their `coming` flags are removed here; a regeneration must keep that). Shop's Coming chip
 * is not typed here: it is read from the price book (`COMING_ADD_ON_PAGES`, ACA-3144). Kept from the kit: `topicsProposed` (PAGE-TYPES has no
 * row for the page yet: the words are proposals) and `coming` (the topic carries the Coming chip; none today:
 * the sport pages' "AI and analysis" topics are day one too, owner 15 Nov, so their flags are removed).
 *
 * Help: the kit's Help Centre slugs were guesses. Each is mapped to the article in `apps/academorix/docs` that
 * answers the page; a page whose subject has no article there gets no Help link
 * (dropped: /product/finance, /product/messaging, /product/websites, /product/marketing,
 * /product/reports, /product/coaching, /product/coach-studio, /product/apps, /product/shop, /pricing).
 * A topic that is the Help Centre itself (Resources) becomes the bar's one Help link (`help: ""`, the
 * Help Centre's home), so no page shows two Helps.
 *
 * Lime (owner, 15 Nov): "Start free trial" is never lime, so the kit's stuck-bar action for /pricing
 * (the trial) is left out and the default "Book a demo" stands.
 *
 * HAND-MAINTAINED entry: the topics of "/ai" are no longer taken from the kit. The journey's six
 * chapters are topics of their own (how-it-works, sidekick, agents, vision, controls, safety), then
 * the sections after it, in the order of the page; re-generating must keep them (the bar lights the
 * chapter on the pinned stage from the journey's `data-chapter`, see product-bar-client.tsx).
 *
 * English only: the shell translates the strings with the locale's dictionary
 * (`lib/marketing/content/{ar,ru}/land/shell.ts`).
 */

import { stripLocale } from "../i18n/locale.function";
import { isAddOnComing, type AddOnId } from "./plan-facts.function";

import type { NavProductBar } from "../../constants/marketing/content/schema";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

export type ProductBarType =
  | "capability"
  | "bespoke"
  | "sport"
  | "role"
  | "organisation"
  | "resources";

export interface ProductBarLink {
  name: string;
  address: string;
  /** Drawn with the Coming chip. */
  coming?: boolean;
}

export interface ProductBarTopic {
  label: string;
  /** Anchor id of the section on the same page (`#id`). */
  id?: string;
  /** A topic that is another page (drawn with the outward arrow). */
  href?: string;
  coming?: boolean;
  external?: boolean;
}

export interface ProductBarAction {
  label: string;
  href: string;
}

export interface ProductBarPage {
  /** The design board the entry comes from. */
  board: string;
  address: string;
  name: string;
  type: ProductBarType;
  group: string;
  groupLabel: string;
  siblings: ProductBarLink[];
  seeAll: ProductBarLink;
  topics: ProductBarTopic[];
  /** The header menu lit on this page (the kit's menu names). */
  active: string;
  /** Help Centre article path (`help.academorix.com/<help>`); `""` is the Help Centre's home. */
  help?: string;
  /** The one-line job, for the previous / next cards. */
  brief?: string;
  /** Status chip words beside the name ("Beta · by invitation"). */
  status?: string;
  /** The whole page is not on sale yet: its name carries the Coming chip (from the price book). */
  coming?: boolean;
  /** A page on night (Enterprise, Oversight). */
  dark?: boolean;
  topicsProposed?: boolean;
  /** Replaces the header's "Book a demo" on this page (one lime action per view). */
  headerCta?: ProductBarAction;
  /** Replaces "Book a demo" in the stuck bar. */
  pbarCta?: ProductBarAction;
  /** The name is drawn with a product lockup: Oversight's pictogram, or a family product's lockup. */
  lockup?: "oversight" | "pay" | "studio" | "sites" | "shop";
}

export interface ProductBarGroup {
  label: string;
  seeAll: ProductBarLink;
  items: ProductBarLink[];
}

export const PRODUCT_BAR_DEFAULTS = {
  overview: "Overview",
  help: "Help",
  cta: { label: "Book a demo", href: "/demo" },
} as const;

/**
 * The one-line job of the pages that have no product-bar entry of their own, and of every role,
 * organisation and sport (PAGE-TYPES section 12: the table of excerpts, word for word). The menus
 * print them under each item and the previous / next cards under each sibling. The founding line
 * carries tokens the server fills from the founding offer's terms (`{plan}` `{months}` `{places}`).
 */
export const BRIEFS: Readonly<Record<string, string>> = {
  "/solutions/academy-owners":
    "The whole academy on one screen: who is in, who has paid, what needs you.",
  "/solutions/coaches":
    "The register, the session plan and player cards, on the phone at the touchline.",
  "/solutions/front-desk": "Check-in, payments and safe pickup at the busiest hour.",
  "/solutions/medical-staff": "Medical cards, clearances and return to play, private by design.",
  "/solutions/families": "The timetable, fees, pickup codes and progress in one app.",
  "/solutions/athletes": "Your card, your next session, your progress.",
  "/solutions/sports-academies": "One sport or many, one timetable, one family account.",
  "/solutions/clubs": "Teams, memberships and registers in one place.",
  "/solutions/schools": "After-school sport with registers, consent and safe pickup.",
  "/solutions/swim-schools": "Levels, lanes and best times, with check-in at the poolside.",
  "/solutions/multi-sport-centres": "Every hall, court and pool on one timetable.",
  "/solutions/gyms-and-activity-centres": "Classes, memberships and check-in at the door.",
  "/enterprise": "Every branch side by side, with one roll-up.",
  "/sports/football": "Ratings by age group and drills on a pitch board.",
  "/sports/swimming": "Best times, levels and sets built lane by lane.",
  "/sports/tennis": "Ratings and drills on a court board.",
  "/sports/basketball": "Ratings by age group and plays on a full or half court.",
  "/sports/karate": "Belts, gradings and technique sequences.",
  "/sports/volleyball": "Ratings and drills on a court board.",
  "/sports/handball": "Ratings by age group and plays on a court board.",
  "/sports/padel": "Ratings and drills on a padel court board.",
  "/sports/athletics": "Best times and distances, event by event.",
  "/sports/gymnastics": "Levels and skills signed off, apparatus by apparatus.",
  "/sports#your-sport": "A universal card and board for the sport you teach.",
  "/pricing": "Every plan, with its limits and what it includes.",
  "/pricing/add-ons": "Everything extra, at one price every month, the same everywhere.",
  "/founding": "{months} months free on {plan} for the first {places} academies, no card needed.",
  "/resources": "Everything we publish, in one place.",
  "/resources?type=articles": "Notes from academies and our team",
  "/resources?type=playbooks": "How to run a term, step by step",
  "/resources?type=templates": "Forms, letters and timetables",
  "/resources/changelog": "The changelog, every release",
  "https://help.academorix.com": "Answers for staff and families",
  "/status": "Is it down or is it me",
};

/** How the previous / next heading names a sibling group ("Keep exploring roles"). */
export const EXPLORE_LABELS: Readonly<Record<string, string>> = {
  roles: "roles",
  organisations: "organisations",
};

export const PRODUCT_BAR_GROUPS: Readonly<Record<string, ProductBarGroup>> = {
  "run-the-day": {
    label: "Run the day",
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    items: [
      {
        name: "Schedule and attendance",
        address: "/product/schedule",
      },
      {
        name: "Front desk",
        address: "/product/front-desk",
      },
      {
        name: "Enrolment and people",
        address: "/product/enrolment",
      },
      {
        name: "Guardian safety",
        address: "/safety",
      },
      {
        name: "Staff and workforce",
        address: "/product/staff",
      },
    ],
  },
  "money-and-growth": {
    label: "Money and growth",
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    items: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
  },
  "coaching-and-the-app": {
    label: "Coaching and the app",
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    items: [
      {
        name: "Coaching and player cards",
        address: "/product/coaching",
      },
      {
        name: "Studio",
        address: "/product/coach-studio",
      },
      {
        name: "The Academorix app",
        address: "/product/app",
      },
      {
        name: "Academorix AI",
        address: "/ai",
      },
    ],
  },
  "platform-and-scale": {
    label: "Platform and scale",
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    items: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
  },
  sports: {
    label: "Sports",
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    items: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
  },
  roles: {
    label: "By role",
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    items: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
  },
  organisations: {
    label: "By organisation",
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    items: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
  },
  authorities: {
    label: "For authorities",
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    items: [
      {
        name: "Academorix Oversight",
        address: "/oversight",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Security",
        address: "/security",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
  },
  pricing: {
    label: "Pricing",
    seeAll: {
      name: "Compare plans",
      address: "/pricing",
    },
    items: [
      {
        name: "Pricing",
        address: "/pricing",
      },
      {
        name: "Add-ons",
        address: "/pricing/add-ons",
      },
      {
        name: "Founding academies",
        address: "/founding",
      },
    ],
  },
  resources: {
    label: "Resources",
    seeAll: {
      name: "All resources",
      address: "/resources",
    },
    items: [
      {
        name: "Resources",
        address: "/resources",
      },
      {
        name: "Blog",
        address: "/resources?type=articles",
      },
      {
        name: "Guides and playbooks",
        address: "/resources?type=playbooks",
      },
      {
        name: "Templates",
        address: "/resources?type=templates",
      },
      {
        name: "What's new",
        address: "/resources/changelog",
      },
      {
        name: "Help centre",
        address: "https://help.academorix.com",
      },
      {
        name: "System status",
        address: "/status",
      },
    ],
  },
};

const PAGES: readonly ProductBarPage[] = [
  {
    board: "LandModuleSchedule",
    address: "/product/schedule",
    name: "Schedule and attendance",
    type: "capability",
    group: "run-the-day",
    groupLabel: "Run the day",
    siblings: [
      {
        name: "Schedule and attendance",
        address: "/product/schedule",
      },
      {
        name: "Front desk",
        address: "/product/front-desk",
      },
      {
        name: "Enrolment and people",
        address: "/product/enrolment",
      },
      {
        name: "Guardian safety",
        address: "/safety",
      },
      {
        name: "Staff and workforce",
        address: "/product/staff",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Timetable",
        id: "timetable",
      },
      {
        label: "Terms and calendar",
        id: "terms-and-calendar",
      },
      {
        label: "Attendance",
        id: "attendance",
      },
      {
        label: "Bookings and waitlists",
        id: "bookings-and-waitlists",
      },
      {
        label: "Calendar sync",
        id: "calendar-sync",
      },
    ],
    active: "Product",
    help: "academorix/schedule/sessions",
    brief: "Timetables and registers",
  },
  {
    board: "LandModuleFrontDesk",
    address: "/product/front-desk",
    name: "Front desk",
    type: "capability",
    group: "run-the-day",
    groupLabel: "Run the day",
    siblings: [
      {
        name: "Schedule and attendance",
        address: "/product/schedule",
      },
      {
        name: "Front desk",
        address: "/product/front-desk",
      },
      {
        name: "Enrolment and people",
        address: "/product/enrolment",
      },
      {
        name: "Guardian safety",
        address: "/safety",
      },
      {
        name: "Staff and workforce",
        address: "/product/staff",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Check-in",
        id: "check-in",
      },
      {
        label: "Kiosk",
        id: "kiosk",
      },
      {
        label: "Till",
        id: "till",
      },
      {
        label: "Visitors",
        id: "visitors",
      },
    ],
    active: "Product",
    help: "desk/reception/check-in-and-pickup",
    brief: "Check-in, visitors and till",
  },
  {
    board: "LandModuleEnrolment",
    address: "/product/enrolment",
    name: "Enrolment and people",
    type: "capability",
    group: "run-the-day",
    groupLabel: "Run the day",
    siblings: [
      {
        name: "Schedule and attendance",
        address: "/product/schedule",
      },
      {
        name: "Front desk",
        address: "/product/front-desk",
      },
      {
        name: "Enrolment and people",
        address: "/product/enrolment",
      },
      {
        name: "Guardian safety",
        address: "/safety",
      },
      {
        name: "Staff and workforce",
        address: "/product/staff",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Leads and trials",
        id: "leads-and-trials",
      },
      {
        label: "Registration forms",
        id: "registration-forms",
      },
      {
        label: "Waitlist and offers",
        id: "waitlist-and-offers",
      },
      {
        label: "Documents and e-signatures",
        id: "documents-and-e-signatures",
      },
    ],
    active: "Product",
    help: "academorix/enrolment/registrations",
    brief: "Leads, trials, registration",
  },
  {
    board: "LandSafetyPage",
    address: "/safety",
    name: "Guardian safety",
    type: "bespoke",
    group: "run-the-day",
    groupLabel: "Run the day",
    siblings: [
      {
        name: "Schedule and attendance",
        address: "/product/schedule",
      },
      {
        name: "Front desk",
        address: "/product/front-desk",
      },
      {
        name: "Enrolment and people",
        address: "/product/enrolment",
      },
      {
        name: "Guardian safety",
        address: "/safety",
      },
      {
        name: "Staff and workforce",
        address: "/product/staff",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Pickup",
        id: "pickup",
      },
      {
        label: "Medical",
        id: "medical",
      },
      {
        label: "Incidents",
        id: "incidents",
      },
      {
        label: "Safeguarding",
        id: "safeguarding",
      },
      {
        label: "Access log",
        id: "access-log",
      },
    ],
    active: "Product",
    help: "care/overview/who-can-see-what",
    brief: "Pickup codes, medical cards",
  },
  {
    board: "LandModuleStaff",
    address: "/product/staff",
    name: "Staff and workforce",
    type: "capability",
    group: "run-the-day",
    groupLabel: "Run the day",
    siblings: [
      {
        name: "Schedule and attendance",
        address: "/product/schedule",
      },
      {
        name: "Front desk",
        address: "/product/front-desk",
      },
      {
        name: "Enrolment and people",
        address: "/product/enrolment",
      },
      {
        name: "Guardian safety",
        address: "/safety",
      },
      {
        name: "Staff and workforce",
        address: "/product/staff",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Staff and roles",
        id: "staff-and-roles",
      },
      {
        label: "Credentials and verification",
        id: "credentials-and-verification",
      },
      {
        label: "Official photos",
        id: "official-photos",
      },
      {
        label: "Tasks and checklists",
        id: "tasks-and-checklists",
      },
      {
        label: "Rota",
        id: "rota",
      },
      {
        label: "Inventory",
        id: "inventory",
      },
    ],
    active: "Product",
    help: "academorix/people/staff-and-credentials",
    brief: "Roles, credentials, photos",
  },
  {
    board: "LandModulePayments",
    address: "/product/payments",
    name: "Pay",
    lockup: "pay",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Fees and plans",
        id: "fees-and-plans",
      },
      {
        label: "Family billing",
        id: "family-billing",
      },
      {
        label: "Invoices and wallet",
        id: "invoices-and-wallet",
      },
      {
        label: "Refunds and payouts",
        id: "refunds-and-payouts",
      },
    ],
    active: "Product",
    help: "pay/taking-payments/taking-payments",
    brief: "Memberships and invoices",
  },
  {
    board: "LandModuleFinance",
    address: "/product/finance",
    name: "Finance",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Expenses",
        id: "expenses",
      },
      {
        label: "Payroll and WPS",
        id: "payroll-and-wps",
      },
      {
        label: "Budgets",
        id: "budgets",
      },
      {
        label: "Accounting sync",
        id: "accounting-sync",
      },
    ],
    active: "Product",
    brief: "Payroll, WPS file, expenses",
  },
  {
    board: "LandModuleMessaging",
    address: "/product/messaging",
    name: "Messages and community",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Messages",
        id: "messages",
      },
      {
        label: "Announcements",
        id: "announcements",
      },
      {
        label: "Community",
        id: "community",
      },
      {
        label: "Stories",
        id: "stories",
      },
      {
        label: "Safeguarding rules",
        id: "safeguarding-rules",
      },
    ],
    active: "Product",
    brief: "Guardians copied on threads",
  },
  {
    board: "LandModuleWebsites",
    address: "/product/websites",
    name: "Sites",
    lockup: "sites",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Editor",
        id: "editor",
      },
      {
        label: "Templates",
        id: "templates",
      },
      {
        label: "Forms and booking",
        id: "forms-and-booking",
      },
      {
        label: "Widgets",
        id: "widgets",
      },
      {
        label: "Domain",
        id: "domain",
      },
    ],
    active: "Product",
    brief: "A free site for your academy",
  },
  {
    board: "LandModuleMarketing",
    address: "/product/marketing",
    name: "Marketing",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Campaigns",
        id: "campaigns",
      },
      {
        label: "Audiences and consent",
        id: "audiences-and-consent",
      },
      // No "Social" topic (ACA-2970): Marketing does not post to social channels.
      {
        label: "Ads",
        id: "ads",
      },
      {
        label: "Website analytics",
        id: "website-analytics",
      },
    ],
    active: "Product",
    brief: "Campaigns, with consent",
  },
  {
    board: "LandModuleReports",
    address: "/product/reports",
    name: "Reports and dashboards",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Dashboards by role",
        id: "dashboards-by-role",
      },
      {
        label: "Reports",
        id: "reports",
      },
      {
        label: "Exports",
        id: "exports",
      },
    ],
    active: "Product",
    brief: "Dashboards for every role",
  },
  {
    board: "LandModuleCoaching",
    address: "/product/coaching",
    name: "Coaching and player cards",
    type: "capability",
    group: "coaching-and-the-app",
    groupLabel: "Coaching and the app",
    siblings: [
      {
        name: "Coaching and player cards",
        address: "/product/coaching",
      },
      {
        name: "Studio",
        address: "/product/coach-studio",
      },
      {
        name: "The Academorix app",
        address: "/product/app",
      },
      {
        name: "Academorix AI",
        address: "/ai",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Development",
        id: "development",
      },
      {
        label: "Assessments",
        id: "assessments",
      },
      {
        label: "Gradings and belts",
        id: "gradings-and-belts",
      },
      {
        label: "Awards and certificates",
        id: "awards-and-certificates",
      },
      {
        label: "Player card",
        id: "player-card",
      },
    ],
    active: "Product",
    brief: "Assessments and cards",
  },
  {
    board: "LandCoachStudioLayers",
    address: "/product/coach-studio",
    name: "Studio",
    lockup: "studio",
    type: "bespoke",
    group: "coaching-and-the-app",
    groupLabel: "Coaching and the app",
    siblings: [
      {
        name: "Coaching and player cards",
        address: "/product/coaching",
      },
      {
        name: "Studio",
        address: "/product/coach-studio",
      },
      {
        name: "The Academorix app",
        address: "/product/app",
      },
      {
        name: "Academorix AI",
        address: "/ai",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Layers",
        id: "layers",
      },
      {
        label: "Session plans",
        id: "session-plans",
      },
      {
        label: "Live on the touchline",
        id: "live-on-the-pitch",
      },
      {
        label: "AI drafts",
        id: "ai-drafts",
      },
      {
        label: "By sport",
        id: "by-sport",
      },
    ],
    active: "Product",
    brief: "Drills and session plans",
  },
  {
    board: "LandModuleApp",
    address: "/product/app",
    name: "The Academorix app",
    type: "bespoke",
    group: "coaching-and-the-app",
    groupLabel: "Coaching and the app",
    siblings: [
      {
        name: "Coaching and player cards",
        address: "/product/coaching",
      },
      {
        name: "Studio",
        address: "/product/coach-studio",
      },
      {
        name: "The Academorix app",
        address: "/product/app",
      },
      {
        name: "Academorix AI",
        address: "/ai",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Families",
        id: "families",
      },
      {
        label: "Coaches",
        id: "coaches",
      },
      {
        label: "Staff mode",
        id: "staff-mode",
      },
      {
        label: "Athletes",
        id: "athletes",
      },
      {
        label: "Download",
        id: "download",
      },
    ],
    active: "Product",
    help: "app/get-the-app/getting-the-app",
    brief: "Families, coaches, staff",
  },
  {
    board: "LandAIPage",
    address: "/ai",
    name: "Academorix AI",
    type: "bespoke",
    group: "coaching-and-the-app",
    groupLabel: "Coaching and the app",
    siblings: [
      {
        name: "Coaching and player cards",
        address: "/product/coaching",
      },
      {
        name: "Studio",
        address: "/product/coach-studio",
      },
      {
        name: "The Academorix app",
        address: "/product/app",
      },
      {
        name: "Academorix AI",
        address: "/ai",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      // The journey's six chapters (src/components/land/sections/ai/scroll-journey.tsx): one topic each,
      // in the order of the scroll, so the bar lights the chapter on the pinned stage and never
      // leaves "Sidekick" lit through chapters three to six.
      {
        label: "How it works",
        id: "how-it-works",
      },
      {
        label: "Sidekick",
        id: "sidekick",
      },
      {
        label: "Agents",
        id: "agents",
      },
      {
        label: "Vision",
        id: "vision",
      },
      {
        label: "Controls",
        id: "controls",
      },
      {
        label: "Safety",
        id: "safety",
      },
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the office",
        id: "for-the-office",
      },
      {
        label: "Credits",
        id: "credits",
      },
      // The consent section (id kept): chapter six already says "Safety", so this one says what it is.
      {
        label: "Consent",
        id: "safety-and-privacy",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Product",
    help: "start/privacy/ai",
    brief: "Answers with their sources",
  },
  {
    board: "LandModuleBranches",
    address: "/product/branches",
    name: "Branches",
    type: "capability",
    group: "platform-and-scale",
    groupLabel: "Platform and scale",
    siblings: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Scopes",
        id: "scopes",
      },
      {
        label: "Per-branch settings",
        id: "per-branch-settings",
      },
      {
        label: "Roll-ups",
        id: "roll-ups",
      },
      {
        label: "Enterprise",
        href: "/enterprise",
        external: true,
      },
    ],
    active: "Product",
    help: "academorix/set-up/structure",
    brief: "Every site side by side",
  },
  {
    board: "LandEnterprise",
    address: "/enterprise",
    name: "Enterprise",
    type: "bespoke",
    group: "platform-and-scale",
    groupLabel: "Platform and scale",
    siblings: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Organizations",
        id: "organizations",
      },
      {
        label: "Security",
        id: "security",
      },
      {
        label: "Data residency",
        id: "data-residency",
      },
      {
        label: "Talk to us",
        id: "talk-to-us",
      },
    ],
    active: "Product",
    brief: "Academy groups, federations",
    headerCta: {
      label: "Talk to us",
      href: "#talk-to-us",
    },
    pbarCta: {
      label: "Talk to us",
      href: "#talk-to-us",
    },
  },
  {
    board: "LandModuleApps",
    address: "/product/apps",
    name: "Apps and integrations",
    type: "capability",
    group: "platform-and-scale",
    groupLabel: "Platform and scale",
    siblings: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    // ACA-2608: the page is a short overview (board AppsStoreLanding); the add-on prices and the
    // developer API live on their own pages now, so those topics link there.
    topics: [
      {
        label: "Marketplace",
        id: "marketplace",
      },
      {
        label: "Add-ons",
        href: "/pricing/add-ons",
        external: true,
      },
      {
        label: "Integrations",
        href: "/integrations",
        external: true,
      },
      {
        label: "Developer API",
        href: "/pricing/add-ons/developer-api",
        external: true,
      },
    ],
    active: "Product",
    brief: "Connect the tools you use",
  },
  {
    board: "LandWhiteLabel",
    address: "/white-label",
    name: "Branding and white label",
    type: "capability",
    group: "platform-and-scale",
    groupLabel: "Platform and scale",
    siblings: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Academy look",
        id: "academy-look",
      },
      {
        label: "Brand kit",
        id: "brand-kit",
      },
      {
        label: "White label",
        id: "white-label",
      },
      {
        label: "Own email sender",
        id: "own-email-sender",
      },
    ],
    active: "Product",
    help: "academorix/settings-and-roles/settings",
    brief: "Your crest, colours, domain",
    topicsProposed: true,
  },
  {
    board: "LandModuleSetup",
    address: "/product/setup",
    name: "Set up and switch",
    type: "capability",
    group: "platform-and-scale",
    groupLabel: "Platform and scale",
    siblings: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Import",
        id: "import",
      },
      {
        label: "Practice academy",
        id: "practice-academy",
      },
      {
        label: "Go live",
        id: "go-live",
      },
      {
        label: "Guided onboarding",
        id: "guided-onboarding",
      },
    ],
    active: "Product",
    help: "start/choose-your-role/owner",
    brief: "Import, practise, go live",
    topicsProposed: true,
  },
  {
    board: "LandDataResidency",
    address: "/trust/data-residency",
    name: "Data residency",
    type: "capability",
    group: "platform-and-scale",
    groupLabel: "Platform and scale",
    siblings: [
      {
        name: "Branches",
        address: "/product/branches",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Apps and integrations",
        address: "/product/apps",
      },
      {
        name: "Branding and white label",
        address: "/white-label",
      },
      {
        name: "Set up and switch",
        address: "/product/setup",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Where it lives",
        id: "where-it-lives",
      },
      {
        label: "Regions",
        id: "regions",
      },
      {
        label: "Who can see it",
        id: "who-can-see-it",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Product",
    brief: `Your data, stored ${DL_EN.short}`,
    topicsProposed: true,
  },
  {
    board: "LandOversight",
    address: "/oversight",
    name: "Academorix Oversight",
    type: "bespoke",
    group: "authorities",
    groupLabel: "For authorities",
    siblings: [
      {
        name: "Academorix Oversight",
        address: "/oversight",
      },
      {
        name: "Enterprise",
        address: "/enterprise",
      },
      {
        name: "Security",
        address: "/security",
      },
      {
        name: "Data residency",
        address: "/trust/data-residency",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "The wall",
        id: "the-wall",
      },
      {
        label: "Inspections",
        id: "inspections",
      },
      {
        label: "Cases",
        id: "cases",
      },
      {
        label: "For academies",
        id: "for-academies",
      },
      {
        label: "Request a briefing",
        id: "request-a-briefing",
      },
    ],
    active: "Solutions",
    brief: "Licences, standards and inspections",
    status: "Beta · by invitation",
    headerCta: {
      label: "Request a briefing",
      href: "#request-a-briefing",
    },
    pbarCta: {
      label: "Request a briefing",
      href: "#request-a-briefing",
    },
    lockup: "oversight",
  },
  {
    board: "LandSportFootball",
    address: "/sports/football",
    name: "Football",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSport",
    address: "/sports/swimming",
    name: "Swimming",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportMartialArts",
    address: "/sports/karate",
    name: "Karate and martial arts",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportVolleyball",
    address: "/sports/volleyball",
    name: "Volleyball",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportHandball",
    address: "/sports/handball",
    name: "Handball",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportNew",
    address: "/sports/padel",
    name: "Padel",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSolutions",
    address: "/solutions/academy-owners",
    name: "Academy owners",
    type: "role",
    group: "roles",
    groupLabel: "By role",
    siblings: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Your day",
        id: "your-day",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "On your phone",
        id: "on-your-phone",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
  },
  {
    board: "LandRoleCoach",
    address: "/solutions/coaches",
    name: "Coaches",
    type: "role",
    group: "roles",
    groupLabel: "By role",
    siblings: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Your day",
        id: "your-day",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "On your phone",
        id: "on-your-phone",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
  },
  {
    board: "LandRoleFrontDesk",
    address: "/solutions/front-desk",
    name: "Front desk",
    type: "role",
    group: "roles",
    groupLabel: "By role",
    siblings: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Your day",
        id: "your-day",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "On your phone",
        id: "on-your-phone",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
  },
  {
    board: "LandRoleMedical",
    address: "/solutions/medical-staff",
    name: "Medical staff",
    type: "role",
    group: "roles",
    groupLabel: "By role",
    siblings: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Your day",
        id: "your-day",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "On your phone",
        id: "on-your-phone",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
  },
  {
    board: "LandRoleFamilies",
    address: "/solutions/families",
    name: "Families",
    type: "role",
    group: "roles",
    groupLabel: "By role",
    siblings: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Your day",
        id: "your-day",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "On your phone",
        id: "on-your-phone",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
  },
  {
    board: "LandRoleAthletes",
    address: "/solutions/athletes",
    name: "Athletes",
    type: "role",
    group: "roles",
    groupLabel: "By role",
    siblings: [
      {
        name: "Academy owners",
        address: "/solutions/academy-owners",
      },
      {
        name: "Coaches",
        address: "/solutions/coaches",
      },
      {
        name: "Front desk",
        address: "/solutions/front-desk",
      },
      {
        name: "Medical staff",
        address: "/solutions/medical-staff",
      },
      {
        name: "Families",
        address: "/solutions/families",
      },
      {
        name: "Athletes",
        address: "/solutions/athletes",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Your day",
        id: "your-day",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "On your phone",
        id: "on-your-phone",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
  },
  {
    board: "LandOrgSchools",
    address: "/solutions/schools",
    name: "Schools",
    type: "organisation",
    group: "organisations",
    groupLabel: "By organisation",
    siblings: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Why it fits",
        id: "why-it-fits",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "Getting started",
        id: "getting-started",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
    topicsProposed: true,
  },
  {
    board: "LandOrgSchools",
    address: "/solutions/sports-academies",
    name: "Sports academies",
    type: "organisation",
    group: "organisations",
    groupLabel: "By organisation",
    siblings: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Why it fits",
        id: "why-it-fits",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "Getting started",
        id: "getting-started",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
    topicsProposed: true,
  },
  {
    board: "LandOrgSchools",
    address: "/solutions/clubs",
    name: "Clubs",
    type: "organisation",
    group: "organisations",
    groupLabel: "By organisation",
    siblings: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Why it fits",
        id: "why-it-fits",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "Getting started",
        id: "getting-started",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
    topicsProposed: true,
  },
  {
    board: "LandOrgSchools",
    address: "/solutions/swim-schools",
    name: "Swim schools",
    type: "organisation",
    group: "organisations",
    groupLabel: "By organisation",
    siblings: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Why it fits",
        id: "why-it-fits",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "Getting started",
        id: "getting-started",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
    topicsProposed: true,
  },
  {
    board: "LandOrgSchools",
    address: "/solutions/multi-sport-centres",
    name: "Multi-sport centres",
    type: "organisation",
    group: "organisations",
    groupLabel: "By organisation",
    siblings: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Why it fits",
        id: "why-it-fits",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "Getting started",
        id: "getting-started",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
    topicsProposed: true,
  },
  {
    board: "LandOrgSchools",
    address: "/solutions/gyms-and-activity-centres",
    name: "Gyms and activity centres",
    type: "organisation",
    group: "organisations",
    groupLabel: "By organisation",
    siblings: [
      {
        name: "Sports academies",
        address: "/solutions/sports-academies",
      },
      {
        name: "Clubs",
        address: "/solutions/clubs",
      },
      {
        name: "Schools",
        address: "/solutions/schools",
      },
      {
        name: "Swim schools",
        address: "/solutions/swim-schools",
      },
      {
        name: "Multi-sport centres",
        address: "/solutions/multi-sport-centres",
      },
      {
        name: "Gyms and activity centres",
        address: "/solutions/gyms-and-activity-centres",
      },
      {
        name: "Academy groups and federations",
        address: "/enterprise",
      },
    ],
    seeAll: {
      name: "All solutions",
      address: "/solutions",
    },
    topics: [
      {
        label: "Why it fits",
        id: "why-it-fits",
      },
      {
        label: "What you use",
        id: "what-you-use",
      },
      {
        label: "Getting started",
        id: "getting-started",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Solutions",
    topicsProposed: true,
  },
  {
    board: "LandPricing",
    address: "/pricing",
    name: "Pricing",
    type: "bespoke",
    group: "pricing",
    groupLabel: "Pricing",
    siblings: [
      {
        name: "Pricing",
        address: "/pricing",
      },
      {
        name: "Add-ons",
        address: "/pricing/add-ons",
      },
      {
        name: "Founding academies",
        address: "/founding",
      },
    ],
    seeAll: {
      name: "Compare plans",
      address: "/pricing",
    },
    topics: [
      {
        label: "Plans",
        id: "plans",
      },
      {
        label: "Add-ons",
        id: "add-ons",
      },
      {
        label: "Currencies",
        id: "currencies",
      },
      {
        label: "Founding offer",
        id: "founding-offer",
      },
      {
        label: "Questions",
        id: "questions",
      },
    ],
    active: "Pricing",
  },
  {
    board: "LandResources",
    address: "/resources",
    name: "Resources",
    type: "resources",
    group: "resources",
    groupLabel: "Resources",
    siblings: [
      {
        name: "Resources",
        address: "/resources",
      },
      {
        name: "Blog",
        address: "/resources?type=articles",
      },
      {
        name: "Guides and playbooks",
        address: "/resources?type=playbooks",
      },
      {
        name: "Templates",
        address: "/resources?type=templates",
      },
      {
        name: "What's new",
        address: "/resources/changelog",
      },
      {
        name: "Help centre",
        address: "https://help.academorix.com",
      },
      {
        name: "System status",
        address: "/status",
      },
    ],
    seeAll: {
      name: "All resources",
      address: "/resources",
    },
    topics: [
      {
        label: "Articles",
        id: "articles",
      },
      {
        label: "Playbooks",
        id: "playbooks",
      },
      {
        label: "Templates",
        id: "templates",
      },
      {
        label: "What's new",
        id: "whats-new",
      },
    ],
    active: "Resources",
    help: "",
  },
  {
    board: "LandSportTennis",
    address: "/sports/tennis",
    name: "Tennis",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportBasketball",
    address: "/sports/basketball",
    name: "Basketball",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportAthletics",
    address: "/sports/athletics",
    name: "Athletics",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandSportGymnastics",
    address: "/sports/gymnastics",
    name: "Gymnastics",
    type: "sport",
    group: "sports",
    groupLabel: "Sports",
    siblings: [
      {
        name: "Football",
        address: "/sports/football",
      },
      {
        name: "Swimming",
        address: "/sports/swimming",
      },
      {
        name: "Tennis",
        address: "/sports/tennis",
      },
      {
        name: "Basketball",
        address: "/sports/basketball",
      },
      {
        name: "Karate and martial arts",
        address: "/sports/karate",
      },
      {
        name: "Volleyball",
        address: "/sports/volleyball",
      },
      {
        name: "Handball",
        address: "/sports/handball",
      },
      {
        name: "Padel",
        address: "/sports/padel",
      },
      {
        name: "Athletics",
        address: "/sports/athletics",
      },
      {
        name: "Gymnastics",
        address: "/sports/gymnastics",
      },
      {
        name: "Any other sport",
        address: "/sports#your-sport",
      },
    ],
    seeAll: {
      name: "All sports",
      address: "/sports",
    },
    topics: [
      {
        label: "For coaches",
        id: "for-coaches",
      },
      {
        label: "For the academy",
        id: "for-the-academy",
      },
      {
        label: "For families",
        id: "for-families",
      },
      {
        label: "For athletes",
        id: "for-athletes",
      },
      {
        label: "Coach Studio",
        id: "coach-studio",
      },
      {
        label: "AI and analysis",
        id: "ai-and-analysis",
      },
    ],
    active: "Sports",
  },
  {
    board: "LandModuleShop",
    address: "/product/shop",
    name: "Shop",
    lockup: "shop",
    type: "capability",
    group: "money-and-growth",
    groupLabel: "Money and growth",
    siblings: [
      {
        name: "Pay",
        address: "/product/payments",
      },
      {
        name: "Finance",
        address: "/product/finance",
      },
      {
        name: "Messages and community",
        address: "/product/messaging",
      },
      {
        name: "Sites",
        address: "/product/websites",
      },
      {
        name: "Marketing",
        address: "/product/marketing",
      },
      {
        name: "Reports and dashboards",
        address: "/product/reports",
      },
      {
        name: "Shop",
        address: "/product/shop",
      },
    ],
    seeAll: {
      name: "Platform overview",
      address: "/product",
    },
    topics: [
      {
        label: "Catalogue",
        id: "catalogue",
      },
      {
        label: "Prices and collections",
        id: "prices-and-collections",
      },
      {
        label: "Stock",
        id: "stock",
      },
      {
        label: "Orders and pick-up",
        id: "orders-and-pick-up",
      },
      {
        label: "Kit order windows",
        id: "kit-order-windows",
      },
      {
        label: "In the app and on your site",
        id: "in-the-app-and-on-your-site",
      },
    ],
    active: "Product",
    brief:
      "Sell kit and equipment in the app, on your website and at the desk, from one catalogue and one stock.",
  },
];

/**
 * Product pages of an add-on: the price book's status is the one source of their Coming chip, their
 * brief and their action (CTO 2 Dec, ACA-3144; owner landing claims 29 Nov). While the price book has
 * the add-on Coming, the page and every sibling link to it carry the Coming chip, the brief says so,
 * and the bar's action is the add-on page's "Tell me when it is ready" (no "Book a demo").
 */
const COMING_ADD_ON_PAGES: Readonly<
  Record<string, { addOn: AddOnId; brief: string; page: string }>
> = {
  "/product/shop": {
    addOn: "shop",
    brief:
      "Coming: kit and equipment in the app, on your website and at the desk, from one catalogue and one stock.",
    page: "/pricing/add-ons/shop",
  },
};

const comingPage = (address: string) => {
  const c = COMING_ADD_ON_PAGES[address];
  return c && isAddOnComing(c.addOn) ? c : null;
};

export const PRODUCT_BAR_PAGES: readonly ProductBarPage[] = PAGES.map((page) => {
  const siblings = page.siblings.map((s) => (comingPage(s.address) ? { ...s, coming: true } : s));
  const c = comingPage(page.address);
  if (!c) return { ...page, siblings };
  const notify: ProductBarAction = { label: "Tell me when it is ready", href: c.page };
  return { ...page, siblings, coming: true, brief: c.brief, headerCta: notify, pbarCta: notify };
});

const BY_ADDRESS = new Map(PRODUCT_BAR_PAGES.map((page) => [page.address, page]));

/** The product bar of the page at `path` (a path without the locale prefix), if it has one. */
export function productBarFor(path: string): ProductBarPage | undefined {
  const clean = path.split(/[?#]/)[0]?.replace(/\/+$/, "") || "/";
  return BY_ADDRESS.get(clean);
}

/** Previous and next in the page's sibling group (wrapping round), for the end-of-page cards. */
export function siblingsAround(path: string):
  | {
      group: string;
      prev: ProductBarLink & { brief?: string };
      next: ProductBarLink & { brief?: string };
      all: ProductBarLink;
    }
  | undefined {
  const page = productBarFor(path);
  if (!page) return undefined;
  const list = page.siblings;
  const i = list.findIndex((s) => s.address === page.address);
  if (i < 0 || list.length < 2) return undefined;
  const at = (n: number) => {
    const s = list[(n + list.length) % list.length]!;
    return { ...s, brief: BY_ADDRESS.get(s.address)?.brief };
  };
  return { group: page.groupLabel, prev: at(i - 1), next: at(i + 1), all: page.seeAll };
}

/* ------------------------------------------------------------------------------------------------
 * The same lookups on the navigation document's copy (`NavigationDoc.productBar`): translated and
 * with locale-prefixed `href`s, as the shell and the pages read it through `getNavigation(locale)`.
 * ---------------------------------------------------------------------------------------------- */

/**
 * The entry of the page at `pathname` (with its locale prefix, as `usePathname()` gives it) in a
 * list of `{ href }` entries. Every page under `/resources/` (an index, an article, the changelog)
 * takes the Resources entry, so it keeps its bar and its lit menu.
 */
export function pageAt<T extends { href: string }>(
  list: readonly T[] | undefined,
  pathname: string,
): T | undefined {
  if (!list?.length) return undefined;
  const bare = pathname.split(/[?#]/)[0]?.replace(/(.)\/+$/, "$1") || "/";
  // While a page renders on the server `usePathname()` answers the rewritten `/en/…` form; the
  // browser has `/…`. Both must find the same bar, or the server HTML has none and hydration fails.
  const clean = /^\/en(\/|$)/.test(bare) ? stripLocale(bare) : bare;
  const own = list.find((b) => b.href === clean);
  if (own) return own;
  if (stripLocale(clean).startsWith("/resources/")) {
    return list.find((b) => stripLocale(b.href) === "/resources");
  }
  return undefined;
}

/** The bar of the page at `pathname` (with its locale prefix, as `usePathname()` gives it). */
export function barOf(bars: readonly NavProductBar[] | undefined, pathname: string) {
  return pageAt(bars, pathname);
}

/** Previous and next sibling (wrapping round) and the group's See all, for the end-of-page cards. */
export function prevNextOf(bars: readonly NavProductBar[] | undefined, pathname: string) {
  const page = barOf(bars, pathname);
  if (!page) return undefined;
  const list = page.siblings;
  const i = list.findIndex((s) => s.href === page.href);
  if (i < 0 || list.length < 2) return undefined;
  const at = (n: number) => {
    const s = list[(n + list.length) % list.length]!;
    return { name: s.name, href: s.href, brief: s.brief ?? barOf(bars, s.href)?.brief };
  };
  return {
    group: page.exploreLabel ?? page.groupLabel,
    prev: at(i - 1),
    next: at(i + 1),
    all: page.seeAll,
  };
}
