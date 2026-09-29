/**
 * `resource` documents — the Resources hubs. Each hub is a short hero plus a `libraryList`
 * section that lists its documents (posts, guides, case studies, templates, webinars, help
 * articles or changelog entries) and shows an empty state until the first one is published.
 *
 * System status is not a hub: it lives at https://status.academorix.com (the navigation links
 * there, and `/resources/status` redirects there).
 */
import type { IconKey, LibraryCollection, LinkRef, ResourceDoc } from "../schema";

interface Hub {
  slug: string;
  title: string;
  summary: string;
  seoTitle: string;
  icon: IconKey;
  collection: LibraryCollection;
  emptyTitle: string;
  emptyBody: string;
  emptyLink?: LinkRef;
}

const HUBS: Hub[] = [
  {
    slug: "blog",
    title: "Blog",
    summary: "Notes on running a sports academy: planning, safeguarding, families and money.",
    seoTitle: "Blog: notes on running a sports academy",
    icon: "book",
    collection: "blog",
    emptyTitle: "The first posts are being written",
    emptyBody:
      "Practical writing for academy owners and head coaches is on its way. In the meantime, see how the platform handles a busy week.",
    emptyLink: { label: "See the platform", href: "/features" },
  },
  {
    slug: "guides",
    title: "Guides & playbooks",
    summary: "Step-by-step playbooks for owners, coaches and admins.",
    seoTitle: "Guides and playbooks for sports academies",
    icon: "checklist",
    collection: "guides",
    emptyTitle: "Guides are on their way",
    emptyBody: "Step-by-step playbooks for owners and coaches will be listed here.",
    emptyLink: { label: "For academy owners", href: "/solutions/academy-owners" },
  },
  {
    slug: "templates",
    title: "Templates",
    summary: "Term plans, forms, policies and fee schedules you can copy and adapt.",
    seoTitle: "Free templates for sports academies",
    icon: "file",
    collection: "templates",
    emptyTitle: "Templates are on their way",
    emptyBody: "Term plans, registration forms and policies you can adapt will be listed here.",
    emptyLink: { label: "How consent works", href: "/safety" },
  },
  {
    slug: "case-studies",
    title: "Case studies",
    summary: "How academies run on Academorix, published only with their permission.",
    seoTitle: "Case studies: academies running on Academorix",
    icon: "chart",
    collection: "caseStudies",
    emptyTitle: "No case studies yet, on purpose",
    emptyBody:
      "We publish a case study only with the academy's written permission and only with results they measured themselves. The first ones will appear here once they're approved.",
    emptyLink: { label: "Book a demo", href: "/demo" },
  },
  {
    slug: "webinars",
    title: "Webinars",
    summary: "Live walkthroughs and Q&A with the team, and recordings when they're done.",
    seoTitle: "Webinars: live walkthroughs of Academorix",
    icon: "video",
    collection: "webinars",
    emptyTitle: "No webinars scheduled yet",
    emptyBody:
      "Short live sessions are being planned. Tell us what you'd like covered and we'll let you know when one is scheduled.",
    emptyLink: { label: "Book a 1:1 demo instead", href: "/demo" },
  },
  {
    slug: "help",
    title: "Help center",
    summary: "Answers for owners, coaches, admins and families.",
    seoTitle: "Help center",
    icon: "search",
    collection: "help",
    emptyTitle: "Help articles are on their way",
    emptyBody: "Until they're here, our team answers every question directly.",
    emptyLink: { label: "Contact", href: "/contact" },
  },
  {
    slug: "changelog",
    title: "Changelog",
    summary: "What shipped, and when.",
    seoTitle: "Changelog: what's new in Academorix",
    icon: "rocket",
    collection: "changelog",
    emptyTitle: "Nothing to report yet",
    emptyBody: "Every release that changes what you see will be recorded here, with its date.",
  },
];

export const RESOURCES: ResourceDoc[] = HUBS.map((h) => ({
  _type: "resource",
  _id: `resource-${h.slug}`,
  slug: h.slug,
  title: h.title,
  summary: h.summary,
  status: "live",
  seo: { title: h.seoTitle, description: h.summary },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Resources",
      title: h.title,
      body: h.summary,
      visual: "none",
    },
    {
      _type: "libraryList",
      _key: "list",
      anchor: "list",
      collection: h.collection,
      emptyTitle: h.emptyTitle,
      emptyBody: h.emptyBody,
      ...(h.emptyLink ? { emptyLink: h.emptyLink } : {}),
    },
  ],
}));

/** Icon per resource, for the hub page. */
export const RESOURCE_ICONS: Record<string, IconKey> = Object.fromEntries(
  HUBS.map((h) => [h.slug, h.icon]),
);
