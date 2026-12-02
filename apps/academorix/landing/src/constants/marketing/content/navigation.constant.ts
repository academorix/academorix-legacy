/**
 * `siteSettings.navigation`: the one content model for the header's menus, the phone menu and the
 * footer (boards LandNavMega, LandNavMegaPhone, LandFooterMega, LandOversightIdentity; the kit of
 * canvas-v21-4). Menus and footer follow CONTENT-MAP.md section (d) and LandNavMega (15 Nov, late):
 * the top level is Product · Solutions · Sports · Pricing · Resources; AI sits in the Product menu and
 * Company in the footer; on the right the language, Sign in and the one lime action.
 *
 * Owner rules of 15 Nov: no case studies or webinars, the Help Centre is the separate docs app (an
 * outside link), Oversight is "Beta · by invitation" (the footer's short chip says "Beta"), no
 * figures. Owner review, 16 Nov: System status carries no Coming chip (day one); Shop carries it while
 * the price book has it Coming (ACA-754, CTO 2 Dec ACA-3144).
 * Left out until their page exists: `/pricing/add-ons`, `/status` (the status host is linked
 * instead), `/sports/other` (its anchor on /sports is linked).
 */
import { STORE_HOME_HREF } from "../../../functions/apps-store/hosts.function.mjs";
import {
  CONSOLE_HOME_HREF,
  DEMO_HREF,
  DOWNLOAD_HREF,
  SIGN_IN_CONTENT_HREF,
  START_TRIAL_HREF,
  STATUS_URL,
} from "../../../functions/marketing/site.function";
import {
  BRIEFS,
  EXPLORE_LABELS,
  PRODUCT_BAR_DEFAULTS,
  PRODUCT_BAR_PAGES,
  type ProductBarPage,
} from "../../../functions/marketing/product-bar.function";
import { isAddOnComing } from "../../../functions/marketing/plan-facts.function";
import { TRIAL_DAYS_TOKEN } from "../prices/plan-tokens.constant";
import { COLLECTIONS, HELP_CENTRE_URL, hubHref, itemsOf } from "./collections.constant";
import { LOCAL_LIBRARY } from "./library";
import type {
  LibraryDoc,
  NavItem,
  NavPhoneFooter,
  NavPhoneGroup,
  NavProductBar,
  NavigationDoc,
} from "./schema";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;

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
    title: "Pay",
    description: "Memberships and invoices",
    href: "/product/payments",
    glyph: "card",
    product: "pay",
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
    title: "Sites",
    description: "A free site for your academy",
    href: "/product/websites",
    glyph: "globe",
    product: "sites",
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
    product: "shop",
    // The price book's status is the one source (ACA-3144): Coming while Shop is not on sale.
    ...(isAddOnComing("shop") ? { badge: "Coming" } : {}),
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
    title: "Studio",
    description: "Drills and session plans",
    href: "/product/coach-studio",
    glyph: "target",
    product: "studio",
  },
  {
    title: "The Academorix app",
    description: "Families, coaches, staff",
    href: "/product/app",
    glyph: "phone",
    product: "app",
  },
  // The AI item is drawn with the Academorix AI mark (the menu link of `/ai`).
  {
    title: "Academorix AI",
    description: "Answers with their sources",
    href: "/ai",
    product: "ai",
  },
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
  // ACA-2608: the store itself (apps.academorix.com). A `store:` link is resolved with the build's
  // store origin and left out wherever the store does not serve (production until the owner opens
  // it): `src/functions/apps-store/hosts.function.mjs` `resolveStoreLink`, `withoutClosedStore` in `./index.ts`.
  {
    title: "Apps store",
    description: "Every app with its price",
    href: STORE_HOME_HREF,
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
    description: `Your data, stored ${DL_EN.short}`,
    href: "/trust/data-residency",
    glyph: "pin",
  },
];

/* ----------------------------------------------------------------------- Solutions menu */

