/**
 * `siteSettings.navigation`: the one content model for the header's menus, the phone menu and the
 * footer (boards LandNavMega, LandNavMegaPhone, LandFooterMega, LandOversightIdentity; the kit of
 * canvas-v21-4). Menus and footer follow CONTENT-MAP.md section (d) and LandNavMega (15 Nov, late):
 * the top level is Product · Solutions · Sports · Pricing · Resources; AI sits in the Product menu and
 * Company in the footer; on the right the language, Sign in and the one lime action.
 *
 * Owner rules of 15 Nov: no case studies or webinars, the Help Centre is the separate docs app (an
 * outside link), System status carries Coming, Oversight is "Beta · by invitation" (the footer's
 * short chip says "Beta"), Shop carries Coming, no figures.
 * Left out until their page exists: `/pricing/add-ons`, `/status` (the status host is linked
 * instead), `/sports/other` (its anchor on /sports is linked).
 */
import {
  CONSOLE_HOME_HREF,
  DEMO_HREF,
  DOWNLOAD_HREF,
  SIGN_IN_CONTENT_HREF,
  START_TRIAL_HREF,
  STATUS_URL,
} from "../site";
import { PRODUCT_BAR_DEFAULTS, PRODUCT_BAR_PAGES, type ProductBarPage } from "../product-bar";
import { COLLECTIONS, HELP_CENTRE_URL, hubHref, itemsOf } from "./collections";
import { LOCAL_LIBRARY } from "./library";
import type { LibraryDoc, NavItem, NavProductBar, NavigationDoc } from "./schema";

/* ------------------------------------------------------------------------- Product menu */

const RUN_THE_DAY: NavItem[] = [
  {
    title: "Schedule and attendance",
    description: "Timetables and registers",
    href: "/product/schedule",
    glyph: "calendar",
  },
  {
    title: "Front desk",
    description: "Check-in, visitors and till",
    href: "/product/front-desk",
    glyph: "console",
  },
  {
    title: "Enrolment and people",
    description: "Leads, trials, registration",
    href: "/product/enrolment",
    glyph: "file",
  },
  {
    title: "Guardian safety",
    description: "Pickup codes, medical cards",
    href: "/safety",
    glyph: "shield",
  },
  {
    title: "Staff and workforce",
    description: "Roles, credentials, photos",
    href: "/product/staff",
    glyph: "persons",
  },
];

const MONEY_AND_GROWTH: NavItem[] = [
  {
    title: "Academorix Pay",
    description: "Memberships and invoices",
    href: "/product/payments",
    glyph: "card",
  },
  {
    title: "Finance",
    description: "Payroll, WPS file, expenses",
    href: "/product/finance",
    glyph: "chart",
  },
  {
    title: "Messages and community",
    description: "Guardians copied on threads",
    href: "/product/messaging",
    glyph: "comments",
  },
  {
    title: "Academy websites",
    description: "A free site for your academy",
    href: "/product/websites",
    glyph: "globe",
  },
  {
    title: "Marketing",
    description: "Campaigns, with consent",
    href: "/product/marketing",
    glyph: "megaphone",
  },
  {
    title: "Reports and dashboards",
    description: "Dashboards for every role",
    href: "/product/reports",
    glyph: "chartLine",
  },
  {
    title: "Shop",
    description: "Kit and equipment, one stock",
    href: "/product/shop",
    glyph: "receipt",
    badge: "Coming",
  },
];

const COACHING_AND_THE_APP: NavItem[] = [
  {
    title: "Coaching and player cards",
    description: "Assessments and cards",
    href: "/product/coaching",
    glyph: "medal",
  },
  {
    title: "Coach Studio",
    description: "Drills and session plans",
    href: "/product/coach-studio",
    glyph: "target",
  },
  {
    title: "The Academorix app",
    description: "Families, coaches, staff",
    href: "/product/app",
    glyph: "phone",
  },
  // The AI item is drawn with the Academorix AI mark (the menu link of `/ai`).
  { title: "Academorix AI", description: "Answers with their sources", href: "/ai" },
];

