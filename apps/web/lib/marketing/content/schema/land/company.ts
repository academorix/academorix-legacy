/**
 * New section types of the "company" area of the 2026-11 redesign (`/about`, `/contact`,
 * `/careers`). Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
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
    icon?: IconKey;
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
    icon?: IconKey;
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
    icon?: IconKey;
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
 * and the button that opens it. While `status` is `coming` the button is replaced by the chip
 * (the chat is behind a flag that is off).
 */
export interface HelpChatBandSection extends SectionBase {
  _type: "helpChatBand";
  title: string;
  /** The button's words ("Ask a question"). */
  button: string;
  /** One quiet line beside the button. */
  note?: string;
  status?: ShipStatus;
  shot?: ProductShot;
}

export type LandCompanySection =
  | CompanyFactsSection
  | AboutTeamSection
  | CareersBandSection
  | ContactRoutesSection
  | HelpChatBandSection;