/** The excerpt under a role, organisation or sport (PAGE-TYPES section 12, word for word). */
const withBriefs = (items: NavItem[]): NavItem[] =>
  items.map((i) => ({ ...i, description: BRIEFS[i.href] }));

const ROLES = withBriefs([
  { title: "Academy owners", href: "/solutions/academy-owners", avatar: "owner" },
  { title: "Coaches", href: "/solutions/coaches", avatar: "coach" },
  { title: "Front desk", href: "/solutions/front-desk", avatar: "admin" },
  { title: "Medical staff", href: "/solutions/medical-staff", avatar: "medical" },
  { title: "Families", href: "/solutions/families", avatar: "guardian" },
  { title: "Athletes", href: "/solutions/athletes", avatar: "athlete" },
]);

const ORGANISATIONS = withBriefs([
  { title: "Sports academies", href: "/solutions/sports-academies", icon: "programme-elite" },
  { title: "Clubs", href: "/solutions/clubs", icon: "programme-team" },
  { title: "Schools", href: "/solutions/schools", icon: "programme-academic" },
  { title: "Swim schools", href: "/solutions/swim-schools", icon: "programme-aquatic" },
  { title: "Multi-sport centres", href: "/solutions/multi-sport-centres", icon: "venue" },
  {
    title: "Gyms and activity centres",
    href: "/solutions/gyms-and-activity-centres",
    icon: "programme-individual",
  },
  {
    title: "Academy groups and federations",
    href: "/enterprise",
    icon: "programme-community",
  },
]);

/** The ten sports built in (CONTENT-MAP section d), then any other sport. */
const SPORTS = withBriefs([
  { title: "Football", href: "/sports/football", icon: "sport-football" },
  { title: "Swimming", href: "/sports/swimming", icon: "sport-swimming" },
  { title: "Tennis", href: "/sports/tennis", icon: "sport-tennis" },
  { title: "Basketball", href: "/sports/basketball", icon: "sport-basketball" },
  { title: "Karate and martial arts", href: "/sports/karate", icon: "sport-martial-arts" },
  { title: "Volleyball", href: "/sports/volleyball", icon: "sport-volleyball" },
  { title: "Handball", href: "/sports/handball", icon: "sport-handball" },
  { title: "Padel", href: "/sports/padel", icon: "sport-padel" },
  { title: "Athletics", href: "/sports/athletics", icon: "sport-athletics" },
  { title: "Gymnastics", href: "/sports/gymnastics", icon: "sport-gymnastics" },
  // `/sports/other` redirects here (next.config.mjs).
  { title: "Any other sport", href: "/sports#your-sport", icon: "sport-other" },
]);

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
    // The Help Centre app (apps/academorix/docs): an outside link.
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
  { title: "How academies are verified", href: "/trust/how-academies-are-verified" },
  { title: "System status", href: STATUS_URL },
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

/** Groups whose siblings read their one-line job from the excerpt table (PAGE-TYPES section 12). */
const BRIEF_GROUPS: ReadonlySet<string> = new Set([
  "roles",
  "organisations",
  "sports",
  "pricing",
  "resources",
]);

/** A sibling's one-line job: the excerpt table for these groups, else its own page's brief. */
function siblingBrief(group: string, address: string): string | undefined {
  const own = PRODUCT_BAR_PAGES.find((p) => p.address === address)?.brief;
  return BRIEF_GROUPS.has(group) ? (BRIEFS[address] ?? own) : (own ?? BRIEFS[address]);
}

/** A product-bar entry in the navigation document's shape (`href` keys, so they are localised). */
function bar(p: ProductBarPage): NavProductBar {
  return {
    href: p.address,
    name: p.name,
    group: p.group,
    groupLabel: p.groupLabel,
    siblings: p.siblings.map((s) => ({
      name: s.name,
      href: s.address,
      coming: s.coming,
      brief: siblingBrief(p.group, s.address),
    })),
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
    exploreLabel: EXPLORE_LABELS[p.group],
  };
}

