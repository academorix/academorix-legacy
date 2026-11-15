/**
 * Documents of the "library" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 * No board was drawn for these pages yet (the resources designs come in a later canvas drop): they
 * keep the kit's look and do what they did before, with the 15 Nov clean-up (PAGE-TYPES section
 * 6, "no thin pages"; rules in `../../collections.ts`):
 *
 * - `/resources` (`page.resources`) is the one hub. A type with fewer than six published items has
 *   no index page: its items are a shelf here (`libraryShelf`, anchored `#<hub>`) and its index
 *   address redirects to that shelf. A type with six or more keeps its index; its shelf shows the
 *   newest three and links there. "Just published" (`libraryLatest`) left the hub: the shelves
 *   list every item it showed. The hero's "Help center" button left too (a button cannot say it
 *   opens a new tab); the Help Centre stays a card of "Everything in one place".
 * - `/resources/<hub>` (the seven `resource` documents of `docs/resources.ts`) stay in the content
 *   model with their closing band. Those not served as a page carry `noIndex` (out of the sitemap,
 *   `/llms.txt` and the facts page): a type below six items, case studies and webinars (withdrawn
 *   until real content exists; their addresses redirect to `/resources`) and the help center (the
 *   Help Centre app replaces it; its addresses redirect there).
 * - `/legal` (`page.legal`, was in `docs/pages.ts`): the same hero and cards, the cards gain a
 *   heading. The legal documents themselves are unchanged (`docs/legal.ts`, drawn by the core `prose` section).
 *
 * Every earlier word is kept where the section is still true, so the Arabic and Russian
 * dictionaries keep matching. No price or count is typed here.
 */
import { TRIAL_DAYS } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF, STATUS_URL } from "../../../site";
import { COLLECTIONS, collectionOfHub, hubHref, hubMode, itemsOf } from "../../collections";
import { LOCAL_LIBRARY } from "../../library";
import type {
  AnyDoc,
  CtaSection,
  LibraryCollection,
  LibraryDoc,
  PageDoc,
  ResourceDoc,
  ShelfCollection,
} from "../../schema";
import { LEGAL } from "../legal";
import { RESOURCES, RESOURCE_ICONS } from "../resources";

/** How many items a collection has in the snapshot (the seed), in English. */
const countOf = (collection: LibraryCollection): number =>
  itemsOf(collection, LOCAL_LIBRARY[COLLECTIONS[collection].type].en as readonly LibraryDoc[])
    .length;

/** Where a collection is listed: its own index, its shelf on the hub, or the Help Centre. */
const listed = (collection: LibraryCollection): string => hubHref(collection, countOf(collection));

/** The earlier hub document of a collection (its title and summary are the shelf's words). */
const hubDoc = (collection: LibraryCollection): ResourceDoc =>
  RESOURCES.find((r) => r.slug === COLLECTIONS[collection].hub)!;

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

/**
 * The seven hubs: the earlier documents, each now closing with a band. Only a type with an index
 * of its own is served as a page; the others stay in the content model with `noIndex`.
 */
const HUBS: ResourceDoc[] = RESOURCES.map((r) => {
  const collection = collectionOfHub(r.slug);
  const served = collection ? hubMode(collection, countOf(collection)) === "index" : true;
  return {
    ...r,
    seo: served ? r.seo : { ...r.seo, noIndex: true },
    sections: [...r.sections, r.slug === "help" ? HELP_CTA : HUB_CTA],
  };
});

/** One type of the library on the hub: the earlier hub's title and summary over its items. */
const shelf = (
  collection: ShelfCollection,
  tone: "default" | "muted",
  allLabel?: string,
): PageDoc["sections"][number] => {
  const hub = hubDoc(collection);
  return {
    _type: "libraryShelf",
    _key: `shelf-${collection}`,
    anchor: COLLECTIONS[collection].hub,
    tone,
    title: hub.title,
    lede: hub.summary,
    collection,
    ...(allLabel ? { allLabel } : {}),
  };
};

/**
 * The hub's directory: the four types, the Help Centre (an outside link to the Help Centre app,
 * named as in the menus and the footer) and the status page.
 */
const DIRECTORY = (["guides", "blog", "templates", "changelog", "help"] as const).map((c) => {
  const hub = hubDoc(c);
  return {
    title: c === "help" ? "Help centre" : hub.title,
    body: hub.summary,
    href: listed(c),
    icon: RESOURCE_ICONS[hub.slug],
  };
});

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
      ctas: [{ label: "Changelog", href: listed("changelog"), variant: "secondary" }],
    },
    {
      _type: "linkGrid",
      _key: "all",
      anchor: "all",
      eyebrow: "The library",
      title: "Everything in one place",
      titleMark: "one place",
      // Six cards: two rows of three.
      columns: 3,
      items: [
        ...DIRECTORY,
        {
          title: "System status",
          body: "Live uptime and incident history for the app and the console.",
          href: STATUS_URL,
          icon: "pulse" as const,
        },
      ],
    },
    // PAGE-TYPES section 6: playbooks first, then articles, templates and what's new.
    shelf("guides", "muted"),
    shelf("blog", "default"),
    shelf("templates", "muted"),
    shelf("changelog", "default", "What shipped lately"),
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
