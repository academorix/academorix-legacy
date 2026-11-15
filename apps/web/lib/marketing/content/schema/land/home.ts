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
import type { CtaSection, LinkRef, SectionBase } from "../core";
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

/** One person of the app section: their words, the zoomed phone and the one part lifted out. */
export interface HomeAppRole {
  title: string;
  body: string;
  icon?: IconKey;
  /** The role's page ("For coaches"). */
  link: LinkRef;
  /** The app screen (a phone, shown zoomed and cut by the card). */
  shot: ProductShot;
  /** The one part of the screen lifted out in front at full size. */
  lift?: ProductShot;
}

/**
 * `homeApps` — the academy in their pocket (board LandHome): one card per person with the zoomed
 * phone cut by the card and one part lifted out, a row of the other people at the academy, and
 * the way to the downloads page (the page's secondary action, never lime).
 */
export interface HomeAppsSection extends SectionBase {
  _type: "homeApps";
  roles: HomeAppRole[];
  /** "Also at the academy". */
  alsoTitle?: string;
  also?: { title: string; line: string; icon?: IconKey; href: string }[];
  /** "Download the apps". */
  link?: LinkRef;
  /** Beside the link: "For iPhone and Android. The store listings open with the first release." */
  linkNote?: string;
}

/* ----------------------------------------------------------------------- the 15 Nov boards */

/**
 * `homeHero` — the home's hero, direction C (board LandHomeHeroC): the owner's three five
 * o'clock questions as a very large headline, the two actions on the far side of the sentence,
 * and one light product moment (the owner's home at 17:00) cut by the hero's bottom edge, with
 * three small parts lifted out in front. No carousel, no slanted panel.
 */
export interface HomeHeroSection extends SectionBase {
  _type: "homeHero";
  title: string;
  /** Book a demo: the page's one lime action. */
  primary: LinkRef;
  /** Start free trial: always the secondary (outline). */
  secondary?: LinkRef;
  /** Under the actions: "15 days free. No card needed." */
  note?: string;
  /** The owner's home at 17:00 (a light console page, captured without its sidebar). */
  shot: ProductShot;
  /** Parts lifted out in front of the screen, at full size: start side, above, end side. */
  lifts?: { place: "start" | "top" | "end"; shot: ProductShot }[];
}

/** One capability card of the platform rail: a light cropped moment and the words under it. */
export interface HomePlatformCard {
  title: string;
  body: string;
  icon?: IconKey;
  /** The capability's one home page. */
  href: string;
  /** Who uses it, as small chips ("Owners", "Coaches"). */
  who: string[];
  /** The moment: a part of a console page, cut by the card. */
  shot: ProductShot;
  /** A part lifted out in front (the player card beside the court board). */
  lift?: ProductShot;
}

/**
 * `homePlatform` — "Everything an academy runs" (board LandHome): the head with the way to the
 * whole platform and the previous / next buttons, and a rail of capability cards.
 */
export interface HomePlatformSection extends SectionBase {
  _type: "homePlatform";
  /** "See the whole platform". */
  link?: LinkRef;
  cards: HomePlatformCard[];
  labels: {
    /** The rail's name: "Capabilities". */
    list: string;
    previous: string;
    next: string;
    /** The chips' name: "Used by". */
    usedBy: string;
  };
}

/** A time on the day's scene ("17:02", "Register"). */
export interface HomeTimeChip {
  time: string;
  label: string;
}

/** One stop of the day's thread. */
export interface HomeDayStop {
  key: string;
  time: string;
  title: string;
  /** "Coach · offline". */
  who: string;
  body: string;
}

/**
 * `homeDay` — a day at the academy (boards LandHomeHeroA, as a section, and the day thread of
 * LandHome): the busiest hour as one scene (the console's register at 17:02, the kiosk at 16:58,
 * the family's pickup at 18:05 with the code lifted out), then the day as one thread of stops a
 * visitor can step through.
 */
export interface HomeDaySection extends SectionBase {
  _type: "homeDay";
  scene: {
    /** What the whole scene shows, for assistive technology. */
    alt: string;
    caption?: string;
    /** The three steps of the scene as a rail the visitor can press: "The busiest hour, step by step". */
    railLabel: string;
    console: { shot: ProductShot; chip: HomeTimeChip };
    kiosk: { shot: ProductShot; chip: HomeTimeChip };
    phone: { shot: ProductShot; chip: HomeTimeChip; lift?: ProductShot };
  };
  stops: HomeDayStop[];
  /** The stop open at first (index), the board's 17:05 attendance. */
  open?: number;
  labels: {
    /** The list's name: "The day, stop by stop". */
    list: string;
    previous: string;
    next: string;
    /** "{n} of {total}". */
    count: string;
    /** "Previous stop: {name}". */
    previousStop: string;
    /** "Next stop: {name}". */
    nextStop: string;
  };
}