/** Footer-safe copy of an item list (title + href, with its badge). */
const links = (items: NavItem[]) => items.map(({ title, href, badge }) => ({ title, href, badge }));

const BASE: NavigationDoc = {
  _type: "navigation",
  _id: "navigation",
  ctas: {
    demo: { label: "Book a demo", href: DEMO_HREF },
    signIn: { label: "Sign in", href: SIGN_IN_CONTENT_HREF },
    startTrial: { label: `Start ${TRIAL_DAYS_TOKEN}-day free trial`, href: START_TRIAL_HREF },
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
        title: "Studio",
        badge: "Module",
        body: "Draw drills on your sport's own surface, plan the session and share it to the touchline.",
        link: { label: "Explore Studio", href: "/product/coach-studio" },
        // An adult or a place, never a child: the menu is on every page (ACA-3126). A coach with
        // the cones of a drill; the session behind is far off and unreadable.
        photo: "img-069",
        seconds: 12,
      },
      foot: [
        { label: "See the platform overview", href: "/product", glyph: "layers" },
        { label: "What's new", href: listed("changelog"), glyph: "bell", latest: "changelog" },
        {
          label: `Your data stays ${DL_EN.short}`,
          href: "/trust/data-residency",
          glyph: "lock",
        },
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
      // One featured panel on the right, with a photo (PAGE-TYPES section 12).
      feature: {
        title: "One platform, every role",
        body: "Each person gets their own screens and sees only what their role allows.",
        link: { label: "All solutions", href: "/solutions" },
        // The front desk: one of the roles, an adult (ACA-3126).
        photo: "img-047",
      },
    },
    {
      key: "sports",
      title: "Sports",
      groups: [
        {
          key: "sports",
          title: "Ten sports built in, and any other",
          layout: "list",
          columns: 2,
          items: SPORTS,
        },
      ],
      // The fanned sport cards (PAGE-TYPES section 12).
      feature: {
        title: "Every sport keeps its own score",
        body: "A sport we have not built a card for runs on the universal profile.",
        link: { label: "All sports", href: "/sports" },
        visual: "fan",
        fan: ["/sports/football", "/sports/swimming", "/sports/tennis"],
      },
    },
    { key: "pricing", title: "Pricing", href: "/pricing" },
    {
      key: "resources",
      title: "Resources",
      groups: [{ key: "resources", layout: "list", columns: 2, items: RESOURCES }],
      feature: {
        title: "Everything we publish",
        body: "Guides, templates and every release, in plain words.",
        link: { label: "All resources", href: "/resources" },
        // Marketing with a laptop: the person who publishes, an adult (ACA-3126).
        photo: "img-049",
      },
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
        // One integrations entry everywhere (ACA-2608, CTO 30 Nov): "Apps and integrations" →
        // /product/apps. The /integrations directory is reached from that page's quiet link.
        ...links(PLATFORM_AND_SCALE.filter((i) => !SCALE_HREFS.has(i.href))),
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
    { title: "Child safety", href: "/legal/child-safety" },
  ],
  productBar: PRODUCT_BAR_PAGES.map(bar),
};

/* ------------------------------------------------------------------------- Phone footer (ACA-2360) */

/** The most links a phone footer group shows before its "All <group>" link. */
export const PHONE_FOOTER_MAX = 6;

/**
 * The phone footer (ACA-2360, widened by ACA-2819): one closed group per desktop column that carries
 * links people must reach from a phone, so Scale, Sports and Trust (Trust centre, Security, Guardian
 * safety, System status, Legal) are listed beside Product, Solutions, Resources and Company. Each
 * group shows the links picked here (at most six). A group whose picks do not cover its column ends
 * with "All <group>" to the More page, which lists every link of the group's desktop column. A link
 * is listed once on the phone ("Data residency" lives under Scale). Rule for new links: a new page
 * goes into its desktop column, so the More page lists it; it reaches the phone footer only by
 * replacing one of the picks below.
 */
