/**
 * New section types of the "home" area of the 2026-11 redesign. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/home.ts`, drawn by
 * `apps/web/components/land/sections/home/`.
 *
 * The home's other sections keep their earlier types (`personaHero`, `sportSwitcher`,
 * `dayTimeline`, `academyCharts`, `rtlDemo`, `safetyHighlight`, `aiTeaser`, `solutionIndex`), each
 * with the optional fields the redesign adds in its own schema file.
 *
 * Numbers never live here: prices, allowances and the trial come from the price book in
 * `@academorix/domain`; a card's overall, tier, stat names and time format come from the sport
 * registry. These fields hold the words around them and the illustrative values a coach entered.
 */
import type { LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ProductShot, ShipStatus } from "../land";

/**
 * `homePricing` — the home's pricing teaser: the four plans with their price and allowances (from
 * the price book), the words around them and short notes under the cards.
 */
export interface HomePricingSection extends SectionBase {
  _type: "homePricing";
  /** "See pricing and compare plans". */
  link: LinkRef;
  /** The words of each plan card; the figures come from the price book. */
  labels: {
    /** Row label: "Athletes". */
    athletes: string;
    /** Row label: "Staff logins". */
    staff: string;
    /** Row label: "AI credits a month". */
    aiCredits: string;
    /** After a price: "a month". */
    perMonth: string;
    /** Before a price agreed with the academy: "from". */
    from: string;
    /** The chip on the most popular plan. */
    mostPopular: string;
    /** A figure with no limit: "Unlimited". */
    unlimited: string;
  };
  /** Short lines under the cards, each with an icon. */
  notes?: { text: string; icon?: IconKey }[];
}

/**
 * `homeApps` — where Academorix runs: the app, the console and the desktop app beside two app
 * screens, with a link to the downloads page.
 */
export interface HomeAppsSection extends SectionBase {
  _type: "homeApps";
  platforms: { title: string; body: string; icon?: IconKey; status?: ShipStatus }[];
  /** The app screens beside the words (phones), each with its caption. */
  shots: ProductShot[];
  /** "Download the apps". */
  link?: LinkRef;
}

/* --------------------------------------------------------------------------- the holo card */

/** One value a coach entered on a card: a rating (1 to 99), a time in seconds, or skills passed. */
export interface HoloCardValue {
  /** The stat's key in the sport's card config (`CARD_CONFIGS[sport].stats`). */
  key: string;
  value: number;
}

/**
 * One child's player card (the interactive holo card). The card's shape, stat names, overall, tier
 * and time format come from the sport registry; this holds the child, the coach's values and the
 * words on the back. A child is named by first name only.
 */
export interface HoloCardData {
  /** Stable id ("zayd"). */
  key: string;
  /** Sport registry key: football, volleyball, swimming, gymnastics… */
  sport: string;
  /** First name only. */
  name: string;
  /**
   * A consented cut-out photo from the library (`img-003`); without it the card shows `avatar`,
   * the child's own drawn character.
   */
  photo?: string;
  /** The drawn character (a file under `/shots/…/avatars/`). */
  avatar: string;
  /** The team or group on the card's foot ("U10 Boys"). */
  group: string;
  /** The age group the overall is rated against ("U10"); absent for a card with no tier. */
  ageGroup?: string;
  /** "2026/27". */
  season: string;
  academy: string;
  /** Short chips beside the overall ("MID", "Right"). */
  chips?: string[];
  /** The headline of a card without a tier: the event of the best time ("50 m freestyle, best"). */
  headline?: string;
  /** The role under the name on the back ("Midfield"). */
  role?: string;
  /** A level card's level (gymnastics). */
  level?: number;
  /** The coach's values. */
  values: HoloCardValue[];
  /** Stat keys with an up arrow on the back (improved since the last assessment). */
  improved?: string[];
  /** "This season · 1 Sep to 14 Nov". */
  period: string;
  /** Three season totals on the back ("31/34" sessions). */
  totals: { value: string; label: string }[];
  /** The measured line on the back ("Measured: top speed 24.1 km/h, 9 Nov"). */
  measured?: string;
  /** The coach's note on the back. */
  quote: string;
  /** Who approved it: a staff member, with their official photo. */
  approvedBy: { line: string; photo?: string };
  /** Under the card in the picker, for a card without a tier ("Swimming · best times"). */
  pickLine?: string;
}

/**
 * `playerCardHolo` — the interactive player card (board LandPlayerCardHolo): the words and points,
 * one large card that tilts toward the pointer and turns over, a radio-card picker of four
 * children in four sports, and the tier ladder from the registry's thresholds.
 */
