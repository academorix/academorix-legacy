/**
 * The 2026-11 redesign's shared content types: the product shot and photo objects every new
 * section uses, and the generic new sections (words beside a shot, the platform's module grid and
 * tour bands, a band for a product shown before launch). Page-specific new sections live in
 * `./land/<area>.ts`.
 *
 * Rules the Studio enforces too: status is a field (never typed into a title), numbers come from
 * code (the price book, the sport registry), and a shot never shows a real child.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { Cta, LinkRef, SanityImageRef, SectionBase } from "./core";
import type { IconKey } from "./icons";

/** Whether a part of the product is on sale today. `shipped` shows no chip. */
export type ShipStatus = "shipped" | "beta" | "coming";

/**
 * A product shot: a picture of a real screen in a frame. `src` is the picture shipped with the
 * site (`/shots/<name>.webp`); an `image` uploaded in Sanity replaces it.
 */
export interface ProductShot {
  /**
   * The frame, by what is shown (docs/standards/ui.md, "Frames"): `browser` a web page of the
   * console or an academy site; `window` the desktop app; `phone` the app on an iPhone; `android`
   * only for something only Android has; `tablet` the front-desk station; `detail` / `stage` a
   * component or a fragment of a screen, shown on the stage without a device.
   */
  frame: "browser" | "window" | "phone" | "android" | "tablet" | "detail" | "stage";
  /** The screenshot's own theme (the frame's chrome follows it). Unset: read from the picture. */
  theme?: "light" | "dark";
  src: string;
  image?: SanityImageRef;
  /** Pixel size of `src` (for the layout box; the picture scales to its column). */
  width: number;
  height: number;
  /** What the screen shows, for people who cannot see it. */
  alt: string;
  /** One short sentence under the shot. */
  caption?: string;
  /** The address in a browser frame's bar, e.g. `elitesports.academorix.com`. */
  url?: string;
  status?: ShipStatus;
  /**
   * How the frame sits on the page (PAGE-TYPES section 7, land.css "product frames"); each one
   * can also be set by the component drawing the shot (the document wins when both say).
   */
  /** Browser and window frames: a screen that stands alone sits in the pale tray. */
  tray?: boolean;
  /** Browser and window frames: edges the section or card cuts (straight, no shadow there). */
  flush?: ("b" | "r" | "l")[];
  /**
   * Phone frames: the zoomed phone cut by its card's bottom edge; `true` shows the top 58% of
   * the phone, a number from 0.3 to 1 sets that share.
   */
  crop?: boolean | number;
  /**
   * Browser frames: `address` draws the bar with the address (an academy's own site, where the
   * address matters); `none` keeps the frame bare. Unset: the bar only for an academy-site `url`.
   */
  bar?: "address" | "none";
}

/** A photograph from the site's library (`lib/marketing/photos.ts`); an `image` uploaded in Sanity replaces it. */
export interface PhotoRef {
  /** Library id, e.g. `img-037`. */
  photo: string;
  image?: SanityImageRef;
  caption?: string;
}

/** The picture beside some words: a shot, a photo, or both (the photo behind, the shot in front). */
export interface Media {
  shot?: ProductShot;
  photo?: PhotoRef;
}

/** Who a part of the platform is for. Labels come from `siteSettings.land.roles`. */
export type RoleKey =
  | "owner"
  | "admin"
  | "coach"
  | "frontDesk"
  | "finance"
  | "medical"
  | "family"
  | "athlete"
  | "marketing"
  | "authority";

/**
 * `featureRow` — words beside one picture. Rows alternate down a page: `flip` puts the picture on
 * the reading-start side.
 */
export interface FeatureRowSection extends SectionBase, Media {
  _type: "featureRow";
  title: string;
  body?: string;
  checks?: string[];
  flip?: boolean;
  status?: ShipStatus;
  /** Shown beside the status chip, e.g. "Planned for early 2027". */
  statusNote?: string;
  link?: LinkRef;
  who?: RoleKey[];
}

/** `moduleGrid` — home: the parts of the platform as cards, each with a shot, who it is for and its tour. */
export interface ModuleGridSection extends SectionBase {
  _type: "moduleGrid";
  link?: LinkRef;
  items: {
    /** Stable id of the part (`schedule`, `front-desk`, …). */
    module: string;
    title: string;
    body: string;
    pictogram?: PictogramName;
    icon?: IconKey;
    who: RoleKey[];
    shot?: ProductShot;
    href: string;
    /** The link's words, e.g. "Schedule and attendance tour". */
    linkLabel: string;
    status?: ShipStatus;
    /** A part of this card that is not shipped, named beside a Coming chip ("Academy websites"). */
    comingNote?: string;
  }[];
}

/** `moduleTour` — the platform page: one band per part of the platform. */
export interface ModuleTourSection extends SectionBase {
  _type: "moduleTour";
  /** "01" … "09". */
  number: string;
  title: string;
  status?: ShipStatus;
  features: { title: string; body: string; status?: ShipStatus }[];
  who: RoleKey[];
  shots: ProductShot[];
  photo?: PhotoRef;
  flip?: boolean;
  tourLink?: LinkRef;
}

/**
 * `productBand` — a band for a product shown before it is on general sale (Academorix Oversight
 * for sports authorities). Its action is never the page's lime action.
 */
export interface ProductBandSection extends SectionBase, Media {
  _type: "productBand";
  title: string;
  body: string;
  badges?: { label: string; kind: "beta" | "coming" | "invitation" }[];
  points?: { title: string; body: string; pictogram?: PictogramName; icon?: IconKey }[];
  cta?: Cta;
  link?: LinkRef;
}

export type LandCoreSection =
  | FeatureRowSection
  | ModuleGridSection
  | ModuleTourSection
  | ProductBandSection;
