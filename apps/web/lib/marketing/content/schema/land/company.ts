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
  errors: { topic: string; message: string };
  /** The states beyond the fields (board LandFormStates): sent, server error, too many tries. */
  states: ContactFormStates;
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
 * `mission` (About: the line and the team by role), `values` (Careers: what we value), `contact`
 * (Contact: the form and where we are), `kit` (Press: the kit's preview).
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
    /** What the card shows, for people who cannot see it. */
    label: string;
    eyebrow: string;
    quote: string;
    /**
     * The team by role. A portrait (`photo`, a library id) only once the person has agreed and an
     * official photo exists; until then the role's icon tile (never a sample academy's person).
     */
    people: { role: string; icon?: CompanyIconKey; photo?: string }[];
    tags: string[];
  };
  values?: {
    label: string;
    eyebrow: string;
    items: { title: string; body: string; icon?: CompanyIconKey }[];
  };
  contact?: {
    form: ContactFormCopy;
    place: { title: string; body: string };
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

/**
 * `companyFacts` — short facts about the company: where it works, its languages, its prices,
 * where personal data is stored. `strip` draws them as the About page's ruled strip under a
 * section head; `columns` as the contact page's three columns, each with an icon on its tile.
 */
export interface CompanyFactsSection extends SectionBase {
  _type: "companyFacts";
  layout?: "strip" | "columns";
  items: {
    title: string;
    body: string;
    /** Flags drawn before the title (the strip) or the body (the columns). */
    flags?: CompanyFlag[];
    icon?: CompanyIconKey;
    link?: LinkRef;
  }[];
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

/** `pressDownloads` — the press kit's files: logo pack, product pictures, brand guide, fact sheet. */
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
  };
  contact: { heading: string; body: string; email: string };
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
  | CompanyHeroSection
  | CompanyFactsSection
  | AboutTeamSection
  | CareersBandSection
  | ContactRoutesSection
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
