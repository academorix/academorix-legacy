/**
 * New section types of the "trust" area of the 2026-11 redesign (`/trust`, the trust centre), and
 * the residency map that the existing `dataResidency` section carries in its optional `map` field.
 * Each section is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/trust.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/trust/`.
 *
 * Facts that live in code are never typed here: a data region's cloud region, whether it is live or
 * coming, and its flag come from the data-region registry in `@academorix/domain`
 * (`data-regions.ts`). A place's words may carry `{cloudRegion}`, filled from that registry.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ProductShot } from "../land.constant";

/** One line of the hero's residency card, behind its icon. */
export interface TrustLine {
  icon?: IconKey;
  text: string;
}

/** One card of the trust centre's hero scene: who reads the data, or who helps run the service. */
export interface TrustSceneCard {
  icon?: IconKey;
  /** ISO code of the flag before the title (`US`, `EU`); the hub's comes from the registry. */
  flag?: string;
  title: string;
  body: string;
  /** Provider names, drawn as their tiles (only providers the product's code uses). */
  providers?: string[];
}

/**
 * The trust centre's hero scene (board LandSecurity, 15 Nov): who reads the academy's data on the
 * start side, the data itself in the middle (stored in the live data region), and who helps run the
 * service on the end side, joined by lines.
 */
export interface TrustScene {
  /** Accessible description of the whole scene. */
  label: string;
  readersLabel: string;
  helpersLabel: string;
  readers: TrustSceneCard[];
  hub: { label: string; title: string; body: string; chips: string[] };
  helpers: TrustSceneCard[];
}

/**
 * `trustHero` — the top of the trust centre (light): eyebrow, the page title, a lead, a button and
 * a link, two chips, and the scene of who reads the data and who helps run the service. `card` is
 * the earlier night hero's residency card, kept for documents that still carry it.
 */
export interface TrustHeroSection extends SectionBase {
  _type: "trustHero";
  title: string;
  body: string;
  /** The first is a button (never the lime one: the page's lime action is lower down), the second a quiet link. */
  ctas?: Cta[];
  /** Chips under the actions; `flag` puts the live data region's flag before the words. */
  chips?: { text: string; flag?: boolean }[];
  scene?: TrustScene;
  card?: { title: string; body: string; lines: TrustLine[] };
}

/** One layer of `securityHero`: a numbered card with its chips. */
export interface SecurityLayer {
  title: string;
  body: string;
  chips?: { text: string; tone?: "ok" | "warn" }[];
}

/**
 * `securityHero` — the top of `/security` (board LandSecurityPage): a label with its audience, the
 * title with its marked words, a lead and the actions, then the layers a request passes through
 * (stepped cards) beside a cropped screen (the access log) with one lifted line, and a caption.
 */
export interface SecurityHeroSection extends SectionBase {
  _type: "securityHero";
  /** "For IT, procurement and data protection officers", after the eyebrow. */
  audience?: string;
  title: string;
  body: string;
  /** The page's own lime action first, then the second (outline). */
  ctas?: Cta[];
  /** Accessible name of the layers. */
  layersLabel: string;
  layers: SecurityLayer[];
  shot: ProductShot;
  /** The line lifted out in front of the screen. */
  lift?: { title: string; body: string };
  caption?: string;
}

/**
 * One place on the data residency hero's map. Where it sits comes from code by `key`
 * (`components/land/sections/trust/residency-hero.tsx`); a data region of the registry (`uae`,
 * `ksa`) takes live or coming from it.
 */
export interface ResidencyPin {
  key: string;
  name: string;
  body: string;
  /** The chip's word ("Live", "Coming"); none for a processing-only place. */
  chip?: string;
  /** ISO code of the flag (`AE`, `SA`, `US`, `EU`); a registry region gives its own. */
  flag?: string;
  /** What happens there, for the point's popover: stored, or processed only and not kept. */
  happens?: string;
  /** The provider and its region, for the popover ("Amazon Web Services, me-central-1"). */
  providerRegion?: string;
  /** The popover's short checks, one line each (LandTrustMapStates v52). */
  facts?: string[];
}

