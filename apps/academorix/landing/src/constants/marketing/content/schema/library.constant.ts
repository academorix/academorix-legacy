/**
 * The resource library: blog posts and guides, case studies, templates, webinars, help-center
 * articles and changelog entries. Each is its own Sanity document type with a Portable Text
 * `body`, listed on its resource hub (`/resources/<hub>`) by a `libraryList` section and served
 * at `/resources/<hub>/<slug>` (the changelog is one timeline page, no per-entry route).
 *
 * Unlike the page-builder documents, library documents are translated as whole documents: the
 * Arabic version is its own document with the same slug (`post-<slug>-ar`), not a dictionary.
 */
import type { LinkRef, SanityImageRef, SectionBase, Seo } from "./core.constant";

/** A Portable Text span. `marks` holds decorators (`strong`, `em`) and `markDefs` keys. */
export interface RichSpan {
  _type: "span";
  _key: string;
  text: string;
  marks: string[];
}

/** A Portable Text block: paragraphs, headings, quotes and list items. */
export interface RichBlock {
  _type: "block";
  _key: string;
  style: "normal" | "h2" | "h3" | "blockquote";
  listItem?: "bullet" | "number";
  level?: number;
  children: RichSpan[];
  markDefs: { _type: "link"; _key: string; href: string }[];
}

export type RichText = RichBlock[];

interface LibraryBase<T extends string> {
  _type: T;
  _id: string;
  slug: string;
  title: string;
  /** One or two sentences for cards, the meta description fallback and the page lede. */
  summary: string;
  seo: Seo;
  body: RichText;
  /** Set by the loader when a locale has no document of its own and the English one stands in. */
  translationPending?: boolean;
  /** Set by the loader with `translationPending` when the English document stands in (noindex). */
  englishFallback?: boolean;
}

/** `/resources/blog/[slug]` and `/resources/guides/[slug]`. */
export interface PostDoc extends LibraryBase<"post"> {
  kind: "blog" | "guide";
  /** ISO date. */
  publishedAt: string;
  readingMinutes: number;
  author: string;
}

/**
 * `/resources/case-studies/[slug]`. Only `published` ones are listed or served; drafts exist so
 * an illustrative story can be prepared, and must never go live without the academy's consent.
 */
export interface CaseStudyDoc extends LibraryBase<"caseStudy"> {
  status: "draft" | "published";
  academy: string;
  location?: string;
  /** Marks a made-up example: the page says so above the story. */
  illustrative: boolean;
  results?: { value: string; label: string }[];
  publishedAt?: string;
}

/** The template's files, one per format (URLs; each absent until it exists). */
export interface TemplateFiles {
  /** The Word file (`.docx`), resolved from the `files.word` asset in GROQ. */
  word?: string;
  /** The Google Docs copy link ("make a copy"), typed in the Studio. */
  googleDocs?: string;
  /** The PDF for printing, resolved from the `files.pdf` asset in GROQ. */
  pdf?: string;
  /** Each file's size in bytes (the asset's `size`), shown on its button before the click. */
  sizes?: { word?: number; pdf?: number };
}

/** `/resources/templates/[slug]` — the template as rich text, plus its files. */
export interface TemplateDoc extends LibraryBase<"template"> {
  /** e.g. "Planning", "Safeguarding". */
  category: string;
  /** e.g. "Word / Google Docs". */
  format: string;
  updated: string;
  /**
   * The earlier single file, resolved from the `file` asset in GROQ; absent until a file is
   * uploaded. Still served (one "Download for {format}" button) when `files` has none.
   */
  fileUrl?: string;
  /** One file per format: the page draws a button for each one present. */
  files?: TemplateFiles;
  preview?: SanityImageRef;
}

/** `/resources/webinars/[slug]`. No `date` means "date to be confirmed". */
export interface WebinarDoc extends LibraryBase<"webinar"> {
  status: "upcoming" | "recorded";
  /** ISO date-time. */
  date?: string;
  durationMinutes?: number;
  registrationUrl?: string;
  recordingUrl?: string;
  hosts?: string[];
}

export type ChangeType = "new" | "improved" | "fixed";

/** One entry on the `/resources/changelog` timeline (anchor `#<slug>`). */
export interface ChangelogEntryDoc extends LibraryBase<"changelogEntry"> {
  /** ISO date. */
  date: string;
  version: string;
  type: ChangeType;
}

export type HelpCategory = "gettingStarted" | "staff" | "payments" | "guardianApp" | "safety";

/** `/resources/help/[slug]`. */
export interface HelpArticleDoc extends LibraryBase<"helpArticle"> {
  category: HelpCategory;
  updated: string;
}

export interface LibraryTypeMap {
  post: PostDoc;
  caseStudy: CaseStudyDoc;
  template: TemplateDoc;
  webinar: WebinarDoc;
  changelogEntry: ChangelogEntryDoc;
  helpArticle: HelpArticleDoc;
}
export type LibraryType = keyof LibraryTypeMap;
export type LibraryDoc = LibraryTypeMap[LibraryType];

/** Which list a resource hub shows. */
export type LibraryCollection =
  | "blog"
  | "guides"
  | "caseStudies"
  | "templates"
  | "webinars"
  | "help"
  | "changelog";

/** `libraryList` — the documents of one collection, with an empty state. */
export interface LibraryListSection extends SectionBase {
  _type: "libraryList";
  collection: LibraryCollection;
  emptyTitle: string;
  emptyBody: string;
  emptyLink?: LinkRef;
}
