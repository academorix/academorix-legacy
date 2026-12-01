/**
 * Section types of "How academies are verified" (`/trust/how-academies-are-verified`, ACA-2323,
 * design "Academy Verification Marks"). Each section is `{ _type, _key, ...fields }` extending
 * `SectionBase`; drawn by `apps/academorix/landing/src/components/land/sections/verification/`.
 *
 * The page shows the four marks the product names (boards VerifyMap, VerifiedMarks, MarkPopovers,
 * AcademyVerification): Verified academy, Verified coach, Identity checked and Guardian verified.
 * They are four marks for four subjects, not levels of one academy. Every word a visitor reads is a
 * field here (the drawn product mocks included), so the Arabic and Russian dictionaries translate
 * it; a field named `kind` or `frame` is an identifier and is never translated.
 */
import type { Cta, SectionBase } from "../core.constant";

/** Which of the four marks. The shield's drawing follows it (`VerifyMark`). */
export type VerifyMarkKind = "academy" | "coach" | "identity" | "guardian";

/** A mark with its name beside it (a mark is never shown without its name). */
export interface VerifyMarkName {
  kind: VerifyMarkKind;
  name: string;
}

/** The example academy card of the hero: a sample, labelled as one. */
export interface VerifyHeroExample {
  /** The picture in words (`role="img"`). */
  label: string;
  name: string;
  place: string;
  mark: string;
  date: string;
  /** "Example academy · sample data". */
  sample: string;
}

/**
 * `verifyHero` — the page's opening: eyebrow, the title with its marked word, the lead, two
 * actions, the row of the four marks with their names, and the example academy card.
 */
export interface VerifyHeroSection extends SectionBase {
  _type: "verifyHero";
  title: string;
  body: string;
  primary?: Cta;
  secondary?: Cta;
  /** Accessible name of the row of marks. */
  marksLabel: string;
  marks: VerifyMarkName[];
  example: VerifyHeroExample;
}

/** One mark: its job and the same four facts for each (VerifyMap: obtained, seen by, renewed, lost). */
export interface VerifyMarkCard {
  kind: VerifyMarkKind;
  name: string;
  /** Who carries it ("For the academy"). */
  for: string;
  job: string;
  /** One line is drawn as a sentence, several as a list. */
  checked: string[];
  seenBy: string;
  renewed: string;
  off: string;
}

/**
 * `verifyMarks` — the four marks as cards, each with the four facts, and the strip of how they fit
 * together (the people's marks under the academy's).
 */
export interface VerifyMarksSection extends SectionBase {
  _type: "verifyMarks";
  /** The four fact words, in the order checked, seen by, renewed, off. */
  labels: { checked: string; seenBy: string; renewed: string; off: string };
  items: VerifyMarkCard[];
  fit?: {
    label: string;
    inputs: (VerifyMarkName & { text: string })[];
    output: VerifyMarkName & { text: string };
  };
}

/** One of the academy's five checks; `kind` picks its pictogram. */
export interface VerifyCheck {
  kind: "business" | "owner" | "licence" | "safeguarding" | "staff";
  title: string;
  body: string;
  /** What families never see of it ("Never shown: …"). */
  neverShown?: string;
}

/** The console's Verified academy steps, drawn as a sample that ticks one to five. */
export interface VerifyChecksDemo {
  /** The picture in words (`role="img"`). */
  label: string;
  /** The window's title line ("Settings › Verification › Verified academy"). */
  bar: string;
  steps: string;
  done: string;
  rows: { label: string; status: string }[];
  mark: string;
  markNote: string;
  sample: string;
  replay: string;
}

/** `verifyChecks` — the five things that have to be true, beside the console's steps. */
export interface VerifyChecksSection extends SectionBase {
  _type: "verifyChecks";
  items: VerifyCheck[];
  demo: VerifyChecksDemo;
}