const PLATFORM_AND_SCALE: NavItem[] = [
  {
    title: "Branches",
    description: "Every site side by side",
    href: "/product/branches",
    glyph: "branches",
  },
  {
    title: "Enterprise",
    description: "Academy groups, federations",
    href: "/enterprise",
    glyph: "briefcase",
  },
  {
    title: "Apps and integrations",
    description: "Connect the tools you use",
    href: "/product/apps",
    glyph: "layers",
  },
  {
    title: "Branding and white label",
    description: "Your crest, colours, domain",
    href: "/white-label",
    glyph: "tag",
  },
  {
    title: "Set up and switch",
    description: "Import, practise, go live",
    href: "/product/setup",
    glyph: "rocket",
  },
  {
    title: "Data residency",
    description: "Your data kept in the UAE",
    href: "/trust/data-residency",
    glyph: "pin",
  },
];

/* ----------------------------------------------------------------------- Solutions menu */

const ROLES: NavItem[] = [
  { title: "Academy owners", href: "/solutions/academy-owners" },
  { title: "Coaches", href: "/solutions/coaches" },
  { title: "Front desk", href: "/solutions/front-desk" },
  { title: "Medical staff", href: "/solutions/medical-staff" },
  { title: "Families", href: "/solutions/families" },
  { title: "Athletes", href: "/solutions/athletes" },
];

const ORGANISATIONS: NavItem[] = [
  { title: "Sports academies", href: "/solutions/sports-academies" },
  { title: "Clubs", href: "/solutions/clubs" },
  { title: "Schools", href: "/solutions/schools" },
  { title: "Swim schools", href: "/solutions/swim-schools" },
  { title: "Multi-sport centres", href: "/solutions/multi-sport-centres" },
  { title: "Gyms and activity centres", href: "/solutions/gyms-and-activity-centres" },
  { title: "Academy groups and federations", href: "/enterprise" },
];

/** The ten sports built in (CONTENT-MAP section d), then any other sport. */
const SPORTS: NavItem[] = [
  { title: "Football", href: "/sports/football" },
  { title: "Swimming", href: "/sports/swimming" },
  { title: "Tennis", href: "/sports/tennis" },
  { title: "Basketball", href: "/sports/basketball" },
  { title: "Karate and martial arts", href: "/sports/karate" },
  { title: "Volleyball", href: "/sports/volleyball" },
  { title: "Handball", href: "/sports/handball" },
  { title: "Padel", href: "/sports/padel" },
  { title: "Athletics", href: "/sports/athletics" },
  { title: "Gymnastics", href: "/sports/gymnastics" },
  { title: "Any other sport", href: "/sports#any-sport" },
];

/** Academorix Oversight: drawn with its own lockup and the "Beta · by invitation" chip. */
const OVERSIGHT_ITEM: NavItem = {
  title: "Academorix Oversight",
  description: "Licences, standards and inspections",
  href: "/oversight",
  badge: "Beta · by invitation",
};

/* ----------------------------------------------------------------------- Resources menu */

/**
 * Where a library type is listed, decided from the snapshot's items when the site is built
 * (PAGE-TYPES section 6, `hubMode` in ./collections): its own index from six items, else its shelf
 * on /resources.
 */
const listed = (collection: Parameters<typeof hubHref>[0]) => {
  const docs = LOCAL_LIBRARY[COLLECTIONS[collection].type].en as readonly LibraryDoc[];
  return hubHref(collection, itemsOf(collection, docs).length);
};

const RESOURCES: NavItem[] = [
  {
    title: "Blog",
    description: "Notes from academies and our team",
    href: listed("blog"),
    glyph: "book",
  },
  {
    title: "Guides and playbooks",
    description: "How to run a term, step by step",
    href: listed("guides"),
    glyph: "checklist",
  },
  {
    title: "Templates",
    description: "Forms, letters and timetables",
    href: listed("templates"),
    glyph: "file",
  },
  {
    title: "Help centre",
    description: "Answers for staff and families",
    // The Help Centre app (apps/docs): an outside link.
    href: HELP_CENTRE_URL,
    glyph: "comments",
  },
  {
    title: "What's new",
    description: "The changelog, every release",
    href: listed("changelog"),
    glyph: "bell",
  },
  {
    title: "System status",
    description: "Is it down or is it me",
    href: STATUS_URL,
    glyph: "pulse",
    badge: "Coming",
  },
];

