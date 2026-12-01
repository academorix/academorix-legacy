/**
 * New section types of the "company" area of the 2026-11 redesign (`/about`, `/contact`,
 * `/careers`, `/press`). Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/company.ts` and drawn by
 * `apps/web/components/land/sections/company/`.
 *
 * The About page keeps its own types (`aboutStory`, `aboutBeliefs`, `aboutCompany` in
 * `../about.ts`); these are the parts the boards add: the facts strip ("Where we are", and the
 * contact page's three columns), the team, the careers band, the contact routes and the help
 * chat band.
 */
import type { LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import type { PictogramName } from "@academorix/brand/pictograms";

import type { BrandColour } from "../../../brand-palette";
import type { PressFileKey } from "../../../press-files";
import type { ProductShot, ShipStatus } from "../land";
import type { PlayerCardData, PlayerCardLabels } from "./home";

/** A country flag drawn beside a fact (always with the country named in the words). */
export type CompanyFlag = "AE" | "SA" | "QA";

/**
 * Glyphs the company boards draw that the shared icon set lacks (help, a pencil, a picture, a
 * screen, a list, a person for accessibility, a download arrow). Drawn by `components/land/sections/company/parts.tsx` `CompanyIcon`.
 */
export const COMPANY_ICON_KEYS = [
  "question",
  "pencil",
  "picture",
  "display",
  "list",
  "accessible",
  "download",
] as const;
export type CompanyIconKey = IconKey | (typeof COMPANY_ICON_KEYS)[number];

/**
 * A hero action: a button (`primary` lime, `secondary`, `tertiary` quiet) with an optional icon,
 * or `link`, the quiet action link with its arrow ("Our story →").
 */
export interface CompanyHeroAction extends LinkRef {
  variant?: "primary" | "secondary" | "tertiary" | "link";
  icon?: CompanyIconKey;
  /** True when `href` is a file to save (the download attribute). */
  download?: boolean;
}

/** The contact form's words (common words such as server messages come from `siteSettings.forms.common`). */
export interface ContactFormCopy {
  title: string;
  /** Beside the title ("We reply within one working day"). */
  reply: string;
  name: string;
  namePlaceholder: string;
  email: string;
  emailPlaceholder: string;
  topic: string;
  /** `id` is the value the form endpoint accepts. */
  topics: { id: string; label: string }[];
  message: string;
  messagePlaceholder: string;
  submit: string;
  /** Beside the button; `{email}` becomes the address as a mail link ("Or write to {email}"). */
  alternative: string;
  alternativeEmail: string;
  /** `{name}` is the sender's first word of the name. */
  successTitle: string;
  /** `{email}` is the sender's address. */
  successBody: string;
  /** `email`: this form's own address note (families write here too: not a "work" email). */
  errors: { topic: string; message: string; email?: string };
  /** The states beyond the fields (board LandFormStates): sent, server error, too many tries. */
  states: ContactFormStates;
  /**
   * Under the topic chips while the topic came from the visitor's choice in the contact hero's
   * picker ("Set from your choice above."); gone once they pick a topic themself.
   */
  presetNote?: string;
  /**
   * Above the fields while "Worried about a child" is chosen in the picker. The safeguarding words
   * already approved for the page (the emergency notice); new wording needs the owner's approval.
   */
  childNote?: string;
}

/** The words of the contact form's states. */
export interface ContactFormStates {
  /** `{ref}`: the request's reference when the endpoint gives one (the line is left out else). */
  reference: string;
  /** Where "Sent" leads on ("Explore the product"). */
  next: LinkRef;
  errorTitle: string;
  /** Under the title; the visitor's text is still in the fields. */
  errorBody: string;
  retry: string;
  /** `{email}` becomes the mail link ("Still stuck? Write to {email}."). */
  stuck: string;
  limitTitle: string;
  limitBody: string;
  /** `{time}`: the wait left as m:ss ("Try again in 0:42"). */
  retryIn: string;
  /** For assistive technology while the message goes ("Sending your message"). */
  sending: string;
}

/**
 * `companyHero` — the hero of a company page (boards LandAboutP1, LandContact, LandCareers,
 * LandPressKitP1): the words on the start side and the page's own card on the end side. One of:
 * `mission` (About: the line and the team by role), `values` (Careers: what we value), `kit`
 * (Press: the kit's preview). The contact page has its own hero since ACA-2339 (`contactHero`).
 */
export interface CompanyHeroSection extends SectionBase {
  _type: "companyHero";
  title: string;
  body: string;
  actions?: CompanyHeroAction[];
  /**
   * A fine line under the actions ("ZIP · {mb} MB · updated {date}"): `{mb}`, `{files}` and
   * `{date}` are read from `noteFile`'s ZIP and the kit's date (`press-files.ts`), never typed.
   */
  note?: string;
  /** The press kit file the note's `{mb}` / `{files}` describe. */
  noteFile?: PressFileKey;
  /** Hero bottom padding as the board draws it: `tight` (Contact) or `short` (48 px). */
  bottom?: "tight" | "short";
  mission?: {
    /** What the card shows, for people who cannot see it (with `index`: the nav's name). */
    label: string;
    eyebrow: string;
    quote: string;
    /**
     * The team by role. A portrait (`photo`, a library id) only once the person has agreed and an
     * official photo exists; until then the role's icon tile (never a sample academy's person).
     * Not drawn when `index` is set (the team then shows in `aboutTeam` only).
     */
    people?: { role: string; icon?: CompanyIconKey; photo?: string }[];
    /**
     * The page's chapters as numbered anchor links (About story, ACA-2336): drawn instead of the
     * team, and the card becomes a `nav` named by `label`.
     */
    index?: { label: string; href: string; icon?: CompanyIconKey }[];
    tags: string[];
  };
  values?: {
    label: string;
    eyebrow: string;
    items: { title: string; body: string; icon?: CompanyIconKey }[];
  };
  /**
   * Press: the wordmark on the two grounds the brand allows (LOGO.md: paper and night), side by
   * side on the slash field (the hero's stage), each named under it.
   */
  kit?: {
    label: string;
    grounds: { ground: "light" | "dark"; caption: string }[];
  };
}

/** A week drawn as seven days, the working ones marked by fill and outline (never colour alone). */
export interface CompanyWeek {
  /** The week in words, read out instead of the seven boxes ("Working days: Monday to Friday"). */
  label: string;
  /** Seven short day names in the week's order; `on` marks a working day. */
  days: { name: string; on?: boolean }[];
}

/**
 * `companyFacts` — short facts about the company: where it works, its languages, its prices,
 * where personal data is stored. `strip` draws them as the About page's ruled strip under a
 * section head; `columns` as the contact page's three columns, each with an icon on its tile;
 * `grid` as cards with the title in display type (About "Where Academorix stands today": a
 * number in the title rolls once into place). `flight` (the contact page, ACA-2941, board ContactMap
 * B): the night-flight map from the visitor's time zone to our office in Dubai, its instruments and
 * the facts under it.
 */
export interface CompanyFactsSection extends SectionBase {
  _type: "companyFacts";
  layout?: "strip" | "columns" | "grid" | "place" | "flight";
  /** The night-flight map's words (layout `flight`). */
  flight?: CompanyFlight;
  /** The plate's caption (layout `place`): the place in words, so the drawing can stay decorative. */
  place?: {
    title: string;
    body?: string;
    /** The time zone in the plate's corner ("GMT+4"). */
    zone?: string;
  };
  items: {
    title: string;
    body: string;
    /** Flags drawn before the title (the strip) or the body (the columns). */
    flags?: CompanyFlag[];
    icon?: CompanyIconKey;
    link?: LinkRef;
    /** The working week under the body (layout `place`). */
    week?: CompanyWeek;
    /** A second, quieter line under the body (layout `flight`: the local options under "Where we work"). */
    note?: string;
  }[];
}

/**
 * The words of the Contact page's night-flight map (layout `flight`, ACA-2941). The map, the marks
 * and the instruments are drawn by code (`components/land/sections/company/flight*.tsx`); every word
 * comes from here, so it is translated like the rest of the page. `{n}`, `{origin}` and `{distance}`
 * are filled in by code (Latin digits).
 */
export interface CompanyFlight {
  /** The screen's name, read out ("Where we are: a flight map to our office in Dubai"). */
  screenLabel: string;
  /** The map, read out, when there is no route (a Gulf time zone, or one the map does not know). */
  mapHome: string;
  /** The map, read out, with a route: `{origin}` (a region's name) and `{distance}` (km). */
  mapRoute: string;
  /** Our office's mark: the place ("Dubai") and what it is ("Our office"). */
  dubai: string;
  office: string;
  /** Academy data's mark: the place ("Doha") and what it is ("Academy data stored"). */
  doha: string;
  stored: string;
  /** Under the route's start ("Your time zone"). */
  yourZone: string;
  /** The chip on the map ("Gulf time, GMT+4"). */
  gulfTime: string;
  /** The status chip: a working day, or the weekend and when we reply. */
  working: string;
  weekend: string;
  /** The instruments: a term and its value each. */
  destination: string;
  destinationValue: string;
  timeIn: string;
  /** Dubai's zone under its time ("GMT+4"). */
  zone: string;
  yourTime: string;
  /** The difference's term: Dubai ahead of, behind or the same as the visitor. */
  ahead: string;
  behind: string;
  same: string;
  /** The difference's value, `{n}` the signed hours ("{n} h"). */
  hours: string;
  distance: string;
  /** The distance's value, `{n}` the kilometres ("{n} km"). */
  km: string;
  reply: string;
  replyValue: string;
  /** Our working week, Monday first: the reply's words and which days are working days. */
  week: CompanyWeek;
  /** Under the screen: where the route comes from, and that it stays on the device. */
  privacy: string;
  /** The quiet way to the form (a ghost button; the form keeps the page's one lime action). */
  write: LinkRef;
}

/**
 * `aboutTeam` — the people behind Academorix, by role. A name shows only once the person has
 * agreed to it; until then the card shows the role alone (never an invented person, never a
 * photo of the fictional cast, who are a sample academy's people).
 */
export interface AboutTeamSection extends SectionBase {
  _type: "aboutTeam";
  items: {
    role: string;
    /** The person's name, only once they agree to it being shown. */
    name?: string;
    body: string;
    icon?: CompanyIconKey;
  }[];
}

/**
 * `careersBand` — the careers card: whether roles are open (a chip), one sentence and the way to
 * introduce yourself. `link` (e.g. "See open roles" → /careers) shows only while
 * `siteSettings.careersVisible` is on.
 */
export interface CareersBandSection extends SectionBase {
  _type: "careersBand";
  title: string;
  body: string;
  /** The chip beside the eyebrow, e.g. "No open roles right now". */
  status?: string;
  icon?: IconKey;
  cta: LinkRef;
  /** One quiet line under the action ("We read every message."). */
  note?: string;
  /** A quiet link beside the card's action (e.g. "About Academorix"). */
  secondary?: LinkRef;
  /** Shown only while careers are visible (`siteSettings.careersVisible`). */
  link?: LinkRef;
}

/** One link at the foot of a contact route; `status: "coming"` shows the words with a chip, unlinked. */
export interface ContactRouteLink extends LinkRef {
  status?: ShipStatus;
}

/**
 * `contactRoutes` — the contact page's ways to reach us: one card per kind of question, each
 * with its action, links and addresses at the foot of the card, and an optional warning line
 * (safeguarding: call the emergency number first).
 */
export interface ContactRoutesSection extends SectionBase {
  _type: "contactRoutes";
  /** Accessible name of the cards' region when the section has no title ("Ways to reach us"). */
  label?: string;
  items: {
    title: string;
    body: string;
    icon?: CompanyIconKey;
    /** A button at the foot ("Book a demo"). Never the page's lime action. */
    action?: LinkRef;
    links?: ContactRouteLink[];
    /** An address at the foot, drawn as a mailto link. */
    email?: string;
    /** A warning line inside the card. */
    notice?: string;
  }[];
}

/**
 * Who a visitor of /contact can say they are (ACA-2339). The choice lives in the URL hash
 * (`#owner` … `#child`), shared by the hero's picker and the desk below through one hook.
 */
export const CONTACT_AUDIENCE_IDS = [
  "owner",
  "staff",
  "family",
  "press",
  "privacy",
  "child",
] as const;
export type ContactAudienceId = (typeof CONTACT_AUDIENCE_IDS)[number];

/** One audience of the contact picker and the route it leads to. */
export interface ContactAudience {
  id: ContactAudienceId;
  label: string;
  icon?: CompanyIconKey;
  /** The `contactDesk` route shown for this audience (its `id`). */
  route: string;
  /** One line for this audience above the route's own words. */
  lead?: string;
  /** Other routes shown under it, compact (their `id`s). */
  also?: string[];
  /** The form's topic this choice fills (a topic `id` of the form); none for "Worried about a child". */
  topic?: string;
  /** `warning`: drawn on the warning surface (the safeguarding choice). */
  tone?: "warning";
}

/**
 * `contactHero` — the contact page's hero (ACA-2339): the words, the reply promise, the
 * safeguarding strip (always painted, never animated) and the "I am…" picker beside them.
 */
export interface ContactHeroSection extends SectionBase {
  _type: "contactHero";
  title: string;
  body: string;
  /** The reply promise as a chip ("We reply within one working day, Monday to Friday"). */
  reply: string;
  /** The safeguarding strip: the emergency notice and where concerns are explained. */
  notice: { text: string; link?: LinkRef };
  picker: {
    /** The group's visible label ("I am…"). */
    label: string;
    /** Beside the label ("Choose one"). */
    hint?: string;
    /** Under the options ("Your choice sets the topic of the form below."). */
    foot?: string;
    audiences: ContactAudience[];
  };
}

/** One way to reach us on the contact desk. */
export interface ContactDeskRoute {
  /** What an audience names it by (`sales`, `safeguarding` …). */
  id: string;
  title: string;
  body: string;
  icon?: CompanyIconKey;
  /** A button at the foot ("Book a demo"). Never the page's lime action. */
  action?: LinkRef;
  links?: ContactRouteLink[];
  /** An address at the foot, drawn as a mailto link (and with a copy button in the band). */
  email?: string;
  /** A warning line, drawn large with its icon. */
  notice?: string;
  /** Always on: drawn in the band under the desk whatever is chosen, never in the compact list. */
  pinned?: boolean;
}

/**
 * `contactDesk` — the contact page's desk (ACA-2339): the route that fits the visitor's choice
 * in the hero's picker (every everyday route before a choice and without JavaScript) beside the
 * "Write to us" form, then the always-on band of the pinned routes (safeguarding, data and
 * privacy).
 */
export interface ContactDeskSection extends SectionBase {
  _type: "contactDesk";
  /** Accessible name of the desk ("Your route and the contact form"). */
  label: string;
  /** Over the chosen route ("Your route"). */
  yourRoute: string;
  /** Over the list before a choice ("Every route"). */
  everyRoute: string;
  /** Under it ("Choose who you are above and we'll show the route that fits. Or pick from here:"). */
  everyHint: string;
  /** Under the list ("Safeguarding and Data and privacy are always below."). */
  pinnedHint: string;
  routes: ContactDeskRoute[];
  form: ContactFormCopy;
  /** The band of the pinned routes. */
  always: {
    anchor?: string;
    eyebrow?: string;
    title: string;
    titleMark?: string;
    /** The copy button beside an address ("Copy", "Copied"). */
    copy: string;
    copied: string;
  };
}

/**
 * `helpChatBand` — the public help chat ("Ask Academorix AI"): what it answers, a picture of it,
 * and the button that opens it. Where the chat is off, the button goes to `href` (the help
 * centre) instead. `status: "coming"` replaces the button by the chip.
 */
export interface HelpChatBandSection extends SectionBase {
  _type: "helpChatBand";
  title: string;
  /** The button's words ("Ask a question"). */
  button: string;
  /** Where the button goes while the help chat is not on (the help centre). */
  href?: string;
  /** One quiet line beside the button. */
  note?: string;
  status?: ShipStatus;
  shot?: ProductShot;
}

/** A salary range in integer minor units of one currency (formatted with the shared formatter). */
export interface SalaryRange {
  /** ISO 4217 code, e.g. `AED`. */
  currency: string;
  /** Minor units (fils), per month. */
  min: number;
  max: number;
}

/**
 * `careersRoles` — the open roles on /careers (boards LandCareers, LandCareersEmpty). With roles:
 * the head (its title may say `{count}`), a team filter and one link card per role. Without any:
 * the `empty` card ("No roles open right now") and its two ways on.
 */
export interface CareersRolesSection extends SectionBase {
  _type: "careersRoles";
  /** The filter's first option ("All teams"). */
  allTeams: string;
  /** Accessible name of the team filter ("Show roles for"). */
  filterLabel: string;
  /** How a salary range reads: `{min}` and `{max}` ("{min} to {max} a month"). */
  salaryPattern: string;
  roles?: {
    title: string;
    /** The team as the filter names it ("Engineering"). */
    team: string;
    body: string;
    location: string;
    /** "Full time". */
    hours: string;
    salary?: SalaryRange;
    /** The role's page (its description and how to apply). */
    href: string;
  }[];
  /** One quiet line under the roles (when salaries were checked, what they include). */
  note?: string;
  empty: {
    title: string;
    body: string;
    icon?: IconKey;
    primary: LinkRef;
    secondary?: LinkRef;
    note?: string;
  };
}

/** `careersHiring` — "How we hire": the head beside the numbered steps every role follows. */
export interface CareersHiringSection extends SectionBase {
  _type: "careersHiring";
  items: { title: string; body: string }[];
}

/** One download on the press kit. */
export interface PressDownload {
  title: string;
  body: string;
  icon?: CompanyIconKey;
  /**
   * The file's kind and size as people know it ("ZIP · {mb} MB", "Page"); `{mb}` and `{files}`
   * come from `file`'s ZIP (`press-files.ts`), never typed. `{files}` may appear in `body` too.
   */
  format: string;
  /** The press kit ZIP this card downloads (its size and file count fill the words). */
  file?: PressFileKey;
  /** The file (a download), a page or an anchor on this page (`#brand-guide`). */
  href: string;
  /** The link's words ("Download", "Open the page"). */
  linkLabel?: string;
  /** True when `href` is a file to save (it gets the download attribute and the new-tab mark). */
  download?: boolean;
}

/**
 * `pressDownloads` — the press kit's files: logo pack, product pictures, the colour and type sheet,
 * brand guide, fact sheet.
 */
export interface PressDownloadsSection extends SectionBase {
  _type: "pressDownloads";
  items: PressDownload[];
}

/** One brand file to download under a logo ground. */
export interface PressLogoFile {
  /** "English, SVG". */
  label: string;
  /** A file shipped with the site, copied from the brand package (`/press/logos/…`). */
  href: string;
}

/** The marks the logo section draws: the wordmark, the Arabic wordmark and the symbol alone. */
export const PRESS_MARKS = ["wordmark", "wordmark-ar", "symbol"] as const;
export type PressMark = (typeof PRESS_MARKS)[number];

/**
 * `pressLogos` — the three marks, each on paper and night (LOGO.md allows those two) with its
 * files; the clear space (one slash around the wordmark, one x around the symbol) and the minimum
 * size drawn to scale (the numbers from `brand-facts.ts` `LOGO_RULES`); what to do and not do.
 */
export interface PressLogosSection extends SectionBase {
  _type: "pressLogos";
  /** The two grounds' names, under each mark ("Paper", "Night"). */
  grounds: { light: string; dark: string };
  marks: { mark: PressMark; label: string; files?: PressLogoFile[] }[];
  clearSpace: {
    title: string;
    body: string;
    /** The wordmark's unit, on the drawing ("1 slash"). */
    slash: string;
    /** The symbol's unit ("x"). */
    x: string;
  };
  /** `value`: "{px} px · {mm} mm", filled from LOGO.md's rule. */
  minSize: { title: string; body: string; value: string };
  dos: { title: string; items: string[] };
  donts: { title: string; items: string[] };
}

/** `pressPictures` — product pictures for articles, each in its frame with its caption. */
export interface PressPicturesSection extends SectionBase {
  _type: "pressPictures";
  items: ProductShot[];
}

/**
 * `pressFacts` — the company in short (label/value facts), the paragraph about us with a copy
 * button and its word count (counted, never typed), and the press contact.
 */
export interface PressFactsSection extends SectionBase {
  _type: "pressFacts";
  facts: { label: string; value: string; flag?: CompanyFlag }[];
  boilerplate: {
    /** `{count}` is the paragraph's word count ("About Academorix, {count} words"). */
    heading: string;
    text: string;
    copy: string;
    copied: string;
    /**
     * The paragraph in English and Arabic, shown verbatim on every page (never translated:
     * `verbatim` is a technical key) so an article in either language can quote it (ACA-2341).
     * The version in the page's own language is not repeated.
     */
    languages?: { language: "en" | "ar"; verbatim: string }[];
    /** The heading over those versions ("For articles in another language"). */
    languagesHeading?: string;
  };
  contact: { heading: string; body: string; email: string };
}

/* ------------------------------------------------------------------ the About story (ACA-2336) */

/** A status chip in a sample screen: always an icon and a word (`new` is the accent tone). */
export interface AboutStatus {
  kind: "ok" | "new" | "warn" | "neutral";
  label: string;
  /** Defaults by kind: check (ok), clock (warn), bell (new), lock (neutral). */
  icon?: IconKey;
}

/** One row of a sample screen: a title, a quiet detail and its status. */
export interface AboutRow {
  title: string;
  detail?: string;
  status?: AboutStatus;
}

/**
 * `aboutProblem` — the prologue: the patchwork an academy runs on (fragments from a group chat, a
 * spreadsheet, a payment link, a paper form) beside the same day in one place. Sample words only;
 * no child is named.
 */
export interface AboutProblemSection extends SectionBase {
  _type: "aboutProblem";
  before: {
    /** "Before: five places to look". */
    label: string;
    /** `source` is where the line lives ("Group chat"); `warning` a short chip ("No receipt"). */
    fragments: { source: string; line: string; warning?: string }[];
  };
  after: {
    /** "With Academorix: one place". */
    label: string;
    /** The card's own line ("Today · Thursday"). */
    title: string;
    rows: AboutRow[];
  };
  /** Under the card: "Sample academy and data." */
  caption: string;
}

/** What a chapter's proof draws: a sample screen made from the kit's parts. */
export type AboutProofKind =
  | "pickup"
  | "register"
  | "schedule"
  | "invoices"
  | "playerCard"
  | "concern";

/**
 * A chapter's proof: where the answer shows in the product, as a small sample screen. Every word
 * of the screen is here (so it is translated); amounts are integer minor units, formatted on the
 * page. `alt` says the whole screen in words; `caption` sits under it and says it is a sample.
 */
export interface AboutProof {
  kind: AboutProofKind;
  alt: string;
  caption: string;
  /** The window's bar words ("Register", "console.academorix.com", "Invoices"). */
  bar?: string;
  title?: string;
  /** Beside the title ("5:30 pm", "3 registers"). */
  meta?: string;
  rows?: AboutRow[];
  /** A line under the rows: the register's count, the concern's lock line. */
  note?: string;
  /** pickup: the notification at the top of the phone. */
  notice?: { title: string; detail: string };
  /** pickup: the one-time code (`value` one character per cell; `label` read out). */
  code?: { title: string; value: string; label: string; status: AboutStatus; expires: string };
  /**
   * invoices: `{amount}` in `line` is `overdue`, `{amount}` in `invoice` is `item`, both integer
   * minor units of `currency`. `states` play once, in order, and rest on the last.
   */
  money?: { currency: string; overdue: number; item: number };
  line?: string;
  action?: string;
  invoice?: string;
  states?: AboutStatus[];
  /** playerCard: the one player card (labels from the sport registry), turned over once. */
  card?: PlayerCardData;
  cardLabels?: PlayerCardLabels;
}

/**
 * `aboutChapters` — one chapter per seat at the academy, in story order: the pain, what we built
 * (claims the site already makes on the role, safety and home pages) and the proof. A sticky rail
 * of the chapters shows from 1100 px.
 */
export interface AboutChaptersSection extends SectionBase {
  _type: "aboutChapters";
  /** The rail's name ("Chapters"). */
  railLabel: string;
  /** The chips' words: "The pain", "What we built". */
  painLabel: string;
  builtLabel: string;
  items: {
    /** The chapter's own anchor ("families"), linked from the hero's index. */
    anchor: string;
    icon?: CompanyIconKey;
    /** Who the chapter is about ("Families and guardians"). */
    segment: string;
    /** The pain, as the chapter's heading. */
    pain: string;
    painBody: string;
    built: string[];
    link?: LinkRef;
    proof: AboutProof;
  }[];
}

/** A link to a part of the press page (`#logo`). */
export interface PressAnchor {
  label: string;
  href: string;
}

/**
 * `pressGuide` — the brand guide's head (ACA-2340): the jump bar to every part of the page (plain
 * chips, not sticky), the title and lede, and the guide's parts numbered in reading order. Its
 * anchor is `brand-guide`, the target of the Downloads card "Brand guide".
 */
export interface PressGuideSection extends SectionBase {
  _type: "pressGuide";
  /** The jump bar's label ("On this page"). */
  jumpLabel: string;
  /** Every part of the page, in order. */
  jump: PressAnchor[];
  /** The guide's own parts (Logo, Colours, Type, The slash, Drawings), numbered on the page. */
  parts: PressAnchor[];
}

/** The brand colours a swatch can show (`lib/marketing/brand-palette.ts`, read from tokens.css). */
export const PRESS_COLOURS = [
  "volt",
  "grass-volt",
  "night",
  "graphite",
  "chalk",
  "paper",
  "volt-100",
  "volt-300",
  "volt-900",
] as const satisfies readonly BrandColour[];

/**
 * `pressColours` — the brand colours: each swatch with its name, role, token and values (HEX, RGB
 * and OKLCH, converted from the token, never typed) and a copy button; the lime scale; and the
 * contrast pairs, each ratio computed and judged against WCAG AA (`pass` / `fail` words).
 */
export interface PressColoursSection extends SectionBase {
  _type: "pressColours";
  swatches: { colour: BrandColour; name: string; role: string }[];
  /** The scale's accessible name ("The lime scale, light to dark"). */
  scaleLabel: string;
  /** The lime scale, light to dark ("500 volt"). */
  scale: { colour: BrandColour; label: string }[];
  /** Text on a ground: `fg` on `bg`, with the pair's name ("Graphite on volt"). */
  pairs: { fg: BrandColour; bg: BrandColour; label: string }[];
  /** After the ratio of a pair that meets AA ("text") and of one that does not ("never text"). */
  pass: string;
  fail: string;
  /** The copy button ("Copy HEX") and its confirmation ("Copied"). */
  copy: string;
  copied: string;
}

/** The type faces the guide shows, by role (`lib/marketing/brand-facts.ts` `TYPE_FACES`). */
export const PRESS_TYPE_FACES = ["display", "sans", "endorse", "arabic", "cyrillic"] as const;
export type PressTypeFace = (typeof PRESS_TYPE_FACES)[number];

/**
 * `pressType` — one specimen row per face: a sample set in that face, its role, and the
 * families, weights, stack token and licence (from `brand-facts.ts`, never typed) with a link to
 * each family's Google Fonts page. Samples stay in their own script in every language.
 */
export interface PressTypeSection extends SectionBase {
  _type: "pressType";
  rows: {
    face: PressTypeFace;
    /** What the face is for ("Display and titles, italic capitals"). */
    role: string;
    /** The specimen (`**word**` is set bold in a reading-text sample). */
    sample: string;
    /** A second, reading-size line (the Arabic row's text face). */
    sampleBody?: string;
  }[];
  /** The link to the families' pages ("Get it from Google Fonts"). */
  linkLabel: string;
}

/** The brand patterns (`@academorix/brand/patterns.css` `brand-pattern-*`). */
export const PRESS_PATTERNS = ["slash-field", "lanes", "tick-rows", "programme-field"] as const;
export type PressPattern = (typeof PRESS_PATTERNS)[number];

/**
 * `pressSlash` — the slash at the lean on its stage (the slash field allowed there: a stage), and
 * the four brand patterns, each with where it belongs.
 */
export interface PressSlashSection extends SectionBase {
  _type: "pressSlash";
  /** The stage's accessible name ("The slash, leaning 12 degrees, on the slash field"). */
  label: string;
  patterns: { pattern: PressPattern; title: string; body: string }[];
}

/**
 * `pressDrawings` — brand drawings (`@academorix/brand/illustrations`; the lede's `{count}` is
 * the set's size, counted), the brand pictograms, and the AI mark with its rule.
 */
export interface PressDrawingsSection extends SectionBase {
  _type: "pressDrawings";
  drawings: { name: BrandIllustrationName; label: string }[];
  pictograms: { title: string; items: { name: PictogramName; label: string }[] };
  aiMark: { title: string; body: string };
}

export type LandCompanySection =
  | AboutProblemSection
  | AboutChaptersSection
  | CompanyHeroSection
  | CompanyFactsSection
  | AboutTeamSection
  | CareersBandSection
  | ContactRoutesSection
  | ContactHeroSection
  | ContactDeskSection
  | HelpChatBandSection
  | CareersRolesSection
  | CareersHiringSection
  | PressDownloadsSection
  | PressLogosSection
  | PressPicturesSection
  | PressFactsSection
  | PressGuideSection
  | PressColoursSection
  | PressTypeSection
  | PressSlashSection
  | PressDrawingsSection;
