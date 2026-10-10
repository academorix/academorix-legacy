/**
 * `siteSettings.navigation` — the one content model for the desktop mega-menu, the
 * full-screen mobile menu and the footer. menus → groups → items, plus a featured rail per
 * menu and the footer bar shared by every menu.
 */
import {
  CONSOLE_HOME_HREF,
  DEMO_HREF,
  SIGN_IN_CONTENT_HREF,
  START_TRIAL_HREF,
  STATUS_URL,
} from "../site";
import { SPORT_DOCS } from "./docs/sports";
import type { NavItem, NavigationDoc } from "./schema";

const ROLES: NavItem[] = [
  {
    title: "Academy owners",
    description: "Every branch, every invoice, one console",
    href: "/solutions/academy-owners",
    icon: "report",
    preview: {
      kind: "screen",
      screen: "owner-overview",
      proof: "Collected, due and overdue on one screen — no month-end spreadsheet.",
      alt: "The console overview: active athletes, attendance, money collected and overdue, and a 12-week attendance chart",
    },
  },
  {
    title: "Coaches",
    description: "Run the session, not the admin",
    href: "/solutions/coaches",
    icon: "coach",
    preview: {
      kind: "screen",
      screen: "coach-today",
      proof: "The register in a few taps at the poolside, even with no signal.",
      alt: "The coach app's Today screen: the next training session, who is going, and registers due",
    },
  },
  {
    title: "Families",
    description: "Every child, one calm app",
    href: "/solutions/families",
    icon: "guardian",
    preview: {
      kind: "screen",
      screen: "family-home",
      proof: "Both children's weeks, one-tap replies and every receipt together.",
      alt: "The family app's home screen: each child's team and attendance, and open invoices",
    },
  },
  {
    title: "Athletes",
    description: "Your card, your progress, your goals",
    href: "/solutions/athletes",
    icon: "athlete",
    preview: {
      kind: "screen",
      screen: "athlete-card",
      proof: "A progress card shaped by your sport, updated after every assessment.",
      alt: "An athlete's profile in the app: attendance and a gold football progress card",
    },
  },
];

const ORGANISATIONS: NavItem[] = [
  {
    title: "Sports academies",
    description: "Multi-branch pathways from U6 to elite",
    href: "/solutions/sports-academies",
    icon: "programme-elite",
    preview: {
      kind: "screen",
      screen: "structure",
      proof: "Every branch, team and season in one tree, with the right currency and tax for each.",
      alt: "The console's organisations and branches: regions, branches, teams and athletes per branch",
    },
  },
  {
    title: "Clubs",
    description: "Squads, fixtures and memberships",
    href: "/solutions/clubs",
    icon: "programme-team",
    preview: {
      kind: "screen",
      screen: "fixtures",
      proof: "Fixtures, competitions and results, entered by coaches and published to families.",
      alt: "The console's fixtures list: upcoming matches by competition and date",
    },
  },
  {
    title: "Schools",
    description: "Term timetables, invoices to the school",
    href: "/solutions/schools",
    icon: "programme-academic",
    preview: {
      kind: "screen",
      screen: "schedule",
      proof: "Term timetables on one calendar, with every venue and coach in view.",
      alt: "The console's week calendar with recurring swim and football sessions",
    },
  },
  {
    title: "Swim schools",
    description: "Lanes, sets, PB times and levels",
    href: "/solutions/swim-schools",
    icon: "programme-aquatic",
    preview: {
      kind: "screen",
      screen: "registers",
      proof: "Every session's register, with late ones flagged before they're forgotten.",
      alt: "The console's attendance registers: open, late, submitted and confirmed sessions",
    },
  },
  {
    title: "Multi-sport centres",
    description: "Every programme, one family account",
    href: "/solutions/multi-sport-centres",
    icon: "programme-community",
    preview: {
      kind: "screen",
      screen: "families",
      proof: "One household per family, whatever each child trains in.",
      alt: "The console's families and guardians: households, guardians, balances and consents",
    },
  },
  {
    title: "Gyms & activity centres",
    description: "Classes, capacity and passes",
    href: "/solutions/gyms-and-activity-centres",
    icon: "programme-individual",
    preview: {
      kind: "screen",
      screen: "facilities",
      proof: "Spaces, capacity, opening hours and hire prices in one list.",
      alt: "The console's facilities and resources: venues, pitches and courts with capacity and hire prices",
    },
  },
];

