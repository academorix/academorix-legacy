/**
 * Documents of the "library" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 * No board was drawn for these pages: they are restyled with the kit in the spirit of the others,
 * and do what they did before.
 *
 * - `/resources` (`page.resources`, was in `docs/pages.ts`): the hero now has a photo of the cast;
 *   the hub cards gain a heading; new are "New in the library" (`libraryLatest`, the three newest
 *   documents, hidden while the library is empty) and a closing band.
 * - `/resources/<hub>` (the seven `resource` documents of `docs/resources.ts`): the same hero and
 *   `libraryList`, each hub now closing with a band (the help center's points to Contact).
 * - `/legal` (`page.legal`, was in `docs/pages.ts`): the same hero and cards, the cards gain a
 *   heading. The legal documents themselves are unchanged (`docs/legal.ts`, drawn by the core `prose` section).
 *
 * Every earlier word is kept where the section is still true, so the Arabic and Russian
 * dictionaries keep matching. No price or count is typed here.
 */
import { TRIAL_DAYS } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF, STATUS_URL } from "../../../site";
import type { AnyDoc, CtaSection, PageDoc, ResourceDoc } from "../../schema";
import { LEGAL } from "../legal";
import { RESOURCES, RESOURCE_ICONS } from "../resources";

const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/** The closing band of a hub: see it with your own academy. */
const HUB_CTA: CtaSection = {
  _type: "cta",
  _key: "cta",
  title: "See it with your own academy",
  titleMark: "academy",
  body: "Book a demo and we walk through the console and the app with your sports and your squads.",
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
};

/** The help center's closing band: a person answers. */
const HELP_CTA: CtaSection = {
  _type: "cta",
  _key: "cta",
  title: "Still have a question?",
  titleMark: "question",
  body: "Until there is an article for it, our team answers every question directly.",
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: "Contact us", href: "/contact" },
};

/** The seven hubs: the earlier documents, each now closing with a band. */
const HUBS: ResourceDoc[] = RESOURCES.map((r) => ({
  ...r,
  sections: [...r.sections, r.slug === "help" ? HELP_CTA : HUB_CTA],
}));

const RESOURCES_HUB: PageDoc = {
  _type: "page",
  _id: "page.resources",
  slug: "resources",
  path: "/resources",
  title: "Resources",
  seo: {
    title: "Resources",
    description: "Guides, templates, help and the changelog for academies running on Academorix.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Resources",
      title: "Learn, plan, get help",
      titleMark: "help",
      body: "Playbooks and templates for running an academy, help for every persona, and a public record of what shipped.",
      visual: "none",
      photo: { photo: "img-035" },
      ctas: [
        { label: "Help center", href: "/resources/help", variant: "secondary" },
        { label: "Changelog", href: "/resources/changelog", variant: "tertiary" },
      ],
    },
    {
      _type: "linkGrid",
      _key: "all",
      anchor: "all",
      eyebrow: "The library",
      title: "Everything in one place",
      titleMark: "one place",
      columns: 4,
      items: [
        ...RESOURCES.map((r) => ({
          title: r.title,
          body: r.summary,
          href: `/resources/${r.slug}`,
          icon: RESOURCE_ICONS[r.slug],
        })),
        {
          title: "System status",
          body: "Live uptime and incident history for the app and the console.",
          href: STATUS_URL,
          icon: "pulse" as const,
        },
      ],
    },
    {
      _type: "libraryLatest",
      _key: "latest",
      anchor: "latest",
      tone: "muted",
      eyebrow: "New in the library",
      title: "Just published",
      titleMark: "published",
      collections: ["blog", "guides", "templates", "help"],
      limit: 3,
      link: { label: "What shipped lately", href: "/resources/changelog" },
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Can't find what you need?",
      titleMark: "need",
      body: "Our team answers every question directly. Or book a demo and ask us on the call.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: "Contact us", href: "/contact" },
    },
  ],
};

const LEGAL_HUB: PageDoc = {
  _type: "page",
  _id: "page.legal",
  slug: "legal",
  path: "/legal",
  title: "Legal",
  seo: { title: "Legal", description: "Terms, privacy, data processing and cookies." },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      tone: "default",
      eyebrow: "Company",
      title: "Legal",
      body: "Terms, privacy, data processing and cookies from Figentra Technologies FZ-LLC, which operates Academorix. Each document is pending legal review, and the English version prevails.",
      visual: "none",
    },
    {
      _type: "linkGrid",
      _key: "docs",
      anchor: "docs",
      eyebrow: "Documents",
      title: "Our legal documents",
      titleMark: "legal",
      columns: 2,
      items: [
        ...LEGAL.map((l) => ({
          title: l.title,
          body: l.summary,
          href: `/legal/${l.slug}`,
          icon: "file" as const,
          badge: "Draft",
        })),
        {
          title: "Trust center",
          body: "Security practices, data residency, sub-processors and the certification roadmap.",
          href: "/trust",
          icon: "shield" as const,
        },
      ],
    },
  ],
};

export const DOCS: AnyDoc[] = [RESOURCES_HUB, ...HUBS, LEGAL_HUB];
