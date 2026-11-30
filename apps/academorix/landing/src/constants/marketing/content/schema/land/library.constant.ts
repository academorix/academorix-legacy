/**
 * New section types of the "library" area of the 2026-11 redesign (`/resources`, the resource
 * hubs, the article, playbook and template pages, `/legal`), canvas v43 boards LandResources,
 * LandResourcesChangelog, LandArticle, LandPlaybook and LandTemplateDetail. Each is
 * `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/library.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/library/`.
 *
 * The hubs keep the earlier `libraryList` type (`../library.constant.ts`); its presentation is this area's.
 * The library documents themselves (posts, guides, templates, changelog entries) are unchanged:
 * what the boards add around them (covers, figures inside an article, a playbook's screens, a
 * template's pages) is the `libraryKit` section on `/resources`, keyed by each document's slug.
 */
import type { LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ProductShot } from "../land.constant";
import type { LibraryCollection } from "../library.constant";

/**
 * `libraryLatest` — the newest documents across some collections of the resource library (the
 * Resources page's "new in the library" row): one link card each, newest first. Draws nothing
 * while those collections are empty. The changelog is not offered (its entries have no page), and
 * neither should a withdrawn collection or the help articles be (`collections.ts`).
 */
export interface LibraryLatestSection extends SectionBase {
  _type: "libraryLatest";
  collections: Exclude<LibraryCollection, "changelog">[];
  /** How many cards, 3 by default (one row on a wide screen). */
  limit?: number;
  /** A quiet link under the cards (e.g. "What shipped lately" → the changelog). */
  link?: LinkRef;
}

/** The library types that can have an index page of their own (PAGE-TYPES section 6). */
export type ShelfCollection = "blog" | "guides" | "templates" | "changelog";

/**
 * `libraryShelf` — one type of the library on the `/resources` hub. Below the threshold
 * (`OWN_INDEX_MIN_ITEMS` in `collections.ts`) it lists every item and the type's index address
 * redirects to it (`/resources#<hub>`, an anchor the section always carries); from the threshold
 * on, it shows the newest `limit` items and `allLabel` links to the type's own index. Templates
 * draw as their first page with the formats; the changelog as release cards with a screen.
 * Draws nothing while the type is empty.
 */
export interface LibraryShelfSection extends SectionBase {
  _type: "libraryShelf";
  collection: ShelfCollection;
  /** How many of the newest items show (every item below the threshold; 3 by default above it). */
  limit?: number;
  /** The quiet link to the type's own index page, shown only when it has one. */
  allLabel?: string;
  /** Quiet links beside the heading ("All templates", "See the changelog", "RSS"). */
  links?: LinkRef[];
}

/* ------------------------------------------------------------------------------------ kit */

/** A brand illustration of `@academorix/brand/illustrations`, by its name. */
export type LibraryArt = string;

/**
 * How a library document is pictured on cards and at the top of its page (board "covers"): a
 * brand illustration on the night or the pale lime panel, or a captured picture (a template's
 * first page, a screen) on the tray.
 */
export interface LibraryCover {
  /** The document's slug (a post, a guide or a template). */
  slug: string;
  tone: "night" | "lime" | "tray";
  /** The illustration on a night or lime cover. */
  art?: LibraryArt;
  /** The template's first page or a screen, on a tray cover. */
  shot?: ProductShot;
  /** The small label on the cover ("Article · Planning"). */
  label: string;
  /** The document's subject, as the pill above an article's title and in its breadcrumb. */
  category?: string;
  /** "Filed under" chips at the end of an article (words only). */
  tags?: string[];
  /** The featured playbook only: the words drawn large on its cover, with the marked word. */
  coverTitle?: string;
  coverMark?: string;
}