/**
 * The words of a map point's popover (PAGE-TYPES 23, "the data map"): the labels over what happens
 * at the point and over its provider's region, the link to the Trust page, the close button.
 */
export interface TrustMapCard {
  /** "What happens here". */
  happensLabel: string;
  /** "Provider and region". */
  providerLabel: string;
  /** The link to the Trust page (a link that stays on the site). */
  link: { label: string; href: string };
  /** The popover's close button, e.g. "Close". */
  close: string;
}

/**
 * `residencyHero` — the top of `/trust/data-residency` (board LandDataResidency): a label with its
 * audience, the question and its answer, a lead and the actions, then a dotted map with the places
 * labelled, the academy's own region lifted out, and on a phone a legend instead of the labels.
 */
export interface ResidencyHeroSection extends SectionBase {
  _type: "residencyHero";
  audience?: string;
  title: string;
  body: string;
  ctas?: Cta[];
  map: {
    /** Accessible description of the map. */
    label: string;
    pins: ResidencyPin[];
    lift: { label: string; title: string; body: string };
    /** The popover that opens on a point (hover, focus or tap). */
    card?: TrustMapCard;
    /** The phone's legend: one line per place group. */
    legend: { name: string; flag?: string; chip?: string; body?: string; key?: string }[];
  };
}

/** `trustChecks` — the head on the start side, a list of checks on the end side ("Who can see it"). */
export interface TrustChecksSection extends SectionBase {
  _type: "trustChecks";
  checks: string[];
  /** `centre`: the head centred, the checks in a row under it (LandDataResidency v52). */
  layout?: "split" | "centre";
}

/** `trustQa` — questions with their answers, all open, side by side ("What procurement teams ask first"). */
export interface TrustQaSection extends SectionBase {
  _type: "trustQa";
  items: { q: string; a: string }[];
  /** `split`: the head on the start side, the answers stacked as cards on the end side (4 to 8). */
  layout?: "row" | "split";
  /** `accordion` (with `split`): the answers fold, the first one open (`/trust/how-academies-are-verified`). */
  variant?: "accordion";
}

/**
 * `trustClosing` — the closing band of `/security` and `/trust/data-residency`: an optional
 * eyebrow, the title and lede, two actions and the fine print. Unlike the shared band, each action
 * keeps its own variant, so the page's one lime action can be the hero's (owner, 15 Nov).
 */
export interface TrustClosingSection extends SectionBase {
  _type: "trustClosing";
  title: string;
  primary: Cta;
  secondary?: Cta;
  fine?: string;
  /**
   * An example certificate with the certificate seal on the end side (ACA-2323): the picture in
   * words (`label`) and its sample lines. Drawn by `verification/seal.tsx`.
   */
  seal?: { label: string; award: string; name: string; line: string; check: string };
}

/**
 * `trustNext` — the previous / next cards of the page's sibling group ("Keep exploring Platform
 * and scale"), from the product bar's data, above the closing band. No fields of its own.
 */
export interface TrustNextSection extends SectionBase {
  _type: "trustNext";
}

/** One row of `trustAccess`: words beside a shot. */
export interface TrustAccessRow {
  eyebrow?: string;
  title: string;
  body: string;
  checks?: string[];
  shot?: ProductShot;
}

/** `trustAccess` — "Who can see what": a section head, then rows of words beside a shot, alternating. */
export interface TrustAccessSection extends SectionBase {
  _type: "trustAccess";
  rows: TrustAccessRow[];
}

/**
 * What a place on the residency map is. A data region of the registry (`key` = its id, `uae`,
 * `ksa`) takes its kind from the registry's status (live: `stored`, coming soon: `future`); a
 * planned region is never shown.
 */
export type TrustPlaceKind = "stored" | "ai" | "sub" | "future" | "demo";

/**
 * One place on the map and in its list. Where it sits on the map, its flag and its arc come from
 * code by `key` (`src/components/land/sections/trust/places.ts`); a key with no geometry is listed only.
 */
