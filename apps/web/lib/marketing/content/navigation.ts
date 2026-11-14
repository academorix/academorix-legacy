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
    title: "Front desk",
    description: "Check-in, visitors and pickup at the busiest hour",
    href: "/solutions/front-desk",
    glyph: "console",
  },
  {
    title: "Medical staff",
    description: "Health records only the right people open",
    href: "/solutions/medical-staff",
    glyph: "heartPulse",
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
    title: "Gyms and activity centres",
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
  {
    title: "Academy groups",
    description: "Several academies under one organisation",
    href: "/solutions/academy-groups",
    glyph: "branches",
  },
  {
    title: "Sports authorities",
    description: "Licences, coaches and inspections across an area",
    href: "/solutions/sports-authorities",
    glyph: "flag",
    badge: "Beta",
  },
];

/** The parts of the platform, as the Product menu and the footer list them. */
const MODULES: NavItem[] = [
  {
    title: "Schedule and attendance",
    description: "Timetables, registers, check-in",
    href: "/product/schedule",
    icon: "schedule",
  },
  {
    title: "Front desk",
    description: "Check-in station, visitors, printing",
    href: "/product/front-desk",
    glyph: "console",
  },
  {
    title: "Safety",
    description: "Pickup codes, medical cards, roll-call",
    href: "/product/safety",
    glyph: "shield",
  },
  {
    title: "Coaching and player cards",
    description: "Assessments and cards by sport",
    href: "/product/coaching",
    icon: "coach",
  },
  {
    title: "Money",
    description: "Invoices, card payments, payroll",
    href: "/product/money",
    icon: "payment",
  },
  {
    title: "Families",
    description: "The family app, messages, community",
    href: "/product/families",
    glyph: "persons",
  },
  {
    title: "Marketing and websites",
    description: "Campaigns and a site for your academy",
    href: "/product/marketing",
    glyph: "megaphone",
  },
  {
    title: "Apps",
    description: "Payments, texts, accounting, connected once",
    href: "/product/apps",
    glyph: "layers",
  },
];

