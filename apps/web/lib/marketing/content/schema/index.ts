/**
 * The marketing content model: document types and the section union. This file is the
 * list the Sanity schemas will be generated from — one document type per `DocType`, one
 * object type per `Section["_type"]`.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { AiSection } from "./ai";
import type { CoreSection, LinkRef, PatternKey, SanityImageRef, Seo } from "./core";
import type { HomeSection, PersonaKey } from "./home";
import type { PricingSection } from "./pricing";
import type { SafetySection } from "./safety";
import type { SolutionSection } from "./solutions";
import type { SportSection, SportTheme } from "./sports";

export type * from "./ai";
export type * from "./core";
export type * from "./home";
export type * from "./pricing";
export type * from "./safety";
export type * from "./solutions";
export type * from "./sports";
export type { IconKey } from "./icons";

export type Section =
  | CoreSection
  | HomeSection
  | SportSection
  | SafetySection
  | AiSection
  | SolutionSection
  | PricingSection;
export type SectionType = Section["_type"];

interface DocBase<T extends string> {
  _type: T;
  _id: string;
  /** URL segment(s) under the document type's base path. `home` is `/`. */
  slug: string;
  title: string;
  seo: Seo;
  sections: Section[];
  /**
   * Set on a translation that is still partly in the base language (or when the site falls
   * back to the English document): the page shows a "translation pending" notice.
   */
  translationPending?: boolean;
}

/** A free-standing page: home, safety, AI, trust, about, careers, contact, hubs. */
export interface PageDoc extends DocBase<"page"> {
  /** Route the page is served at (e.g. `/safety`). */
  path: string;
}

/** `/sports/[slug]` — slug is the sport registry key. */
export interface SportDoc extends DocBase<"sport"> {
  sport: string;
  summary: string;
  /** Short one-liner for menus and tiles, e.g. "Lane cards, sets & galas". */
  tagline: string;
  pictogram: PictogramName;
  /** `registry` = coded in the sport registry; `roadmap` = runs on the universal profile, dedicated card planned. */
  status: "registry" | "roadmap";
  theme: SportTheme;
}

/** `/solutions/[slug]` — a role or an organisation type. */
export interface SolutionDoc extends DocBase<"solution"> {
  kind: "role" | "organisation";
  summary: string;
  pictogram?: PictogramName;
}

/** `/resources/[slug]` — hubs that are stubs until content exists. */
export interface ResourceDoc extends DocBase<"resource"> {
  summary: string;
  status: "live" | "comingSoon";
}

/** `/legal/[slug]` — terms, privacy, DPA, cookies. */
export interface LegalDoc extends DocBase<"legal"> {
  summary: string;
  updated: string;
}

/** What the menu's right rail previews while an item is hovered or focused. */
export type NavPreview =
  | { kind: "persona"; persona: PersonaKey; proof: string }
  | { kind: "sport"; sport: string };

/** One navigation link. Shaped like a Sanity `navItem` object. */
export interface NavItem {
  title: string;
  description?: string;
  href: string;
  /** Brand pictogram name. */
  icon?: PictogramName;
  badge?: string;
  /** Surface motif for sport tiles. */
  motif?: PatternKey;
  preview?: NavPreview;
}

/**
 * A group of items inside a mega-menu. `layout` picks the visual treatment:
 * `feature` (one large tile — the menu's single volt surface), `tiles` (big cards, left
 * zone), `list` (pictogram + title + description rows), `numbered` (01–06 list),
 * `sportTiles` (motif tiles that preview a card), `helpTiles` (small support tiles).
 */
export interface NavGroup {
  key: string;
  title?: string;
  layout: "feature" | "tiles" | "list" | "numbered" | "sportTiles" | "helpTiles";
  columns?: 1 | 2;
  items: NavItem[];
  link?: LinkRef;
}

/** The right-hand "Explore / featured" rail of a menu. */
export type NavFeatured =
  | { kind: "ai"; eyebrow: string; title: string; body: string; badge: string; href: string; cta: string }
  | { kind: "preview"; eyebrow: string; defaultPreview: NavPreview; note: string }
  | { kind: "whatsNew"; eyebrow: string; items: { label: string; title: string; body: string; href: string; badge?: string }[] }
  | { kind: "trust"; eyebrow: string; title: string; body: string; links: LinkRef[] }
  | { kind: "engine"; eyebrow: string; steps: string[]; body: string; cta: LinkRef };

export interface NavMenu {
  key: string;
  title: string;
  /** Direct link when the menu has no panel. */
  href?: string;
  badge?: string;
  groups?: NavGroup[];
  featured?: NavFeatured;
}

/** Singleton `siteSettings.navigation`: header menus, the menus' footer bar, footer columns, CTAs. */
export interface NavigationDoc {
  _type: "navigation";
  _id: string;
  menus: NavMenu[];
  /** Shown along the bottom of every open menu. */
  footerLinks: LinkRef[];
  footer: { heading: string; items: NavItem[] }[];
  ctas: { demo: LinkRef; signIn: LinkRef };
}

/** Singleton `siteSettings`: defaults for metadata. */
export interface SiteSettingsDoc {
  _type: "siteSettings";
  _id: string;
  siteName: string;
  /** Default meta description. */
  description: string;
  /** Default share image. */
  ogImage?: SanityImageRef;
}

export interface DocTypeMap {
  page: PageDoc;
  sport: SportDoc;
  solution: SolutionDoc;
  resource: ResourceDoc;
  legal: LegalDoc;
}
export type DocType = keyof DocTypeMap;
export type AnyDoc = DocTypeMap[DocType];