/**
 * `homeSports` — every sport (board LandHomeHeroB, as a section): the headline, the sentence and
 * five player cards from five sports fanned over their surfaces, each with where it trains today.
 * The cards are the one player card (`components/land/kit/player-card.tsx`, PAGE-TYPES 15).
 */
export interface HomeSportsSection extends SectionBase {
  _type: "homeSports";
  /** The five cards, each with today's venue tag under it ("Court 1 · 17:00"). */
  cards: { card: PlayerCardData; venue: string }[];
  /** The words every card shares. */
  cardLabels: PlayerCardLabels;
  /** "Explore every sport". */
  link?: LinkRef;
}

/** `homeSafety` — guardian safety on night: `safetyHighlight` with the zoomed phone and its lift. */
export interface HomeSafetySection extends Omit<
  import("../safety").SafetyHighlightSection,
  "_type"
> {
  _type: "homeSafety";
  /** The one-time code lifted out in front of the phone. */
  lift?: ProductShot;
}

/**
 * `homeFacts` — Academorix at a glance: product facts counted from code, then the line about who
 * it is built with and where personal data is stored.
 */
export interface HomeFactsSection extends SectionBase {
  _type: "homeFacts";
  items: { value: string; label: string }[];
  /** "Built with academies in the UAE". */
  built?: string;
  /** "Personal data stored in the UAE". */
  residency?: string;
  /** "Piloting with an academy in the UAE". */
  pilot?: string;
}

/**
 * `homeFeature` — words beside one screen (board LandHome's academy websites): a check list whose
 * lines may carry a status chip, the way to the page, and the screen in its frame.
 */
export interface HomeFeatureSection extends SectionBase {
  _type: "homeFeature";
  body?: string;
  checks?: { text: string; status?: ShipStatus }[];
  link?: LinkRef;
  shot: ProductShot;
  /** The screen on the reading-start side. */
  flip?: boolean;
}

/**
 * `homeDataBand` — where your data lives (board LandHomeDataBand): one sentence, two keys and the
 * way to the Trust centre map, beside the map.
 */