/* ------------------------------------------------------------------------- Company menu */

const COMPANY: NavItem[] = [
  { title: "About", href: "/about" },
  { title: "Careers", href: "/careers" },
  { title: "Contact", href: "/contact" },
  { title: "Press kit", href: "/press" },
  { title: "Founding academies", href: "/founding" },
];

const TRUST: NavItem[] = [
  { title: "Trust centre", href: "/trust" },
  { title: "Data residency", href: "/trust/data-residency" },
  { title: "Security", href: "/security" },
  { title: "Guardian safety", href: "/safety" },
  { title: "System status", href: STATUS_URL, badge: "Coming" },
  { title: "Legal", href: "/legal" },
];

/** Platform-and-scale pages the footer lists under Scale instead of Product. */
const SCALE_HREFS: ReadonlySet<string> = new Set([
  "/product/branches",
  "/enterprise",
  "/trust/data-residency",
]);

/** The header menu each product-bar page lights (the kit's menu names). */
const BAR_MENU: Record<string, string> = {
  Product: "product",
  Solutions: "solutions",
  Sports: "sports",
  Pricing: "pricing",
  Resources: "resources",
};

/** A product-bar entry in the navigation document's shape (`href` keys, so they are localised). */
function bar(p: ProductBarPage): NavProductBar {
  return {
    href: p.address,
    name: p.name,
    group: p.group,
    groupLabel: p.groupLabel,
    siblings: p.siblings.map((s) => ({ name: s.name, href: s.address, coming: s.coming })),
    seeAll: { name: p.seeAll.name, href: p.seeAll.address },
    topics: p.topics.map((t) => ({ ...t })),
    menu: BAR_MENU[p.active] ?? "product",
    help:
      p.help === undefined
        ? undefined
        : { href: p.help ? `${HELP_CENTRE_URL}/${p.help}` : HELP_CENTRE_URL },
    brief: p.brief,
    status: p.status,
    coming: p.coming,
    dark: p.dark,
    topicsProposed: p.topicsProposed,
    headerCta: p.headerCta,
    barCta: p.pbarCta ?? { label: PRODUCT_BAR_DEFAULTS.cta.label, href: DEMO_HREF },
    lockup: p.lockup,
  };
}

/** Footer-safe copy of an item list (title + href, with its badge). */
const links = (items: NavItem[]) => items.map(({ title, href, badge }) => ({ title, href, badge }));

