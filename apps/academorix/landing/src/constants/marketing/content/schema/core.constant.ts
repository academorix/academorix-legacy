/**
 * Core content model for the marketing site — shaped like the Sanity documents it will
 * become. Every field is plain and serialisable: strings, numbers, arrays, `{ src, alt }`
 * images and references by slug. No JSX, no functions, no class instances.
 *
 * A section is `{ _type, _key, ...fields }`; `SectionRenderer` maps `_type` to a component.
 * Area-specific sections (home, sports, safety, AI, solutions) live beside this file and
 * are unioned in `./index.ts`.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { IconKey } from "./icons.constant";
import type { PhotoRef, ProductShot } from "./land.constant";
import type { DemoBookingCopy } from "./land/demo.constant";

export interface Seo {
  title: string;
  description: string;
  /** Keep out of the sitemap and add `noindex` (stubs that have no real content yet). */
  noIndex?: boolean;
  /** Share image authored in Sanity. Coded OG images are used when absent. */
  ogImage?: SanityImageRef;
}

/**
 * A Sanity image field (asset reference + the editor's hotspot/crop) with required alt text.
 * Resolve it with `urlFor()` from `lib/sanity/image`. Only Sanity content carries one.
 */
export interface SanityImageRef {
  asset?: { _ref: string };
  hotspot?: { x: number; y: number; height: number; width: number };
  crop?: { top: number; bottom: number; left: number; right: number };
  alt: string;
}

export interface ImageRef {
  src: string;
  alt: string;
}

export interface LinkRef {
  label: string;
  href: string;
}

export interface Cta extends LinkRef {
  /** Brand rule: at most one `primary` (volt) action per view. */
  variant?: "primary" | "secondary" | "tertiary";
}

/** Visual key for a sport surface pattern (drawn in the 24-grid grammar). */
export type PatternKey =
  | "pitch"
  | "lanes"
  | "tennisCourt"
  | "basketballCourt"
  | "mat"
  | "track"
  | "floor"
  | "grid";

/** Section colour field. `night` renders the section in the dark theme regardless of page theme. */
export type Tone = "default" | "muted" | "night";

/** Fields every section shares. `title` is a display headline; `titleMark` is a substring painted in the mark colour. */
export interface SectionBase {
  _key: string;
  /** In-page anchor (`#anchor`). */
  anchor?: string;
  eyebrow?: string;
  title?: string;
  titleMark?: string;
  lede?: string;
  tone?: Tone;
}

export interface HeroSection extends SectionBase {
  _type: "hero";
  title: string;
  body: string;
  ctas?: Cta[];
  bullets?: string[];
  /** Badge shown above the headline, e.g. "New". */
  badge?: string;
  pictogram?: PictogramName;
  pattern?: PatternKey;
  /** Which illustrative mockup to show on the right. */
  visual?: "none" | "phoneCoach" | "phoneFamily" | "phoneAthlete" | "pictogram";
  /** A product shot beside the words (the 2026-11 design); it replaces `visual`. */
  shot?: ProductShot;
  /** A library photo beside the words; with a `shot` too, the photo sits behind it. */
  photo?: PhotoRef;
  /** One quiet line under the actions ("The trial needs no card."). */
  note?: string;
}

export interface FactsSection extends SectionBase {
  _type: "facts";
  items: { value: string; label: string }[];
}

export interface FeatureItem {
  title: string;
  body: string;
  icon?: IconKey;
  pictogram?: PictogramName;
  badge?: string;
  href?: string;
}

export interface FeatureGridSection extends SectionBase {
  _type: "featureGrid";
  items: FeatureItem[];
  columns?: 2 | 3 | 4;
  link?: LinkRef;
}

export interface AudienceGridSection extends SectionBase {
  _type: "audienceGrid";
  items: {
    who: string;
    headline: string;
    points: string[];
    icon: IconKey;
    where: string;
    href: string;
  }[];
}

export interface FaqSection extends SectionBase {
  _type: "faq";
  items: { q: string; a: string }[];
  /** Emit FAQPage JSON-LD for these questions (one per page). */
  structuredData?: boolean;
}