const PHONE_GROUPS: {
  key: NavPhoneGroup["key"];
  heading: string;
  /** "All <group>" (words already in the dictionaries); null when the picks already cover the column. */
  all: string | null;
  /** The desktop columns (English headings) folded into the group. */
  columns: string[];
  /** The hrefs of the links the phone shows, in order; each one is in `columns`. */
  picks: string[];
}[] = [
  {
    key: "product",
    heading: "Product",
    all: "All product pages",
    columns: ["Product"],
    picks: [
      "/product",
      "/pricing",
      "/product/schedule",
      "/product/front-desk",
      "/product/apps",
      DOWNLOAD_HREF,
    ],
  },
  {
    key: "scale",
    heading: "Scale",
    all: null,
    columns: ["Scale"],
    picks: ["/product/branches", "/enterprise", "/trust/data-residency"],
  },
  {
    key: "solutions",
    heading: "Solutions",
    all: "All solutions",
    columns: ["Solutions"],
    picks: [
      "/solutions/academy-owners",
      "/solutions/coaches",
      "/solutions/families",
      "/solutions/athletes",
      "/solutions/sports-academies",
      "/solutions/clubs",
    ],
  },
  {
    key: "sports",
    heading: "Sports",
    // The last pick is the "All sports" page.
    all: null,
    columns: ["Sports"],
    picks: [
      "/sports/football",
      "/sports/swimming",
      "/sports/tennis",
      "/sports/basketball",
      "/sports/karate",
      "/sports",
    ],
  },
  {
    key: "resources",
    heading: "Resources",
    all: "All resources",
    columns: ["Resources"],
    picks: [
      listed("blog"),
      listed("guides"),
      listed("templates"),
      HELP_CENTRE_URL,
      listed("changelog"),
    ],
  },
  {
    key: "company",
    heading: "Company",
    all: null,
    columns: ["Company"],
    picks: ["/about", "/careers", "/contact", "/press", "/founding", DEMO_HREF],
  },
  {
    key: "trust",
    heading: "Trust",
    all: null,
    columns: ["Trust"],
    picks: [
      "/trust",
      "/security",
      "/safety",
      STATUS_URL,
      "/legal",
      "/trust/how-academies-are-verified",
    ],
  },
];

/** The phone footer and the More page, from the footer columns (a link is listed once). */
export function phoneFooter(footer: NavigationDoc["footer"]): NavPhoneFooter {
  const listedOnce = new Set<string>();
  const groups = PHONE_GROUPS.map((g): NavPhoneGroup => {
    const all = footer
      .filter((c) => g.columns.includes(c.heading))
      .flatMap((c) => [...c.items, ...(c.extra ?? [])]);
    const more = all.filter((i) => {
      if (listedOnce.has(i.href)) return false;
      listedOnce.add(i.href);
      return true;
    });
    if (g.picks.length > PHONE_FOOTER_MAX)
      throw new Error(`[navigation] the phone footer's ${g.heading} group has over six links`);
    const items = g.picks.map((href) => {
      const hit = all.find((i) => i.href === href);
      if (!hit)
        throw new Error(`[navigation] phone footer: ${href} is not in ${g.columns.join(", ")}`);
      return hit;
    });
    return {
      key: g.key,
      heading: g.heading,
      items,
      all: g.all ? { title: g.all, href: `/more#${g.key}` } : null,
      more,
    };
  });
  return {
    page: {
      title: "All pages",
      description:
        "Every page of the Academorix site in one list: product, solutions, resources and company.",
    },
    groups,
  };
}

export const NAVIGATION: NavigationDoc = { ...BASE, phoneFooter: phoneFooter(BASE.footer) };