export const NAVIGATION: NavigationDoc = {
  _type: "navigation",
  _id: "navigation",
  ctas: {
    demo: { label: "Book a demo", href: DEMO_HREF },
    signIn: { label: "Sign in", href: SIGN_IN_CONTENT_HREF },
    startTrial: { label: "Start 15-day free trial", href: START_TRIAL_HREF },
    dashboard: { label: "Open dashboard", href: CONSOLE_HOME_HREF },
  },
  footerLinks: [
    { label: "Book a demo", href: DEMO_HREF },
    { label: "Talk to sales", href: "/contact" },
    { label: "See pricing", href: "/pricing" },
  ],
  menus: [
    {
      key: "product",
      title: "Product",
      groups: [
        { key: "run-the-day", title: "Run the day", layout: "list", items: RUN_THE_DAY },
        {
          key: "money-and-growth",
          title: "Money and growth",
          layout: "list",
          items: MONEY_AND_GROWTH,
        },
        {
          key: "coaching-and-the-app",
          title: "Coaching and the app",
          layout: "list",
          items: COACHING_AND_THE_APP,
        },
        {
          key: "platform-and-scale",
          title: "Platform and scale",
          layout: "list",
          items: PLATFORM_AND_SCALE,
        },
      ],
      feature: {
        title: "Coach Studio",
        badge: "Module",
        body: "Draw drills on your sport's own surface, plan the session and share it to the touchline.",
        link: { label: "Explore Coach Studio", href: "/product/coach-studio" },
        photo: "img-004",
        seconds: 12,
      },
      foot: [
        { label: "See the platform overview", href: "/product", glyph: "layers" },
        { label: "What's new", href: listed("changelog"), glyph: "bell", latest: "changelog" },
        { label: "Your data stays in the UAE", href: "/trust/data-residency", glyph: "lock" },
      ],
      // The second product, on its own night band under the columns (LandOversightIdentity a).
      banners: [
        {
          key: "oversight",
          visual: "oversight",
          title: "Academorix Oversight",
          body: "For sports authorities and federations: every academy's licence, standards and inspections, as one national picture.",
          badge: "Beta · by invitation",
          link: { label: "Request a briefing", href: "/oversight#request-a-briefing" },
          note: "A call with our public-sector team",
        },
      ],
    },
    {
      key: "solutions",
      title: "Solutions",
      plain: true,
      groups: [
        { key: "roles", title: "By role", layout: "list", items: ROLES },
        { key: "organisations", title: "By organisation", layout: "list", items: ORGANISATIONS },
        // Under both columns, across the panel: the Oversight card on night.
        {
          key: "authorities",
          title: "For authorities",
          layout: "list",
          items: [OVERSIGHT_ITEM],
          below: true,
        },
      ],
    },
    {
      key: "sports",
      title: "Sports",
      plain: true,
      groups: [
        {
          key: "sports",
          title: "Ten sports built in, and any other",
          layout: "list",
          columns: 2,
          items: SPORTS,
          link: { label: "All sports", href: "/sports" },
        },
      ],
    },
    { key: "pricing", title: "Pricing", href: "/pricing" },
    {
      key: "resources",
      title: "Resources",
      groups: [{ key: "resources", layout: "list", items: RESOURCES }],
    },
  ],
  footer: [
    {
      heading: "Product",
      // Two tracks on desktop (the footer splits a long column); kit order.
      items: [
        { title: "Platform overview", href: "/product" },
        ...links(RUN_THE_DAY),
        ...links(MONEY_AND_GROWTH.slice(0, 2)),
        ...links(COACHING_AND_THE_APP.slice(0, 2)),
        ...links(COACHING_AND_THE_APP.slice(2, 3)),
        ...links(MONEY_AND_GROWTH.slice(2)),
        ...links(COACHING_AND_THE_APP.slice(3)),
        ...links(PLATFORM_AND_SCALE.filter((i) => !SCALE_HREFS.has(i.href))).flatMap((i) =>
          // The integrations directory follows the Apps page it belongs to.
          i.href === "/product/apps" ? [i, { title: "Integrations", href: "/integrations" }] : [i],
        ),
      ],
      extra: [
        { title: "Pricing", href: "/pricing" },
        { title: "Download", href: DOWNLOAD_HREF },
      ],
    },
    {
      heading: "Scale",
      items: [
        { title: "Branches", href: "/product/branches" },
        { title: "Enterprise", href: "/enterprise" },
        { title: "Data residency", href: "/trust/data-residency" },
      ],
    },
    {
      heading: "Solutions",
      items: [
        ...links(ROLES),
        ...links(ORGANISATIONS.filter((i) => i.href !== "/enterprise")),
        { title: "Oversight", href: "/oversight", badge: "Beta" },
      ],
    },
    {
      heading: "Sports",
      items: [
        ...links(SPORTS.filter((i) => i.href.startsWith("/sports/"))).map((i) =>
          i.href === "/sports/karate" ? { ...i, title: "Karate" } : i,
        ),
        { title: "All sports", href: "/sports" },
      ],
    },
    {
      heading: "Resources",
      items: [
        { title: "Blog", href: listed("blog") },
        { title: "Guides", href: listed("guides") },
        { title: "Templates", href: listed("templates") },
        { title: "Help centre", href: HELP_CENTRE_URL },
        { title: "What's new", href: listed("changelog") },
      ],
    },
    {
      heading: "Company",
      items: [...links(COMPANY), { title: "Book a demo", href: DEMO_HREF }],
    },
    { heading: "Trust", items: links(TRUST) },
  ],
  legal: [
    { title: "Privacy", href: "/legal/privacy" },
    { title: "Terms", href: "/legal/terms" },
    { title: "Cookies", href: "/legal/cookies" },
    { title: "Delete account", href: "/legal/delete-account" },
  ],
  productBar: PRODUCT_BAR_PAGES.map(bar),
};
