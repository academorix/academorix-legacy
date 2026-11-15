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
import type { ProductShot, ShipStatus } from "../land";

/** A country flag drawn beside a fact (always with the country named in the words). */
export type CompanyFlag = "AE" | "SA";

/**
 * Glyphs the company boards draw that the shared icon set lacks (help, a pencil, a picture, a
 * screen, a list). Drawn by `components/land/sections/company/parts.tsx` `CompanyIcon`.
 */
export const COMPANY_ICON_KEYS = ["question", "pencil", "picture", "display", "list"] as const;
export type CompanyIconKey = IconKey | (typeof COMPANY_ICON_KEYS)[number];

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
  /** The file's kind and size as people know it ("ZIP · 0.3 MB", "Page"). */
  format: string;
  /** The file (a download) or a page; unset while `status` is `coming`. */
  href?: string;
  /** The link's words ("Download", "Open the page"). */
  linkLabel?: string;
  /** True when `href` is a file to save (it gets the download attribute and the new-tab mark). */
  download?: boolean;
  status?: ShipStatus;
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

/**
 * `pressLogos` — the wordmark on the grounds the brand allows (LOGO.md: paper and night), the
 * files for each, and what to do and not do with them.
 */
export interface PressLogosSection extends SectionBase {
  _type: "pressLogos";
  grounds: { ground: "light" | "dark"; caption: string; files: PressLogoFile[] }[];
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

export type LandCompanySection =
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
  | PressFactsSection;