export interface TrustPlace {
  /** Stable id: `uae`, `ksa`, `us-ai`, `se-ai`, `us-subs`, `eu-subs`, `demo`. */
  key: string;
  kind: TrustPlaceKind;
  /** The full name, e.g. "United Arab Emirates". */
  name: string;
  /** The map label's name, e.g. "UAE". */
  short: string;
  /** The map label's second part, e.g. "Stored here" (a coming region shows its chip instead). */
  role?: string;
  /** The chip's word, e.g. "Live", "Processed, not used to train models", "Coming". */
  chip?: string;
  /** One muted line under the name, e.g. "Amazon Web Services, UAE region ({cloudRegion})". */
  where: string;
  /** The points, as short lines. */
  points: string[];
  /** One line at the foot of the map card. */
  foot?: string;
  /** The list's muted line under the name, where it differs from the map card's `where`. */
  listWhere?: string;
  /** The list's points, where they differ from the map card's `points` (shorter lines). */
  listPoints?: string[];
  /** What happens there, for the point's popover: stored, or processed only and not kept. */
  happens?: string;
  /** The provider and its region ("Amazon Web Services, {cloudRegion}"); `{cloudRegion}` is filled from the registry. */
  providerRegion?: string;
  /** The popover's short checks, one line each (LandTrustMapStates v52). */
  facts?: string[];
}

/** The words of the residency map: places, legend, controls and the list under it. */
export interface TrustResidencyMap {
  /** Accessible name of the map, e.g. "Map: where academy data is stored and processed". */
  label: string;
  /** The pill on an AI-processing arc, e.g. "Processing only". */
  arcLabel: string;
  /** "Your academy": the point every arc starts from, and its card. */
  home: { label: string; body: string; points: string[] };
  /** Over the list of what is stored, in the stored region's card ("Stored here"). */
  storedLabel: string;
  /** The popover of a point (hover, focus or tap): its labels, the link to the Trust page, close. */
  card?: TrustMapCard;
  places: TrustPlace[];
  legend: { stored: string; ai: string; sub: string; future: string };
  /** "Use Tab to move between places". */
  hint: string;
  /** The motion switch: "Pause animation" / "Play animation". */
  pause: string;
  play: string;
  /** Heading of the list under the map: "Every place on the map, as a list". */
  listTitle: string;
  /** Lines under the list: a bold start and the rest ("Global network:" + "Cloudflare, …"). */
  more: { icon?: IconKey; lead: string; text: string }[];
  /** "All sub-processors" (to `#sub-processors`). */
  link?: { label: string; href: string };
}

/* ------------------------------------------------- trust centre, security and data residency */

/** One provider row of `subProcessorTable`. */
export interface SubProcessorRow {
  purpose: string;
  data: string;
  /** Where it is processed, as words ("UAE · me-central-1", "Global network"). */
  location: string;
  /** ISO code of the flag beside `location` (`AE`, `US`, `EU`, `SA`); none for a global network. */
  country?: string;
  /** The provider's name, drawn as its tile. */
  provider: string;
}

/**
 * `subProcessorTable` — the trust centre's provider table, grouped by purpose ("Core
 * infrastructure", "AI", …): purpose, data, location with its flag, and the provider's tile.
 */
export interface SubProcessorTableSection extends SectionBase {
  _type: "subProcessorTable";
  /** The four column heads: purpose, data, location, provider. */
  columns: string[];
  groups: { label: string; rows: SubProcessorRow[] }[];
  note?: string;
}

/** `trustSays` — a strip of short statements in display type, each with a line under it. */
export interface TrustSaysSection extends SectionBase {
  _type: "trustSays";
  items: { title: string; body: string; link?: LinkRef }[];
}

/**
 * `trustRow` — words beside a screen (security and data residency): eyebrow, title, lede,
 * checks and a link on one side; on the other a shot with its caption. `aside` is a second, small
 * screen under the words.
 */
export interface TrustRowSection extends SectionBase {
  _type: "trustRow";
  checks?: string[];
  link?: LinkRef;
  /** The shot on the start side. */
  flip?: boolean;
  /** The screen; a row without one sets its checks beside the words instead. */
  shot?: ProductShot;
  /** The caption's bold first words ("Backups"); the rest is `shot.caption`. */
  captionLead?: string;
  aside?: ProductShot;
}

