/**
 * `resource` documents — the Resources menu. All are "coming soon" stubs (noindex) until
 * real content exists; each says what will live there and links somewhere useful today.
 */
import type { IconKey, ResourceDoc } from "../schema";

interface Stub {
  slug: string;
  title: string;
  summary: string;
  body: string;
  icon: IconKey;
  links: { label: string; href: string }[];
}

const STUBS: Stub[] = [
  {
    slug: "blog",
    title: "Blog",
    summary: "Notes on running a sports academy: scheduling, retention, safeguarding and money.",
    body: "Practical writing for academy owners and head coaches — how busy academies plan a term, cut the Saturday-morning message storm and keep families paying on time.",
    icon: "book",
    links: [
      { label: "See the platform", href: "/features" },
      { label: "Guardian safety", href: "/safety" },
    ],
  },
  {
    slug: "guides",
    title: "Guides & playbooks",
    summary: "Step-by-step playbooks for owners and coaches.",
    body: "Setting up branches and squads, moving from spreadsheets, running your first grading day, and a safeguarding checklist for new academies.",
    icon: "checklist",
    links: [
      { label: "For academy owners", href: "/solutions/academy-owners" },
      { label: "For coaches", href: "/solutions/coaches" },
    ],
  },
  {
    slug: "templates",
    title: "Templates",
    summary: "Session plans, waivers and consent forms you can adapt.",
    body: "Editable session plans per sport, a participation waiver, and photo, medical and marketing consent forms that match how Academorix records consent.",
    icon: "file",
    links: [
      { label: "How consent works", href: "/safety" },
      { label: "Every sport", href: "/sports" },
    ],
  },
  {
    slug: "case-studies",
    title: "Case studies",
    summary: "How academies run on Academorix — published with their permission.",
    body: "We'll publish case studies only with the academy's written permission and only with results they measured themselves.",
    icon: "chart",
    links: [{ label: "Book a demo", href: "/demo" }],
  },
  {
    slug: "webinars",
    title: "Webinars",
    summary: "Live walkthroughs and Q&A with the team.",
    body: "Short live sessions: a tour of the console, the coach app on the pitch, and safeguarding by design. Recordings will be listed here.",
    icon: "video",
    links: [{ label: "Book a 1:1 demo instead", href: "/demo" }],
  },
  {
    slug: "help",
    title: "Help center",
    summary: "Answers for owners, coaches, families and athletes.",
    body: "Searchable help for every persona: inviting families, taking attendance offline, paying invoices, and managing consent.",
    icon: "search",
    links: [
      { label: "For parents", href: "/solutions/parents" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    slug: "changelog",
    title: "Changelog",
    summary: "What shipped, and when.",
    body: "A dated public record of every release that changes what you see — new features, fixes and anything that affects your data.",
    icon: "rocket",
    links: [{ label: "Academorix AI (coming soon)", href: "/ai" }],
  },
  {
    slug: "status",
    title: "System status",
    summary: "Uptime and incidents for the app and the console.",
    body: "A public status page on its own subdomain, with incident history and subscriptions for updates. It goes live with general availability.",
    icon: "pulse",
    links: [{ label: "Trust center", href: "/trust" }],
  },
];

export const RESOURCES: ResourceDoc[] = STUBS.map((s) => ({
  _type: "resource",
  _id: `resource-${s.slug}`,
  slug: s.slug,
  title: s.title,
  summary: s.summary,
  status: "comingSoon",
  seo: { title: s.title, description: s.summary, noIndex: true },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Resources",
      title: s.title,
      body: s.summary,
      badge: "Coming soon",
      visual: "none",
    },
    {
      _type: "comingSoon",
      _key: "soon",
      title: `${s.title} is on its way`,
      body: s.body,
      links: s.links,
    },
  ],
}));

/** Icon per resource, for the hub page. */
export const RESOURCE_ICONS: Record<string, IconKey> = Object.fromEntries(
  STUBS.map((s) => [s.slug, s.icon]),
);
