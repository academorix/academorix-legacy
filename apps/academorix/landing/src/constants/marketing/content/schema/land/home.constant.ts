/**
 * New section types of the "home" area of the 2026-11 redesign. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/home.constant.ts`, drawn by
 * `apps/academorix/landing/src/components/land/sections/home/`.
 *
 * The home's other sections keep their earlier types (`personaHero`, `sportSwitcher`,
 * `dayTimeline`, `academyCharts`, `rtlDemo`, `safetyHighlight`, `aiTeaser`, `solutionIndex`), each
 * with the optional fields the redesign adds in its own schema file.
 *
 * Numbers never live here: prices, allowances and the trial come from the price book in
 * `@academorix/domain`; a card's overall, tier, stat names and time format come from the sport
 * registry. These fields hold the words around them and the illustrative values a coach entered.
 */
import type { CtaSection, LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ProductShot, ShipStatus } from "../land.constant";
import type { SafetyHighlightSection } from "../safety.constant";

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
  /** The label above the sentence: "Registration · Guardian, in the app". */
  label: string;
  body: string;
}

/**
 * `homeDay` — a day at the academy (board LandHomeHeroA, as a section): the busiest hour as one
 * scene (the console's register at 17:02, the kiosk at 16:58, the family's pickup at 18:05 with the
 * code lifted out). The day as one thread of stops is its own section, `homeThread`, after it.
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
}

/**
 * `homeThread` — the day thread, 09:12 to 21:14 (PAGE-TYPES 13): the line draws, a runner fills it to
 * the next stop every 4 s, the stop's square turns lime and its sentence changes below; one pass,
 * then it rests on the first stop; it stops when the visitor presses a stop, Previous or Next.
 */