/**
 * `trustWalls` — tenant isolation: the words and checks beside the drawing of a request passing
 * two checks (the application, then the database) and landing on its own academy's rows only.
 */
export interface TrustWallsSection extends SectionBase {
  _type: "trustWalls";
  checks?: string[];
  flow: {
    /** "A request" and what it asks ("Open the U12 Girls register"). */
    requestLabel: string;
    request: string;
    steps: { title: string; body: string; icon?: IconKey }[];
    /** The two outcomes: its own academy's rows, and another academy's (none). */
    outcomes: { title: string; body: string; kind: "own" | "none" }[];
  };
  /** The line under the drawing, a bold start and the rest. */
  captionLead?: string;
  caption?: string;
}

/**
 * `trustSteps` — numbered steps as cards (incident response, how an AI question travels), with an
 * optional row of rules under them. `split`: the lede sits beside the title on wide screens.
 */
export interface TrustStepsSection extends SectionBase {
  _type: "trustSteps";
  split?: boolean;
  items: { title: string; body: string }[];
  rules?: { title: string; items: string[] };
}

/**
 * `trustCards` — cards with an icon (responsible disclosure, the data tools). `layout: "side"`
 * puts the head beside the cards (with its links); `"below"` puts the cards under a split head.
 */
export interface TrustCardsSection extends SectionBase {
  _type: "trustCards";
  layout?: "side" | "below";
  links?: LinkRef[];
  items: { icon?: IconKey; title: string; body: string }[];
  note?: string;
}

/** `trustRoadmap` — what holds today and what comes next, as columns under a status chip. */
export interface TrustRoadmapSection extends SectionBase {
  _type: "trustRoadmap";
  items: { chip: string; tone?: "ok" | "next"; title: string; points: string[] }[];
}

/** One row of `trustProviders`' ledger: what a provider receives and where. */
export interface TrustProviderRow {
  title: string;
  body: string;
  providers: string[];
  where: string;
  whereNote?: string;
}

/**
 * `trustProviders` — the providers by name: the head (with its links) beside either plain name
 * tiles (`tiles`) or a ledger of what each receives and where (`rows`).
 */
export interface TrustProvidersSection extends SectionBase {
  _type: "trustProviders";
  links?: LinkRef[];
  tiles?: string[];
  rows?: TrustProviderRow[];
  note?: string;
}

/**
 * `regionCells` — one card per data region. A cell whose `key` is a data region of the registry
 * (`uae`, `ksa`) takes live or coming from the registry; a planned one is left out.
 */
export interface RegionCellsSection extends SectionBase {
  _type: "regionCells";
  cells: {
    key: string;
    name: string;
    /**
     * The chip's word: "Live" (or a location's signed status, "Active (temporary)", "Paused due
     * to current circumstances"), or for a region not live yet its opening date as a rollout token
     * (`{{opens:ksa}}`, ACA-2318), never a typed "Coming" or "Planned". The UAE is never dated
     * (legal v2.2, ACA-2523) and has no cell: no UAE token anywhere.
     */
    chip: string;
    /**
     * For a cell the registry does not list: live, or dated (opens on the rollout's date). Any
     * cell can be paused: a hosting location paused due to current circumstances (the owner-signed
     * interim EU hosting package, 3 Dec 2026, ACA-3137), whatever the registry says.
     */
    status?: "live" | "dated" | "paused";
    /** ISO code of the flag (`AE`, `SA`, `EU`); a registry region gives its own. */
    flag?: string;
    body: string;
    points: string[];
  }[];
}

export type LandTrustSection =
  | TrustHeroSection
  | SecurityHeroSection
  | ResidencyHeroSection
  | TrustChecksSection
  | TrustQaSection
  | TrustClosingSection
  | TrustNextSection
  | TrustAccessSection
  | SubProcessorTableSection
  | TrustSaysSection
  | TrustRowSection
  | TrustWallsSection
  | TrustStepsSection
  | TrustCardsSection
  | TrustRoadmapSection
  | TrustProvidersSection
  | RegionCellsSection;
