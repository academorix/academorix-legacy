/**
 * `siteSettings.navigation` — the one content model for the desktop mega-menu, the
 * full-screen mobile menu and the footer. menus → groups → items, plus a featured rail per
 * menu and the footer bar shared by every menu.
 */
import { CONSOLE_URL, DEMO_HREF } from "../site";
import { SPORT_DOCS } from "./docs/sports";
import type { NavItem, NavigationDoc } from "./schema";

const ROLES: NavItem[] = [
  {
    title: "Academy owners",
    description: "Every branch, every invoice, one console",
    href: "/solutions/academy-owners",
    icon: "report",
    preview: {
      kind: "persona",
      persona: "owner",
      proof: "Collected, due and overdue on one screen — no month-end spreadsheet.",
    },
  },
  {
    title: "Coaches",
    description: "Run the session, not the admin",
    href: "/solutions/coaches",
    icon: "coach",
    preview: {
      kind: "persona",
      persona: "coach",
      proof: "The register in a few taps at the poolside, even with no signal.",
    },
  },
  {
    title: "Parents",
    description: "Every child, one calm app",
    href: "/solutions/parents",
    icon: "guardian",
    preview: {
      kind: "persona",
      persona: "parent",
      proof: "Both children's weeks, one-tap replies and every receipt together.",
    },
  },
  {
    title: "Athletes",
    description: "Your card, your progress, your goals",
    href: "/solutions/athletes",
    icon: "athlete",
    preview: {
      kind: "persona",
      persona: "athlete",
      proof: "A progress card shaped by your sport, updated after every assessment.",
    },
  },
];

const ORGANISATIONS: NavItem[] = [
  {
    title: "Sports academies",
    description: "Multi-branch pathways from U6 to elite",
    href: "/solutions/sports-academies",
    icon: "programme-elite",
  },
  {
    title: "Clubs",
    description: "Squads, fixtures and memberships",
    href: "/solutions/clubs",
    icon: "programme-team",
  },
  {
    title: "Schools",
    description: "Term timetables, invoices to the school",
    href: "/solutions/schools",
    icon: "programme-academic",
  },
  {
    title: "Swim schools",
    description: "Lanes, sets, PB times and levels",
    href: "/solutions/swim-schools",
    icon: "programme-aquatic",
  },
  {
    title: "Multi-sport centres",
    description: "Every programme, one family account",
    href: "/solutions/multi-sport-centres",
    icon: "programme-community",
  },
  {
    title: "Gyms & activity centres",
    description: "Classes, capacity and passes",
    href: "/solutions/gyms-and-activity-centres",
    icon: "programme-individual",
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
    description: "Status page coming soon",
    href: "/resources/status",
    icon: "report",
    badge: "Soon",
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

const AI_ASSISTANTS: NavItem[] = [
  {
    title: "Coach assistant",
    description: "Session plans and who needs attention",
    href: "/ai#ai-coach",
    icon: "coach",
    badge: "Coming soon",
  },
  {
    title: "Academy assistant",
    description: "Ask your academy's data in plain words",
    href: "/ai#ai-owner",
    icon: "report",
    badge: "Coming soon",
  },
  {
    title: "Athlete assistant",
    description: "Goals and home drills, age-appropriate",
    href: "/ai#ai-athlete",
    icon: "athlete",
    badge: "Coming soon",
  },
  {
    title: "Parent summary",
    description: "A weekly digest per child, EN ⇄ AR",
    href: "/ai#ai-parent",
    icon: "guardian",
    badge: "Coming soon",
  },
];

/** Footer-safe copy of an item list (title + href only, with its badge). */
const links = (items: NavItem[]) => items.map(({ title, href, badge }) => ({ title, href, badge }));

export const NAVIGATION: NavigationDoc = {
  _type: "navigation",
  _id: "navigation",
  ctas: {
    demo: { label: "Book a demo", href: DEMO_HREF },
    signIn: { label: "Sign in", href: CONSOLE_URL },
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
        note: "Illustrative screens and demo data.",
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
    {
      key: "ai",
      title: "AI",
      badge: "New",
      groups: [
        {
          key: "assistants",
          title: "Four assistants",
          layout: "list",
          items: AI_ASSISTANTS,
          link: { label: "Academorix AI overview", href: "/ai" },
        },
      ],
      featured: {
        kind: "engine",
        eyebrow: "The engine",
        steps: ["Your records", "Explainable analysis", "Drafts you approve"],
        body: "Built on what your academy already records — never a medical diagnosis, never a decision about a child without a human.",
        cta: { label: "Join the waitlist", href: "/ai#waitlist" },
      },
    },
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
            title: "Academorix AI waitlist is open",
            body: "Four assistants, explainable by design. Join to hear first.",
            href: "/ai",
            badge: "New",
          },
          {
            label: "From the blog",
            title: "How busy academies plan a term",
            body: "Our first posts are being written now.",
            href: "/resources/blog",
            badge: "Soon",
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
        { title: "AI", href: "/ai", badge: "New" },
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
      ],
    },
  ],
};
