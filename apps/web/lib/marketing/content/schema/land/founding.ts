/**
 * New section types of the "founding" area of the 2026-11 redesign (`/founding`, the founding
 * academies offer). Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/founding.ts` and drawn by
 * `apps/web/components/land/sections/founding/`.
 *
 * Numbers are never typed: the offer's price, list price, months, places and closing date come
 * from the price book and the offer in `@academorix/domain` (`FOUNDING_OFFERS.founding_2026`).
 * Words carry `{tokens}` the components fill: `{price}` (founding price a month), `{list}` (Pro's
 * list price a month), `{saving}`, `{plan}`, `{months}`, `{places}`, `{date}` (closing date),
 * `{trialDays}`, `{left}` (places left: only where the server returns a number, never guessed),
 * `{athletes}`, `{branches}`, `{staff}`, `{credits}`, `{storage}`, `{sar}`, `{usd}`, `{freeMonths}`
 * (months free on yearly billing) and, in the form's hint, `{max}`.
 */
import type { Cta, LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { PhotoRef, ProductShot } from "../land";

/** One labelled line of the offer card or the terms (`{tokens}` filled from the offer). */
export interface FoundingTerm {
  icon?: IconKey;
  label: string;
  /** The value (the card) or the bold start of the line (the terms). */
  value: string;
  /** The rest of a terms line, after the bold start. */
  body?: string;
}

/**
 * The words of the home page's announcement bar (`founding/home-bar.tsx`), kept with the offer so
 * one document holds every founding word.
 */
export interface FoundingBarCopy {
  /** The chip, e.g. "Founding". */
  chip: string;
  /** "Founding academies: Pro at {price} a month for {months} months, by invitation." */
  text: string;
  /** "{left} places left." Shown only when the server returns a number. */
  placesLeft: string;
  link: LinkRef;
  /** Accessible name of the region. */
  label: string;
  /** Accessible name of the close button. */
  dismiss: string;
}

/** The words of the callout above the Pro card on `/pricing` (`founding/pricing-callout.tsx`). */
export interface FoundingCalloutCopy {
  chip: string;
  /** "{price} a month for {months} months". */
  title: string;
  /** "By invitation, {plan} only." */
  body: string;
  /** "{left} places left." Shown only when the server returns a number. */
  placesLeft: string;
  link: LinkRef;
}

/**
 * `foundingHero` — the offer: the page title, its points and the offer card (price, terms, the
 * apply action), pictures of academies like the visitor's, and the closed states that replace it
 * once the places are taken or the closing date has passed.
 */
export interface FoundingHeroSection extends SectionBase {
  _type: "foundingHero";
  title: string;
  body: string;
  /** Chip beside the eyebrow: "{places} places". */
  placesChip: string;
  points: string[];
  links?: LinkRef[];
  card: {
    /** "Founding price". */
    badge: string;
    /** "a month, before VAT". */
    perMonth: string;
    /** "List price {list}". */
    listPrice: string;
    terms: FoundingTerm[];
    /** "{left} of {places} places left". Shown only when the server returns a number. */
    placesLeft: string;
    /** "Counted by our system". */
    placesSource: string;
    apply: LinkRef;
    note: string;
  };
  photos?: PhotoRef[];
  /** Accessible name of the pictures strip. */
  photosLabel?: string;
  /**
   * Set by an editor once all places are held (granted offers plus open invitations). The site
   * cannot count them itself; while unset the offer is open until the closing date.
   */
  placesTaken?: boolean;
  closed: {
    /** The chip beside the eyebrow, "Closed". */
    chip: string;
    full: {
      title: string;
      titleMark?: string;
      body: string;
      invitedTitle: string;
      invitedBody: string;
      invitedNote: string;
    };
    ended: { title: string; titleMark?: string; body: string };
    actions: Cta[];
  };
  bar: FoundingBarCopy;
  callout: FoundingCalloutCopy;
}

/** `foundingBenefits` — what founding academies get: cards beside a shot of the plan step. */
export interface FoundingBenefitsSection extends SectionBase {
  _type: "foundingBenefits";
  items: {
    icon?: IconKey;
    title: string;
    body: string;
    /** Show the hosting country's flag (Qatar) before the title (data residency). */
    hostingFlag?: boolean;
    /**
     * The field's name before ACA-2108, still in a dataset imported earlier: read as `hostingFlag`
     * (`showsHostingFlag`) until the import replaces it.
     */
    uae?: boolean;
  }[];
  shot?: ProductShot;
}

/** `foundingTerms` — the plain terms, one line each, the same list the system enforces. */
export interface FoundingTermsSection extends SectionBase {
  _type: "foundingTerms";
  title: string;
  rows: FoundingTerm[];
}

/**
 * `foundingApply` — the application: what happens next beside the form. The form posts to the
 * demo form endpoint (`/api/forms/demo`) with the Pro plan and a founding marker; labels the
 * demo form shares come from `siteSettings.forms`. Not drawn once the offer has closed.
 */
export interface FoundingApplySection extends SectionBase {
  _type: "foundingApply";
  title: string;
  nextTitle: string;
  next: string[];
  /** "If the places run out before we reply, we tell you by email." */
  notice: string;
  /** "{left} of {places} places left." Shown before the notice only when the server returns a number. */
  noticePlaces: string;
  /** "Not ready to apply?" */
  trialPrompt: string;
  trial: LinkRef;
  form: {
    title: string;
    size: string;
    /** "Choose all that apply". */
    sportsHint: string;
    /** Registry sport keys offered as chips ("other" is added). */
    sports: string[];
    today: string;
    todayOptions: { id: string; label: string }[];
    whyNow: string;
    whyNowPlaceholder: string;
    whyNowHint: string;
    /** Shown after an optional field's label: "(optional)". */
    optional: string;
    consent: string;
    /** The error when the consent box is left empty. */
    consentError: string;
    submit: string;
    submitNote: string;
    /** The privacy line under the form; `{link}` is replaced by `privacy`. */
    privacyNote: string;
    privacy: LinkRef;
    /** Accessible name of the close button of a list opened as a sheet at phone width. */
    close: string;
    /** A searched list with no option for what was typed: "No matches for “{query}”" (the demo picker's word). */
    noMatches: string;
  };
  success: {
    chip: string;
    /** "Reference {ref}" beside the chip, shown only when the server returns the request's reference. */
    reference?: string;
    title: string;
    titleMark?: string;
    /** `{email}` is filled in. */
    body: string;
    next: string[];
    link: LinkRef;
  };
}

/** `foundingFaq` — the questions before applying, the head on the reading-start side. */
export interface FoundingFaqSection extends SectionBase {
  _type: "foundingFaq";
  title: string;
  /** "Something else?" before the help link. */
  help?: string;
  helpLink?: LinkRef;
  items: { q: string; a: string }[];
  structuredData?: boolean;
}

export type LandFoundingSection =
  | FoundingHeroSection
  | FoundingBenefitsSection
  | FoundingTermsSection
  | FoundingApplySection
  | FoundingFaqSection;