export interface HomeDataBandSection extends SectionBase {
  _type: "homeDataBand";
  /** The sentence, set large: "Your academy's data stays in the UAE. …". */
  line: string;
  keys: { stored: string; ai: string };
  link?: LinkRef;
  /** The map: stored in the UAE, AI requests to the US and the EU. */
  shot: ProductShot;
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

/* ------------------------------------------------------------------------ the one player card */

/**
 * One value a coach entered on the one player card: a rating (1 to 99), a time in seconds, a
 * distance in metres, skills passed, or a word for a stat that has no number ("Pass", "Next").
 */
export interface PlayerCardValue {
  /** The stat's key in the sport's card config (`CARD_CONFIGS[sport].stats` or `.line`). */
  key: string;
  value?: number;
  /** Shown instead of a number ("Pass"). */
  text?: string;
}

/**
 * One athlete's player card (the Player Card Lab standard, PAGE-TYPES 15): the card's layout, stat
 * names, overall, tier and time format come from the sport registry (`sport(key).card`); this holds
 * the athlete, the coach's values and the words on the card. An athlete is named by first name only;
 * the cast is fictional.
 */
export interface PlayerCardData {
  /** Stable id ("zayd"). */
  key: string;
  /** Sport registry key: football, basketball, swimming, karate… */
  sport: string;
  /** First name only. */
  name: string;
  /**
   * The cut-out photo, with the guardian's consent (a file in `/cast`, "photo-zayd"). Without it
   * the card shows `character`.
   */
  photo?: string;
  /** The athlete's own drawn character, cut out in the same pose ("char-zayd"). */
  character?: string;
  /** Under the big figure: "against U10 · midfield", "50 m freestyle", "6th kyu". */
  sub: string;
  /** The short tag on the name plate: "MID", "FREE", "KYU". */
  tag: string;
  /** The big figure where the registry has none: the kyu of a belt card ("6"). */
  figure?: string;
  /** A level card's level (gymnastics). */
  level?: number;
  /** A belt card's belt, one of the sport's belt options ("Orange"). */
  belt?: string;
  /** The coach's values. */
  values: PlayerCardValue[];
  /** A stat line under the ratings (basketball: points, rebounds, assists, field goals). */
  line?: PlayerCardValue[];
  /** The foot line: "U10 Boys · 2026/27". */
  group: string;
  /** The academy on the foot ("Elite Sports Academy", the demo academy). */
  academy: string;
  /** The back: what the family reads. */
  back: {
    bests: { label: string; value: string }[];
    /** What the coach wants next. */
    next: string;
    /** Who approved the card, and when: "Omar Haddad · 3 Nov 2026". */
    by: string;
    /** Sessions attended this season, and of how many. */
    done: number;
    of: number;
  };
}

/** The words every player card shares. */
export interface PlayerCardLabels {
  /** The card's button: "Turn {name}'s card over". */
  turn: string;
  /** The chip of a card of times: "Best times". */
  bestTimes: string;
  /** "Level {level}". */
  level: string;
  /** "{belt} belt". */
  belt: string;
  /** On the back: "Personal bests". */
  bests: string;
  /** "Next to work on". */
  next: string;
  /** "Sessions this season · {done} of {of}". */
  sessions: string;
  /** "Approved by {by}". */
  approved: string;
  /**
   * The sentences a screen reader hears. `{name}`, `{sport}`, `{tier}`, `{figure}`, `{sub}`,
   * `{chip}`, `{stats}`: "{name}'s {sport} card. {tier}, overall {figure}, {sub}. {stats}."
   */
  srRating: string;
  /** A card with no tier: "{name}'s {sport} card. {chip}, no tier. {stats}." */
  srPlain: string;
  /** The back: "On the back: {bests}. Next to work on: {next}. {sessions}. {approved}." */
  srBack: string;
}

/**
 * `playerCardHolo` — "A card worth earning" (board LandPlayerCardHolo, drawn with the one player
 * card): the words and points, the showcase stage that plays through the ten sports (3.5 s each,
 * the tier-up wipe between) until the visitor picks a card, the shelf of ten cards to pick from,
 * and the tier ladder from the registry's thresholds.
 */
export interface PlayerCardHoloSection extends SectionBase {
  _type: "playerCardHolo";
  points?: string[];
  links?: LinkRef[];
  /** The ten cards, one per sport, in the order the stage plays them. */
  cards: PlayerCardData[];
  cardLabels: PlayerCardLabels;
  labels: {
    /** The toggle: "Show the back" / "Show the front". */
    showBack: string;
    showFront: string;
    /** Beside the toggle: "Point at the card to tilt it. Press it to turn it over." */
    hint: string;
    /** On a touch screen: "Drag across the card to tilt it. Tap it to turn it over." */
    hintTouch?: string;
    /** The play control's name: "Play through the sports". */
    auto: string;
    /** Its visible word: "Auto". */
    autoShort: string;
    /** Its state: on, paused, off. */
    autoOn: string;
    autoPaused: string;
    autoOff: string;
    pickTitle: string;
    pickBody?: string;
    /** A card on the shelf, as a button: "Show {name}'s {sport} card". */
    pickCard: string;
    /** The shelf's arrows: "Earlier cards" / "More cards". */
    shelfPrevious: string;
    shelfNext: string;
    ladderTitle: string;
    ladderBody?: string;
    /** Tier rules; `{silver}`, `{gold}`, `{elite}` are the registry's thresholds. */
    tierRules: { bronze: string; silver: string; gold: string; elite: string };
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

/**
 * `homeCta` — the closing band of the home: `cta` with the speed bars sweeping behind the headline
 * when it comes into view (PAGE-TYPES 13). Same fields as `cta`.
 */
export interface HomeCtaSection extends Omit<CtaSection, "_type"> {
  _type: "homeCta";
}

export type LandHomeSection =
  | HomeCtaSection
  | HomePricingSection
  | HomeAppsSection
  | PlayerCardHoloSection
  | PersonaCardsSection
  | HomeCapabilitiesSection
  | HomeHeroSection
  | HomePlatformSection
  | HomeDaySection
  | HomeSportsSection
  | HomeSafetySection
  | HomeFactsSection
  | HomeFeatureSection
  | HomeDataBandSection;
