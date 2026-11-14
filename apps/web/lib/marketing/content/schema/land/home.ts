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
 * `@academorix/domain`. These fields hold the words around them.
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

export type LandHomeSection = HomePricingSection | HomeAppsSection;