/** One step of a mark's life; `kind` is what the node shows (no mark yet, the mark, removed). */
export interface VerifyLifeStep {
  kind: "waiting" | "on" | "off";
  title: string;
  body: string;
  chip: string;
}

/** `verifyLifecycle` — checked, shown, checked again, off, back on: five nodes on one track. */
export interface VerifyLifecycleSection extends SectionBase {
  _type: "verifyLifecycle";
  steps: VerifyLifeStep[];
  /** The line under the track ("The same cycle runs for a Verified coach …"). */
  loop?: string;
}

/** `verifyPromises` — the three statements that are always true, on the inverse ground. */
export interface VerifyPromisesSection extends SectionBase {
  _type: "verifyPromises";
  items: { kind: "document" | "rights" | "off"; title: string; body: string }[];
}

/** A side note beside a drawn screen: the mark, its name and where it shows. */
export interface VerifyPlaceNote extends VerifyMarkName {
  body: string;
}

interface VerifyPlaceBase {
  label: string;
  /** The drawn screen in words (`role="img"`). */
  alt: string;
  notes: VerifyPlaceNote[];
  /** "Example academy · sample names". */
  sample: string;
}

/** The academy's own site: the Verified academy chip, its "What this means" and coach cards. */
export interface VerifyPlaceSite extends VerifyPlaceBase {
  frame: "site";
  url: string;
  academy: string;
  chip: string;
  nav: string[];
  popTitle: string;
  popBody: string;
  /** The popover's link words (drawn, not a link: the screen is a picture). */
  popLink: string;
  /** `chip` set: the coach carries the Verified coach mark. */
  coaches: { name: string; role: string; chip?: string }[];
}

/** The family app: the academy page, sessions with verified coaches, the registration step. */
export interface VerifyPlaceApp extends VerifyPlaceBase {
  frame: "app";
  academy: string;
  chip: string;
  place: string;
  sessions: { title: string; line: string; coach: string }[];
  step: string;
}

/** The staff view: a guardian's profile and the release card the coach on duty sees. */
export interface VerifyPlaceStaff extends VerifyPlaceBase {
  frame: "staff";
  bar: string;
  name: string;
  sub: string;
  chip: string;
  facts: { label: string; value: string }[];
  release: { label: string; chip: string; note: string };
}

export type VerifyPlace = VerifyPlaceSite | VerifyPlaceApp | VerifyPlaceStaff;

/**
 * `verifyPlaces` — where each mark shows: tabs over three drawn screens with their notes, then the
 * table of every mark (the words of the screens, for reading and for screen readers).
 */
export interface VerifyPlacesSection extends SectionBase {
  _type: "verifyPlaces";
  tabsLabel: string;
  tabs: VerifyPlace[];
  table: {
    caption: string;
    columns: string[];
    /** `cells[0]` is the mark's name. */
    rows: { kind: VerifyMarkKind; cells: string[] }[];
  };
}

/** A drawing of the product's mark popover (board MarkPopovers). */
export interface VerifyPopover {
  kind: VerifyMarkKind;
  /** The picture in words. */
  label: string;
  title: string;
  meaning: string;
  checkedLabel: string;
  checked: string[];
  /** "Confirmed by {who} on 10 Nov 2026": `{who}` is set in bold. */
  by: string;
  who: string;
  benefit: string;
  caption: string;
}

/** `verifyMeaning` — what a family sees on a mark, and what happens when a check lapses. */
export interface VerifyMeaningSection extends SectionBase {
  _type: "verifyMeaning";
  items: VerifyPopover[];
  lapsed: {
    label: string;
    name: string;
    role: string;
    family: string;
    chip: string;
    staff: string;
    caption: string;
  };
}

export type LandVerificationSection =
  | VerifyHeroSection
  | VerifyMarksSection
  | VerifyChecksSection
  | VerifyLifecycleSection
  | VerifyPromisesSection
  | VerifyPlacesSection
  | VerifyMeaningSection;