const MODULES: NavItem[] = [
  {
    title: "Scheduling & attendance",
    description: "Sessions, RSVP and an offline register",
    href: "/features#schedule",
    icon: "schedule",
  },
  {
    title: "Player development",
    description: "A progress card for every sport",
    href: "/features#development",
    icon: "athlete",
  },
  {
    title: "Payments & wallet",
    description: "Memberships, invoices and card payments",
    href: "/features#money",
    icon: "payment",
  },
  {
    title: "Communication",
    description: "Announcements that reach the right families",
    href: "/features#operate",
    icon: "message",
  },
  {
    title: "Safeguarding",
    description: "Safe pickup, consent and access logs",
    href: "/safety",
    icon: "guardian",
    badge: "Signature",
  },
  {
    title: "Reports",
    description: "Attendance, arrears and capacity",
    href: "/features#operate",
    icon: "report",
  },
  {
    title: "Mobile apps",
    description: "One app for coaches, families, athletes",
    href: "/#app",
    icon: "session",
  },
  {
    title: "Console",
    description: "The web console for owners and admins",
    href: "/features",
    icon: "venue",
  },
];

const SPORTS: NavItem[] = SPORT_DOCS.map((d) => ({
  title: d.title,
  description: d.tagline,
  href: `/sports/${d.slug}`,
  icon: d.pictogram,
  motif: d.theme.motif,
  badge: d.status === "roadmap" ? "Planned" : undefined,
  preview: { kind: "sport", sport: d.slug },
}));

const LEARN: NavItem[] = [
  { title: "Blog", description: "Notes on running an academy", href: "/resources/blog" },
  {
    title: "Guides & playbooks",
    description: "Step-by-step for owners and coaches",
    href: "/resources/guides",
  },
  {
    title: "Templates",
    description: "Session plans, waivers, consent forms",
    href: "/resources/templates",
  },
  {
    title: "Case studies",
    description: "Published with the academy's permission",
    href: "/resources/case-studies",
  },
  { title: "Webinars", description: "Live walkthroughs and Q&A", href: "/resources/webinars" },
  { title: "Changelog", description: "What shipped, and when", href: "/resources/changelog" },
];

const HELP: NavItem[] = [
  {
    title: "Help center",
    description: "Answers for every persona",
    href: "/resources/help",
    icon: "message",
  },
  {
    title: "Contact support",
    description: "Reach the right person",
    href: "/contact",
    icon: "coach",
  },
  {
    title: "System status",
    description: "Live uptime and incident history",
    href: STATUS_URL,
    icon: "report",
  },
];

const COMPANY: NavItem[] = [
  { title: "About", description: "Why we build Academorix", href: "/about", icon: "symbol" },
  { title: "Careers", description: "Build for the touchline", href: "/careers", icon: "coach" },
  {
    title: "Contact",
    description: "Sales, help and data questions",
    href: "/contact",
    icon: "message",
  },
  { title: "Legal", description: "Terms, privacy, DPA and cookies", href: "/legal", icon: "exam" },
];

/** Footer-safe copy of an item list (title + href only, with its badge). */
const links = (items: NavItem[]) => items.map(({ title, href, badge }) => ({ title, href, badge }));