export interface HomeThreadSection extends SectionBase {
  _type: "homeThread";
  /** The whole thread's name for assistive technology: "One child's day in six stops, from 09:12 to 21:14". */
  groupLabel: string;
  stops: HomeDayStop[];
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
 * `homeSportCards` — "Every sport, one card" (board LandHomeV3P2, PAGE-TYPES 13 and 14): the ONLY
 * card section of the home. A shelf of ten sport cards that scrolls sideways (the kit's Rail) and
 * one large interactive card beside it. The shelf moves on one card every 3.5 s through the ten
 * sports while the large card changes to that sport with the tier-up wipe; one loop, then it rests
 * on the first card; it stops when the visitor drags, scrolls, picks a card or presses pause.
 * The cards are the one player card (`src/components/land/kit/player-card.tsx`).
 */
export interface HomeSportCardsSection extends SectionBase {
  _type: "homeSportCards";
  /** The ten cards in the order the shelf shows them, each with where it trains today. */
  cards: {
    card: PlayerCardData;
    /** "Pool lanes 3 to 4". */
    venue: string;
    /** "17:00". */
    time: string;
    /** Under the large card: "Times and splits". */
    what: string;
  }[];
  /** The words every card shares. */
  cardLabels: PlayerCardLabels;
  /** "Explore every sport". */
  link?: LinkRef;
  labels: {
    /** The shelf's name: "Player cards from ten sports at Elite Sports Academy". */
    shelf: string;
    /** The shelf's arrows. */
    previous: string;
    next: string;
    /** A shelf card as a button: "Show {name}'s {sport} card". */
    pickCard: string;
    /** Under the large card on a pointer device / on touch. */
    hint: string;
    hintTouch: string;
    /** The turn control. */
    showBack: string;
    showFront: string;
    /** The pause control's names: "Pause the sports", "Play the sports". */
    pause: string;
    play: string;
    /** Shown on the control: "Pause" / "Play". */
    pauseShort: string;
    playShort: string;
  };
}

/** `homeSafety` — guardian safety on night: `safetyHighlight` with the zoomed phone and its lift. */
export interface HomeSafetySection extends Omit<SafetyHighlightSection, "_type"> {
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
  /** "Personal data hosted in Helsinki, Finland, for now". */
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
  /** The sentence, set large: where academy data is stored (`DATA_LOCATION`). */
  line: string;
  keys: { stored: string; ai: string };
  link?: LinkRef;
  /** The map: where data is stored (`DATA_LOCATION`), AI requests to the US and the EU. */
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
   * A cut-out photo from the library. Never drawn on a public page (ACA-2814, ACA-3126): the card
   * always shows `avatar`, the child's own drawn character.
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
   * @deprecated Kept only so stored Studio content still parses. A public page never draws it: a
   * card on the landing shows `character`, never a realistic photo of a child (ACA-2814).
   */
  photo?: string;
  /**
   * The athlete's own drawn 3D character, cut out ("char-zayd", a file in `/cast`). Without one the
   * card shows the sport's pictogram, never another athlete's character.
   */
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
 * `PlayerCardHoloSection` is no longer a section of the home (the home's one card section is
 * `homeSportCards`). Only its `labels` shape stays: the athlete's scene of `personaHero`
 * (`../home.constant.ts`) still reads the interactive card's words from it.
 */
export interface PlayerCardHoloSection extends SectionBase {
  _type: "playerCardHolo";
  points?: string[];
  links?: LinkRef[];
  cards: PlayerCardData[];
  cardLabels: PlayerCardLabels;
  labels: {
    showBack: string;
    showFront: string;
    hint: string;
    hintTouch?: string;
    auto: string;
    autoShort: string;
    autoOn: string;
    autoPaused: string;
    autoOff: string;
    pickTitle: string;
    pickBody?: string;
    pickCard: string;
    shelfPrevious: string;
    shelfNext: string;
    ladderTitle: string;
    ladderBody?: string;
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

/* ----------------------------------------------------------------------- the languages */

/**
 * One language of the demo, written in that language. `language` holds the notice's lines in a fixed
 * order, as plain strings that a site translation never touches (the key is one of the translator's
 * technical keys, `translate.ts`): the three screens are written by hand in each language and must
 * not follow the page's locale. The order:
 *
 * 0 name in its own script (the switch) · 1 crumb ("Messages") · 2 page ("New notice") · 3 chip
 * ("Draft") · 4 "To" · 5 the recipients · 6 "Notice" · 7 the notice's title · 8 date and time ·
 * 9 fee line · 10 "Delivered" · 11 "14 of 14" · 12 "Back" · 13 the send button · 14 the phone's
 * title ("Notices") · 15 the notice's label ("Notice") · 16 the sender · 17 the body · 18 the
 * phone's fee line.
 */
export interface HomeLanguage {
  /** `lang` attribute: "en", "ar", "ru". */
  code: string;
  dir: "ltr" | "rtl";
  language: string[];
}

/** One of the four proofs under the switch: a small moving demo and its sentence. */
export interface HomeLanguageProof {
  key: "mirror" | "pick" | "digits" | "money";
  title: string;
  body: string;
}

/**
 * `homeLanguages` — "One academy, every family's language" (PAGE-TYPES 24, board LandHomeV3P3): a
 * notice from the academy leaves a console frame and lands on three phones at once, a three-way
 * language switch turns the console frame to that language in place, and four proofs play as small
 * demos. Claims come from the product: the languages that ship, right to left, the digits rule and
 * the currency codes. The fifteen-language claim stays out until the product has them.
 */
export interface HomeLanguagesSection extends SectionBase {
  _type: "homeLanguages";
  /** English, العربية, Русский: the notice in each. */
  languages: HomeLanguage[];
  labels: {
    /** The console frame's name for assistive technology. */
    console: string;
    /** The three phones' group name. */
    phones: string;
    /** The switch's name: "Language of the console screen". */
    switch: string;
    /** The proofs' list name. */
    proofs: string;
  };
  proofs: HomeLanguageProof[];
  /** The demos' own words: the digits proof and the money proof. */
  demo: {
    /** "AED 450.00" and its Eastern Arabic twin. */
    latin: string;
    eastern: string;
    /** "Latin, the default" / "Chosen by the person". */
    latinNote: string;
    easternNote: string;
    /** The amount of the money proof: "3,299.00". */
    amount: string;
    /** The currency codes the money proof cycles: "AED", "SAR", "USD". */
    currencies: string[];
    /** The academy's own word that stays its own: "Level 4 gymnastics". */
    ownWord: string;
  };
}

/* ----------------------------------------------------------------------- academy websites */

/** One of the three invented academies the website frame cycles through. */
export interface HomeAcademySite {
  key: string;
  name: string;
  /** The address in the frame: "elitesports.sites.academorix.com". */
  host: string;
  initials: string;
  crest: "shield" | "roundel" | "diamond";
  /** The hero's ground, the accent and the button colour, as oklch values. */
  ground: string;
  accent: string;
  button: string;
  /** Lines on the hero ground: pool lanes, court lines, mat tiles. */
  lines: "pool" | "court" | "mat";
  headline: string;
  body: string;
  cta: string;
  /** "This week": time, class, branch. */
  rows: { time: string; name: string; place: string; color: string }[];
  sport: string;
  slots: [string, string];
  branches: string[];
  contact: string;
}

/**
 * `homeWebsites` — "Academy websites" (board LandHomeV3P4): words beside one academy site in a
 * browser frame that changes academy every 4 s across three invented academies (crest, colours, hero
 * ground and button colour change together); three changes, then it rests on the first; it stops on
 * hover and focus. None of the names, crests or colours belongs to a real club.
 */
export interface HomeWebsitesSection extends SectionBase {
  _type: "homeWebsites";
  body?: string;
  checks?: { text: string; status?: ShipStatus }[];
  link?: LinkRef;
  /** What the whole frame shows, for assistive technology. */
  alt: string;
  caption?: string;
  academies: HomeAcademySite[];
  /** The site's own fixed words: "Timetable", "Branches", "This week", "Directions", "Powered by". */
  words: {
    timetable: string;
    branches: string;
    seeTimetable: string;
    thisWeek: string;
    sport: string;
    directions: string;
    poweredBy: string;
    bookSlot: string;
  };
}

/**
 * `homeAiSidekick` — "Your academy's sidekick" (ACA-2386, the prototype in
 * /work/state/specs/ui/ai-sidekick): a dark band where Academorix AI is played for the owner, a
 * coach, a family and Vision, with the trust strip and the calls to action. Its words are code, not
 * document fields (`lib/marketing/content/ai-sidekick-*.ts`, English and Arabic), because each demo's
 * script and its copy move together; the document only places the band on the page.
 */
export interface HomeAiSidekickSection extends SectionBase {
  _type: "homeAiSidekick";
}

export type LandHomeSection =
  | HomeCtaSection
  | HomeAiSidekickSection
  | HomePricingSection
  | HomeAppsSection
  | PersonaCardsSection
  | HomeCapabilitiesSection
  | HomeHeroSection
  | HomePlatformSection
  | HomeDaySection
  | HomeThreadSection
  | HomeSportCardsSection
  | HomeLanguagesSection
  | HomeWebsitesSection
  | HomeSafetySection
  | HomeFactsSection
  | HomeFeatureSection
  | HomeDataBandSection;