export interface CtaSection extends SectionBase {
  _type: "cta";
  title: string;
  body: string;
  primary: Cta;
  secondary?: Cta;
  /** One fine line under the actions ("The trial needs no card."). */
  fine?: string;
}

/** One block of running text. Paragraphs render first, then the bullets. */
export interface ProseBlock {
  heading?: string;
  /** In-page anchor for the heading (`#anchor`); a block with one is listed in the contents. */
  anchor?: string;
  /** Render the block in a box (a summary or a notice). */
  boxed?: boolean;
  paragraphs: string[];
  bullets?: string[];
}

export interface ProseSection extends SectionBase {
  _type: "prose";
  /** When set, a contents list (this label) links to every block that has an `anchor`. */
  tocLabel?: string;
  blocks: ProseBlock[];
}

/**
 * `accountDeletionRequest` — the delete-account page's form (ACA-2557, Legal v2.2 T10): the visitor
 * types the address of their account and gets a single-use link that opens `/delete-account/<token>`.
 * Every word is a field, so the page's dictionaries translate it like the rest of the document.
 */
export interface AccountDeletionRequestSection extends SectionBase {
  _type: "accountDeletionRequest";
  title: string;
  body: string;
  emailLabel: string;
  emailPlaceholder: string;
  submit: string;
  /** One quiet line beside the button. */
  note: string;
  sentTitle: string;
  /** `{email}` is the address typed. */
  sentBody: string;
  /** Back to an empty form from the sent view. */
  again: string;
  invalidEmail: string;
  /** `{seconds}` is the wait left. */
  limited: string;
  failed: string;
}

export interface LinkGridSection extends SectionBase {
  _type: "linkGrid";
  items: {
    title: string;
    body: string;
    href: string;
    badge?: string;
    icon?: IconKey;
    pictogram?: PictogramName;
  }[];
  columns?: 2 | 3 | 4;
}

export interface TableSection extends SectionBase {
  _type: "table";
  caption: string;
  columns: string[];
  rows: string[][];
  note?: string;
}

export interface StatsSection extends SectionBase {
  _type: "stats";
  items: { value: string; label: string }[];
  /** Required honesty note, e.g. "Illustrative example — not a measured result." */
  note: string;
}

/** A cell in a comparison table: a verdict (rendered icon + word) or free text. */
export type ComparisonCell = "yes" | "no" | "partial" | { text: string };

export interface ComparisonSection extends SectionBase {
  _type: "comparison";
  columns: { key: string; label: string; highlight?: boolean }[];
  rows: { feature: string; values: ComparisonCell[] }[];
  note?: string;
}

/**
 * The signed testimonial and logo consent form behind a real quote (ACA-124; the form is
 * `apps/academorix/docs/src/internal/policies/legal/testimonial-consent.en.md`).
 */
export interface TestimonialConsent {
  /** Where the signed form is filed, e.g. its e-signature request id. Never a person's name. */
  reference: string;
  /** The day the form was signed, `YYYY-MM-DD`. A missing, malformed or future date hides the quote. */
  signedOn: string;
}

/** The words of one quote and who said them. */
export interface TestimonialWords {
  quote: string;
  name: string;
  role: string;
}

/** A real quote: shown only with its signed consent on file. */
export interface ConsentedTestimonial extends TestimonialWords {
  consent: TestimonialConsent;
  illustrative?: false;
}

/** An invented example: shown with a visible "Illustrative" label, never as a real academy's words. */
export interface IllustrativeTestimonial extends TestimonialWords {
  illustrative: true;
  consent?: undefined;
}

/**
 * One quote: either backed by a signed consent, or marked illustrative. An item with neither is
 * never shown (`publishableTestimonials` in `src/functions/marketing/testimonial-consent.function.ts`).
 */
export type TestimonialItem = ConsentedTestimonial | IllustrativeTestimonial;

export interface TestimonialsSection extends SectionBase {
  _type: "testimonials";
  /** Each item carries its signed `consent` or `illustrative: true`; anything else is never drawn. */
  items: TestimonialItem[];
  note?: string;
}