/** One block placed inside an article's running text, after its `after`-th section (0 = intro). */
export type ArticleInsert =
  | {
      _key: string;
      kind: "shot";
      after: number;
      shot: ProductShot;
      /** The caption's first line, in bold; `shot.caption` is the line under it. */
      captionTitle?: string;
    }
  | { _key: string; kind: "quote"; after: number; text: string; by?: string }
  | { _key: string; kind: "checklist"; after: number; title: string; items: string[] }
  | {
      _key: string;
      kind: "template";
      after: number;
      /** A template's slug; its title, first page and formats come from the template. */
      template: string;
      body: string;
    };

/** The closing band of one page: its own words over the hub's actions. */
export interface LibraryBand {
  eyebrow?: string;
  title: string;
  titleMark?: string;
  body: string;
}

/** "Keep going": the cards under an article, a playbook or a template. */
export interface LibraryRelated {
  eyebrow?: string;
  title: string;
  titleMark?: string;
  /** Slugs of posts, guides or templates, in order. */
  items: string[];
}

export interface LibraryArticleExtra {
  slug: string;
  /** Number the article's sections ("Step 1") above their headings. */
  steps?: boolean;
  inserts?: ArticleInsert[];
  related?: LibraryRelated;
  band?: LibraryBand;
}

export interface LibraryPlaybookStep {
  _key: string;
  /** The screen that does this step in Academorix ("Do this in Academorix"). */
  shot?: ProductShot;
  /** A phone screen: the element lifted out in front of the zoomed phone. */
  lift?: ProductShot;
  /** A template's slug offered at this step (else the first template the step's tasks link to). */
  template?: string;
  /** A Help Centre article for this step, when no template is offered (`path` inside the Help Centre). */
  help?: { label: string; path: string };
}

export interface LibraryPlaybookExtra {
  slug: string;
  /** "About an hour a week". */
  time?: string;
  /** The guide's steps, in the order of its headings. */
  steps?: LibraryPlaybookStep[];
  related?: LibraryRelated;
  band?: LibraryBand;
}

export interface LibraryTemplateExtra {
  slug: string;
  /** How many pages the document has. */
  pages: number;
  /** "A4". */
  paper?: string;
  /** "About an hour to fill in". */
  time?: string;
  /** The hero: the pages fanned out. */
  fan?: ProductShot;
  /** The first page's top corner, small: the template offered at a playbook's step. */
  thumb?: ProductShot;
  /** The first page cut by its card: the template card inside an article. */
  card?: ProductShot;
  /** Every page as it prints, with its caption ("Key dates and programmes"). */
  pageShots?: { _key: string; title: string; shot: ProductShot }[];
  /** What is inside (else the template's own headings). */
  inside?: {
    title: string;
    titleMark?: string;
    items: { _key: string; icon: IconKey; title: string; body: string }[];
  };
  how?: {
    title: string;
    titleMark?: string;
    steps: { _key: string; title: string; body: string }[];
    link?: LinkRef;
  };
  use?: {
    title: string;
    titleMark?: string;
    body: string;
    checks: string[];
    link: LinkRef;
    shot: ProductShot;
  };
  band?: LibraryBand;
}

export interface LibraryReleaseExtra {
  /** The changelog entry's slug. */
  slug: string;
  /** The part of Academorix it is about ("Academorix Pay"). */
  area?: string;
  /** The screen of the release. */
  shot?: ProductShot;
  /** Without a screen: a brand illustration on the tray. */
  art?: LibraryArt;
}

/**
 * `libraryKit` — what the resource pages draw around the library's documents, in one place on the
 * `/resources` document (it draws nothing itself): covers, the words of the article, playbook,
 * template and changelog pages, and each document's extras by slug. The article, playbook and
 * template pages read it from `/resources`.
 */
