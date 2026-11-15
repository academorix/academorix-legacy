/**
 * New section types of the "trust" area of the 2026-11 redesign (`/trust`, the trust centre), and
 * the residency map that the existing `dataResidency` section carries in its optional `map` field.
 * Each section is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/trust.ts` and drawn by
 * `apps/web/components/land/sections/trust/`.
 *
 * Facts that live in code are never typed here: a data region's cloud region, whether it is live or
 * coming, and its flag come from the data-region registry in `@academorix/domain`
 * (`data-regions.ts`). A place's words may carry `{cloudRegion}`, filled from that registry.
 */
import type { Cta, LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ProductShot } from "../land";

/** One line of the hero's residency card, behind its icon. */
export interface TrustLine {
  icon?: IconKey;
  text: string;
}

/**
 * `trustHero` — the top of the trust centre, on night: eyebrow, the page title, a lead, a quiet
 * button and a link, and on the far side a card that says where the data is stored (the flag is the
 * live data region's, from the registry).
 */
export interface TrustHeroSection extends SectionBase {
  _type: "trustHero";
  title: string;
  body: string;
  /** The first is a button (never the lime one: the page's lime action is lower down), the second a quiet link. */
  ctas?: Cta[];
  card: { title: string; body: string; lines: TrustLine[] };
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
 * code by `key` (`components/land/sections/trust/places.ts`); a key with no geometry is listed only.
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
  shot: ProductShot;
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
    /** The chip's word ("Live", "Coming"). */
    chip: string;
    /** For a cell the registry does not list. */
    status?: "live" | "coming";
    /** ISO code of the flag (`AE`, `SA`, `EU`); a registry region gives its own. */
    flag?: string;
    body: string;
    points: string[];
  }[];
}

export type LandTrustSection =
  | TrustHeroSection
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