export interface PlayerCardHoloSection extends SectionBase {
  _type: "playerCardHolo";
  points?: string[];
  links?: LinkRef[];
  cards: HoloCardData[];
  labels: {
    /** The toggle: "Show the back" / "Show the front". */
    showBack: string;
    showFront: string;
    /** Beside the toggle: "Point at the card to tilt it. Press it to turn it over." */
    hint: string;
    /** On a touch screen: "Tap the card to turn it over." */
    hintTouch?: string;
    pickTitle: string;
    pickBody?: string;
    ladderTitle: string;
    ladderBody?: string;
    /** Tier rules; `{silver}`, `{gold}`, `{elite}` are the registry's thresholds. */
    tierRules: { bronze: string; silver: string; gold: string; elite: string };
    /** "vs {group}" beside the overall. */
    against: string;
    /** "Ratings, against {group}". */
    ratingsAgainst: string;
    /** A card without a tier: "Personal bests". */
    personalBests: string;
    /** "Best times, 50 m". */
    bestTimes: string;
    /** "Level {level}". */
    level: string;
    /** "Skills signed off for level {next}". */
    skillsFor: string;
    /** "{passed} of {total}". */
    of: string;
    /** "PB" beside a personal best. */
    pb: string;
    /**
     * The sentence a screen reader hears for a rated card:
     * "{name}'s {sport} card. {tier}, overall {overall} against the {group} age group. {stats}."
     */
    srRating: string;
    /** For a card of times: "{name}'s {sport} card. No tier: best times. {stats}." */
    srTimes: string;
    /** For a level card: "{name}'s {sport} card. Level {level}. Skills signed off: {stats}." */
    srLevel: string;
  };
}

/* -------------------------------------------------------------------------- persona cards */

/** One person on the persona cards: their role, their name and photo, and their page. */
export interface PersonaCard {
  /** The role, small above the name ("Academy owners"). */
  role: string;
  /** Where they work: "Console" or "App" (a chip beside the role). */
  surface?: string;
  /** "Khalid Al Mansoori, owner" (a child by first name only). */
  name: string;
  /** Staff: the official headshot from the library (`img-034`), shown with the verified mark. */
  photo?: string;
  /** Families and athletes: their drawn character (a file under `/shots/…/avatars/`). */
  avatar?: string;
  /** Three jobs (large and app cards). */
  points?: string[];
  /** One line (small cards). */
  line?: string;
  href: string;
  /** "Academorix for owners" (large and app cards). */
  linkLabel?: string;
  /** The screen they see: a console page (large card) or an app screen (app cards). */
  shot?: ProductShot;
}

/**
 * `personaCards` — who it is for (board LandPersonasRich): one large card for the owner with the
 * console, three app cards with the phone each person sees, and a row of small cards. Each card is
 * one link to that person's page. Used on the home and on the solutions index.
 */
export interface PersonaCardsSection extends SectionBase {
  _type: "personaCards";
  /** The large card. */
  lead: PersonaCard;
  /** The app cards, each with a phone. */
  apps: PersonaCard[];
  /** The small cards. */
  more?: PersonaCard[];
  /** The chip on a large staff photo: "Official photo". */
  officialPhoto?: string;
}

/* ------------------------------------------------------------------------ all capabilities */

/** The glyph of a capability card or group (drawn from `@gravity-ui/icons`; `ai` is the AI mark). */
export type CapabilityIcon =
  | "calendar"
  | "desk"
  | "personPlus"
  | "shield"
  | "badge"
  | "card"
  | "file"
  | "comment"
  | "globe"
  | "megaphone"
  | "chart"
  | "star"
  | "display"
  | "phone"
  | "ai"
  | "pin"
  | "organization"
  | "plug"
  | "tag"
  | "upload"
  | "lock"
  | "grid"
  | "eye";

/** The chip beside a capability: not shipped yet, sold as an add-on, or in beta. */
export type CapabilityStatus = "coming" | "addOn" | "beta";

/** One line of a capability card. */
export interface CapabilityItem {
  text: string;
  status?: CapabilityStatus;
  /** The plan it is sold from ("Pro+"), from the price book's plan names. */
  plan?: string;
}

/** One capability: its home page, the pain it answers and what it holds. */
export interface CapabilityCard {
  title: string;
  icon: CapabilityIcon;
  /** The pain, in the academy's words. */
  pain: string;
  items: CapabilityItem[];
  /** The capability's one home page (CONTENT-MAP). */
  href: string;
  /** "Explore Schedule and attendance". */
  linkLabel: string;
}

/** A group of capabilities under its own head ("Run the day"). */
export interface CapabilityGroup {
  /** The group's in-page anchor (the strip links to it). */
  anchor: string;
  title: string;
  /** "From the timetable to the front door." */
  line: string;
  icon: CapabilityIcon;
  cards: CapabilityCard[];
}

/**
 * `homeCapabilities` — every capability, grouped (board LandHomeCapabilities): the head, a strip
 * of the groups (links to their anchors, the one in view marked), each group's head and cards,
 * and the dark band of the second product (Oversight) with its own list.
 */
export interface HomeCapabilitiesSection extends SectionBase {
  _type: "homeCapabilities";
  /** The strip's accessible name: "Capability groups". */
  stripLabel: string;
  groups: CapabilityGroup[];
  /** The second product's band (Oversight); also the strip's last entry. */
  second?: {
    anchor: string;
    /** The strip's entry: "Oversight" / "A second product". */
    stripTitle: string;
    stripLine: string;
    icon: CapabilityIcon;
    eyebrow: string;
    /** The chip beside the eyebrow. */
    status?: CapabilityStatus;
    title: string;
    titleMark?: string;
    lede: string;
    /** "Request a briefing". */
    cta: LinkRef;
    /** "About Oversight". */
    link?: LinkRef;
    items: CapabilityItem[];
  };
  /** The chips' words. */
  labels: { coming: string; addOn: string; beta: string };
}

export type LandHomeSection =
  | HomePricingSection
  | HomeAppsSection
  | PlayerCardHoloSection
  | PersonaCardsSection
  | HomeCapabilitiesSection;