export interface LibraryKitSection extends SectionBase {
  _type: "libraryKit";
  covers: LibraryCover[];
  words: {
    /** The breadcrumb's first step and the hub's name. */
    resources: string;
    /** The four kinds, as filters, breadcrumb steps and card kinds. */
    articles: string;
    playbooks: string;
    templates: string;
    whatsNew: string;
    /** One item of each kind ("Article", "Playbook", "Template"). */
    article: string;
    playbook: string;
    template: string;
    /** `{count}`. */
    tasks: string;
    /** `{count}`. */
    steps: string;
    /** `{count}` pages; `onePage` for one. */
    pages: string;
    onePage: string;
    /** The formats a template comes in ("Word", "Google Docs", "PDF"). */
    formats: string[];
    allResources: LinkRef;
    /** "Breadcrumb". */
    breadcrumb: string;
  };
  article: {
    contents: string;
    /** On a phone the contents list folds: `{n}`, `{total}` and `{title}` of the section being read. */
    contentsNow: string;
    /** `{percent}` and `{minutes}`. */
    progress: string;
    readingProgress: string;
    share: string;
    /** "Share this article". */
    shareLabel: string;
    copyLink: string;
    copied: string;
    whatsapp: string;
    x: string;
    linkedin: string;
    email: string;
    filedUnder: string;
    /** The pill beside the author ("Academorix team"). */
    team: string;
    /** About the author (the team). */
    authorBio: string;
    useful: string;
    usefulBody: string;
    yes: string;
    no: string;
    thanks: string;
    /** `{n}`. */
    step: string;
    checklist: string;
    useTemplate: string;
    preview: string;
  };
  articles: LibraryArticleExtra[];
  playbook: {
    progress: string;
    /** `{done}` and `{total}`. */
    stepsDone: string;
    /** `{done}` and `{total}`. */
    tasksDone: string;
    saved: string;
    reset: string;
    /** `{step}`. */
    start: string;
    /** `{step}`. */
    continue: string;
    print: string;
    printPlaybook: string;
    done: string;
    /** `{done}` and `{total}`. */
    inProgress: string;
    todo: string;
    doThis: string;
    templateForStep: string;
    getIt: string;
    ticksNote: string;
    /** `{step}`: the list of a step's tasks, for assistive technology. */
    stepTasks: string;
    /** "Steps", "Weeks". */
    stepsLabel: string;
    facts: {
      time: string;
      tasks: string;
      /** `{tasks}` and `{steps}`. */
      tasksValue: string;
      templates: string;
      by: string;
      updated: string;
    };
    /** `{n}`: a step whose heading names none. */
    stepN: string;
  };
  playbooks: LibraryPlaybookExtra[];
  template: {
    previewEyebrow: string;
    previewTitle: string;
    previewMark?: string;
    previewBody: string;
    print: string;
    insideEyebrow: string;
    /** The inside section's title when the template has no words of its own for it. */
    insideTitle: string;
    howEyebrow: string;
    useEyebrow: string;
    moreEyebrow: string;
    moreTitle: string;
    moreMark?: string;
    allTemplates: LinkRef;
    free: string;
    /** `{n}` and `{title}`. */
    pageCaption: string;
    /** `{date}`. */
    updated: string;
    /** `{pages}` and `{paper}`. */
    pagesPaper: string;
    /** Download buttons, `{format}`. */
    downloadFor: string;
    /**
     * The buttons for a template's files (`TemplateDoc.files`), in this order: Word ("Download for
     * Word"), Google Docs, PDF; and the accessible name of the group.
     */
    files?: {
      label: string;
      word: string;
      googleDocs: string;
      pdf: string;
      /** `{ext}` and `{size}` under a button's format ("{ext} · {size}"). */
      meta: string;
      /** `{n}`: a file's size in kilobytes / megabytes. */
      kb: string;
      mb: string;
      /** Under "Google Docs", which has no file ("Opens a copy"). */
      googleDocsMeta: string;
    };
  };
  templates: LibraryTemplateExtra[];
  changelog: {
    latest: string;
    read: string;
    all: string;
    /** "Show releases". */
    filters: string;
    rss: LinkRef;
  };
  releases: LibraryReleaseExtra[];
}