export const NAVIGATION: NavigationDoc = {
  _type: "navigation",
  _id: "navigation",
  ctas: {
    demo: { label: "Book a demo", href: DEMO_HREF },
    signIn: { label: "Sign in", href: SIGN_IN_CONTENT_HREF },
    startTrial: { label: "Start free trial", href: START_TRIAL_HREF },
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
        {
          key: "overview",
          layout: "feature",
          items: [
            {
              title: "Platform overview",
              description:
                "Scheduling, development, safeguarding and payments — one app, one console, every sport.",
              href: "/features",
              icon: "symbol",
            },
          ],
        },
        { key: "modules", title: "Modules", layout: "list", columns: 2, items: MODULES },
      ],
      featured: {
        kind: "ai",
        eyebrow: "Academorix AI",
        title: "Academorix Intelligence",
        body: "Explainable insights from the records you already keep. Humans decide.",
        badge: "Coming soon",
        href: "/ai",
        cta: "See what's coming",
      },
    },
    {
      key: "solutions",
      title: "Solutions",
      groups: [
        { key: "roles", title: "By role", layout: "tiles", items: ROLES },
        { key: "organisations", title: "By organisation", layout: "list", items: ORGANISATIONS },
      ],
      featured: {
        kind: "preview",
        eyebrow: "Preview",
        defaultPreview: ROLES[0]!.preview!,
        note: "Real screens from the demo academy.",
      },
    },
    {
      key: "sports",
      title: "Sports",
      groups: [
        {
          key: "sports",
          title: "Every sport, its own card",
          layout: "sportTiles",
          items: SPORTS,
          link: { label: "All sports", href: "/sports" },
        },
      ],
      featured: {
        kind: "preview",
        eyebrow: "Player card",
        defaultPreview: { kind: "sport", sport: SPORT_DOCS[0]?.slug ?? "football" },
        note: "Illustrative athlete, first name only.",
      },
    },
    { key: "ai", title: "AI", href: "/ai", badge: "✦ Soon" },
    { key: "pricing", title: "Pricing", href: "/pricing" },
    {
      key: "resources",
      title: "Resources",
      groups: [
        { key: "learn", title: "Learn", layout: "numbered", items: LEARN },
        { key: "help", title: "Get help", layout: "helpTiles", items: HELP },
      ],
      featured: {
        kind: "whatsNew",
        eyebrow: "What's new",
        items: [
          {
            label: "Coming soon",
            title: "The Academorix Engine waitlist is open",
            body: "AI built for the people who coach kids. Join to hear first.",
            href: "/ai",
            badge: "✦ Soon",
          },
          {
            label: "From the blog",
            title: "How busy academies plan a term",
            body: "Six weeks out, one calendar and a plan families can read.",
            href: "/resources/blog/how-busy-academies-plan-a-term",
          },
        ],
      },
    },
    {
      key: "company",
      title: "Company",
      groups: [{ key: "company", layout: "list", items: COMPANY }],
      featured: {
        kind: "trust",
        eyebrow: "Trust & safety",
        title: "The safest place your child trains",
        body: "Safe pickup, consent that's enforced, and a log of who viewed a child's data — plus our security practices.",
        links: [
          { label: "Guardian safety", href: "/safety" },
          { label: "Trust center", href: "/trust" },
        ],
      },
    },
  ],
  footer: [
    {
      heading: "Product",
      items: [
        ...links(MODULES.slice(0, 5)),
        { title: "AI", href: "/ai", badge: "✦ Soon" },
        { title: "Pricing", href: "/pricing" },
      ],
    },
    { heading: "Solutions", items: links([...ROLES, ...ORGANISATIONS]) },
    { heading: "Sports", items: SPORTS.map(({ title, href }) => ({ title, href })) },
    { heading: "Resources", items: links([...LEARN, HELP[0]!, HELP[2]!]) },
    {
      heading: "Company",
      items: [
        ...links(COMPANY),
        { title: "Trust center", href: "/trust" },
        { title: "Privacy", href: "/legal/privacy" },
        { title: "Terms", href: "/legal/terms" },
        { title: "Cookies", href: "/legal/cookies" },
        { title: "Delete account", href: "/legal/delete-account" },
      ],
    },
  ],
};