/** Academorix Oversight (for sports authorities), shown as a beta by invitation. */
const OVERSIGHT: NavItem[] = [
  {
    title: "Command centre",
    description: "Live figures across academies",
    href: "/solutions/sports-authorities#command-centre",
    glyph: "chart",
  },
  {
    title: "Licences and standards",
    description: "Renewals, findings, bands",
    href: "/solutions/sports-authorities#licences",
    glyph: "file",
  },
  {
    title: "Inspections",
    description: "Visits planned and done",
    href: "/solutions/sports-authorities#inspections",
    glyph: "checklist",
  },
  {
    title: "Public register",
    description: "Families search licensed academies",
    href: "/solutions/sports-authorities#register",
    glyph: "search",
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
    title: "Guides and playbooks",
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
    title: "Help centre",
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
  {
    title: "Trust centre",
    description: "Where data is stored, security and the DPA",
    href: "/trust",
    glyph: "lock",
  },
  {
    title: "Guardian safety",
    description: "Safe pickup, consent and access logs",
    href: "/safety",
    glyph: "shield",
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
        {
          key: "academies",
          title: "Academorix for academies",
          tagline: "Run every session, family and payment from one place.",
          icon: "symbol",
          layout: "list",
          columns: 2,
          items: MODULES,
          module: {
            title: "Coach Studio",
            badge: "Module",
            body: "Draw drills, plan the session and share it to the touchline, for every sport you coach.",
            link: { label: "Explore Coach Studio", href: "/product/coach-studio" },
            photo: "img-004",
            seconds: 12,
          },
          link: { label: "See the whole platform", href: "/features" },
        },
        {
          key: "oversight",
          title: "Academorix Oversight",
          tagline:
            "For sports authorities and federations: every academy's licence, standards and inspections, as one national picture.",
          badge: "Beta · by invitation",
          icon: "report",
          layout: "list",
          items: OVERSIGHT,
          link: { label: "Request a briefing", href: "/contact?topic=oversight" },
        },
      ],
      banners: [
        {
          key: "assistant",
          visual: "assistant",
          title: "The Assistant answers with its sources and drafts what you confirm.",
          link: { label: "Meet the Assistant", href: "/ai" },
        },
        {
          key: "whats-new",
          visual: "photo",
          photo: "img-037",
          title: "What shipped lately, in plain words.",
          link: { label: "See what's new", href: "/resources/changelog" },
        },
        {
          key: "residency",
          visual: "residency",
          title: "Your academy's data stays in the UAE.",
          link: { label: "Visit the Trust centre", href: "/trust" },
        },
      ],
    },
    {
      key: "solutions",
      title: "Solutions",
      groups: [
        { key: "roles", title: "By role", layout: "list", items: ROLES },
        {
          key: "organisations",
          title: "By organisation",
          layout: "list",
          columns: 2,
          items: ORGANISATIONS,
          link: { label: "All solutions", href: "/solutions" },
        },
      ],
      banners: [
        {
          key: "owner",
          visual: "photo",
          photo: "img-033",
          title: "Each person gets their own screens and sees only what their role allows.",
          link: { label: "Academorix for academy owners", href: "/solutions/academy-owners" },
        },
      ],
    },
    {
      key: "sports",
      title: "Sports",
      groups: [
        {
          key: "sports",
          title: "Every sport, its own card",
          layout: "list",
          columns: 3,
          items: SPORTS,
          link: { label: "All sports", href: "/sports" },
        },
      ],
      banners: [
        {
          key: "any-sport",
          visual: "photo",
          photo: "img-020",
          title: "A sport we have not built a card for runs on the universal profile.",
          link: { label: "Any other sport", href: "/sports#any-sport" },
        },
      ],
    },
    { key: "ai", title: "AI", href: "/ai" },
    { key: "pricing", title: "Pricing", href: "/pricing" },
    {
      key: "resources",
      title: "Resources",
      groups: [
        { key: "learn", title: "Learn", layout: "list", columns: 2, items: LEARN },
        { key: "help", title: "Get help", layout: "list", items: HELP },
      ],
      banners: [
        {
          key: "whats-new",
          visual: "photo",
          photo: "img-039",
          title: "What shipped lately, in plain words.",
          link: { label: "See what's new", href: "/resources/changelog" },
        },
      ],
    },
    {
      key: "company",
      title: "Company",
      groups: [{ key: "company", title: "Company", layout: "list", columns: 2, items: COMPANY }],
      banners: [
        {
          key: "residency",
          visual: "residency",
          title: "Your academy's data stays in the UAE.",
          link: { label: "Visit the Trust centre", href: "/trust" },
        },
      ],
    },
  ],
  footer: [
    {
      heading: "Product",
      items: [
        { title: "Platform overview", href: "/features" },
        { title: "Schedule and attendance", href: "/product/schedule" },
        { title: "Front desk", href: "/product/front-desk" },
        { title: "Coaching and player cards", href: "/product/coaching" },
        { title: "Coach Studio", href: "/product/coach-studio" },
        { title: "Safety", href: "/product/safety" },
        { title: "Money and payroll", href: "/product/money" },
        { title: "Messages and community", href: "/product/families" },
        { title: "Marketing and websites", href: "/product/marketing" },
        { title: "AI", href: "/ai" },
        { title: "Apps", href: "/product/apps" },
        { title: "Pricing", href: "/pricing" },
        { title: "Download the apps", href: "/download" },
        { title: "Oversight (Beta)", href: "/solutions/sports-authorities" },
      ],
    },
    { heading: "Solutions", items: links([...ROLES, ...ORGANISATIONS]) },
    {
      heading: "Sports",
      items: [
        ...SPORTS.map(({ title, href }) => ({ title, href })),
        { title: "Any other sport", href: "/sports#any-sport" },
        { title: "All sports", href: "/sports" },
      ],
    },
    { heading: "Resources", items: links([...LEARN, HELP[0]!, HELP[2]!]) },
    {
      heading: "Company",
      items: [
        { title: "About", href: "/about" },
        { title: "Careers", href: "/careers" },
        { title: "Contact", href: "/contact" },
        { title: "Trust centre", href: "/trust" },
        { title: "Guardian safety", href: "/safety" },
        { title: "Legal", href: "/legal" },
        { title: "Privacy", href: "/legal/privacy" },
        { title: "Terms", href: "/legal/terms" },
        { title: "Cookies", href: "/legal/cookies" },
        { title: "Delete account", href: "/legal/delete-account" },
      ],
    },
  ],
};