/**
 * `libraryHubTop` — the top of `/resources` (board LandResources): the masthead (h1, lede, search,
 * the kind filters with their counts) over the lead: the featured playbook large, two articles
 * beside it. Search and filters work on the page itself (`/resources?type=…` opens on a filter).
 */
export interface LibraryHubTopSection extends SectionBase {
  _type: "libraryHubTop";
  title: string;
  body: string;
  search: string;
  /** Under the "nothing found" title: what to try, then the suggestions follow. */
  searchEmpty: string;
  /** `{query}`: the title of the empty search ("Nothing found for \"{query}\""). */
  emptyTitle: string;
  /** The one press that clears the search (also the clear button's accessible name). */
  clear: string;
  /** `{kind}` and `{detail}` under a suggestion ("Template, 3 pages"). */
  suggestMeta: string;
  /** The filters' group name ("Show resources"); the first chip's word ("All"). */
  filters: string;
  all: string;
  featured: {
    /** A guide's slug. */
    slug: string;
    pill: string;
    cta: string;
    note: string;
  };
  /** Two article slugs beside the featured playbook. */
  side: string[];
}

/** `libraryMore` — "More to read": every post and guide the lead does not show, two by two. */
export interface LibraryMoreSection extends SectionBase {
  _type: "libraryMore";
  link?: LinkRef;
}

/** `libraryHelp` — the Help Centre band (dark): search, languages and the most read articles. */
export interface LibraryHelpSection extends SectionBase {
  _type: "libraryHelp";
  body: string;
  search: string;
  /** "Most read this month". */
  listTitle: string;
  /** Help Centre articles; `path` inside the Help Centre ("/schedule-and-attendance/registers"). */
  items: { _key: string; title: string; area: string; path: string }[];
  /** The Help Centre's languages, each a link to it in that language. */
  languages: { _key: string; label: string; locale: "en" | "ar" | "ru" }[];
  /** For assistive technology: "Most read Help Centre articles". */
  listLabel: string;
}

/**
 * `libraryNewsletter` — "The academy letter": one email a month (board LandResources, also under
 * each article). The address goes to `/api/forms/newsletter`.
 */
export interface LibraryNewsletterSection extends SectionBase, LibrarySubscribeWords {
  _type: "libraryNewsletter";
  body: string;
}

/** The words of an email sign-up form. */
export interface LibrarySubscribeWords {
  /** The field's label (visible on the changelog, for assistive technology on the letter). */
  label: string;
  placeholder: string;
  submit: string;
  fine: string;
  /** Shown in place of the form once the address is in. */
  done: string;
  /** Under the field when the address is not one. */
  invalid: string;
  /** The states beyond the field (board LandFormStates 9 to 13). */
  states: LibrarySubscribeStates;
}

/** The words of an email sign-up's states: sent, already on the list, an error. */
export interface LibrarySubscribeStates {
  /** For assistive technology while the address goes ("Subscribing"). */
  sending: string;
  /** The title of the sent line (its body is `done`). */
  sentTitle: string;
  alreadyTitle: string;
  /** `{email}` is the address. */
  alreadyBody: string;
  /** Under the field when the server could not take it. */
  error: string;
  retry: string;
}

/**
 * `libraryChangelogTop` — the top of `/resources/changelog` (board LandResourcesChangelog): the
 * h1, lede, subscribe by email or RSS beside the latest release with its screen.
 */
export interface LibraryChangelogTopSection extends SectionBase {
  _type: "libraryChangelogTop";
  title: string;
  body: string;
  subscribe: LibrarySubscribeWords;
}

export type LandLibrarySection =
  | LibraryLatestSection
  | LibraryShelfSection
  | LibraryKitSection
  | LibraryHubTopSection
  | LibraryMoreSection
  | LibraryHelpSection
  | LibraryNewsletterSection
  | LibraryChangelogTopSection;