export interface PricingTeaserSection extends SectionBase {
  _type: "pricingTeaser";
  link: LinkRef;
}

export interface AppShowcaseSection extends SectionBase {
  _type: "appShowcase";
  /** Accessible name of the carousel. */
  carouselLabel: string;
  /** One slide per persona; the phone screen for each persona is coded. */
  slides: {
    persona: "coach" | "family" | "athlete";
    title: string;
    caption: string;
    screenLabel: string;
  }[];
}

/** A row of chips linking to anchors further down the page (`href: "#schedule"`). */
export interface AnchorNavSection extends SectionBase {
  _type: "anchorNav";
  /** Accessible name of the navigation, e.g. "Feature areas". */
  label: string;
  items: LinkRef[];
}

/**
 * Book-a-demo layout: the pitch and "what to expect" on the start side, the demo request form
 * on the end side. `?plan=` on the URL preselects the plan the visitor came from.
 */
export interface DemoBookingSection extends SectionBase {
  _type: "demoBooking";
  title: string;
  body: string;
  expectTitle: string;
  expect: string[];
  /** The 2026-11 design's words around the form (next steps, done and failed states). */
  booking?: DemoBookingCopy;
}

/**
 * `appBeta` — the mobile apps on `/download`: the store buttons, and the beta sign-up form
 * (TestFlight / Google Play testing) posted to `/api/forms/beta`. Form copy is
 * `siteSettings.forms.beta`.
 */
export interface AppBetaSection extends SectionBase {
  _type: "appBeta";
  title: string;
  body: string;
  /** Points shown beside the form. */
  points: string[];
}

/** One of the four places Academorix installs from (ids fixed in code). */
export interface AppPlatformCopy {
  _key?: string;
  platform: "mac" | "windows" | "ios" | "android";
  /** "Mac", "iPhone and iPad". */
  name: string;
  /** Who it is for, one line. */
  audience: string;
  /** System requirements, one line. */
  requirements: string;
}

/**
 * `appDownloads` — the top of `/download`: a button for the visitor's own device first, then all
 * four platforms with their requirements, what the app gives you and a first-launch note. Links
 * come from the site config (`APP_LINKS`, `getDownloadLinks`), never from content; a desktop app
 * with no public installer says `comingSoon` and offers `notify` (the beta form on this page).
 * Store button names are `siteSettings.labels.store`.
 */
export interface AppDownloadsSection extends SectionBase {
  _type: "appDownloads";
  title: string;
  /** Heading for a recognised device: `{platform}`. */
  leadTitle: string;
  /** Heading and line while the device is unknown (or has no app, e.g. Linux). */
  leadFallback: string;
  leadFallbackBody: string;
  platforms: AppPlatformCopy[];
  /** Desktop button: `{platform}`. */
  download: string;
  comingSoon: string;
  /** Desktop button while there is no installer: opens the form on this page. */
  notify: string;
  requirementsLabel: string;
  benefitsTitle: string;
  /** Two or three lines. */
  benefits: string[];
  firstLaunchTitle: string;
  firstLaunch: string[];
}

/**
 * `desktopDownloads` — the desktop console's installers on `/download`, with their SHA-256
 * checksums, read from the newest production release on our download host
 * (`src/functions/marketing/desktop-release.function.ts`).
 */
export interface DesktopDownloadsSection extends SectionBase {
  _type: "desktopDownloads";
  title: string;
  body: string;
  /** Label before each installer's checksum, e.g. "SHA-256". */
  checksumLabel: string;
  /** Shown instead of the installers while no production release exists. */
  unavailable: string;
}

export type CoreSection =
  | HeroSection
  | AppBetaSection
  | AppDownloadsSection
  | DesktopDownloadsSection
  | AnchorNavSection
  | DemoBookingSection
  | FactsSection
  | FeatureGridSection
  | AudienceGridSection
  | FaqSection
  | CtaSection
  | ProseSection
  | AccountDeletionRequestSection
  | LinkGridSection
  | TableSection
  | StatsSection
  | ComparisonSection
  | TestimonialsSection
  | PricingTeaserSection
  | AppShowcaseSection;
