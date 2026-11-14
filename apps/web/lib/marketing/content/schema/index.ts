/**
 * The marketing content model: document types and the section union. This file is the
 * list the Sanity schemas will be generated from — one document type per `DocType`, one
 * object type per `Section["_type"]`.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { AboutSection } from "./about";
import type { AiSection } from "./ai";
import type { CoreSection, LinkRef, PatternKey, SanityImageRef, Seo } from "./core";
import type { HomeSection, PersonaKey } from "./home";
import type { LandCoreSection } from "./land";
import type { LandAreaSection } from "./land/index";
import type { LibraryListSection } from "./library";
import type { PricingSection } from "./pricing";
import type { SafetySection } from "./safety";
import type { SolutionSection } from "./solutions";
import type { SportSection, SportTheme } from "./sports";

export type * from "./about";
export type * from "./ai";
export type * from "./core";
export type * from "./home";
export type * from "./land";
export type * from "./land/index";
export type * from "./library";
export type * from "./pricing";
export type * from "./safety";
export type * from "./solutions";
export type * from "./site";
export type * from "./sports";
export type { IconKey } from "./icons";
import type { IconKey } from "./icons";

export type Section =
  | CoreSection
  | HomeSection
  | SportSection
  | SafetySection
  | AiSection
  | SolutionSection
  | PricingSection
  | AboutSection
  | LibraryListSection
  | LandCoreSection
  | LandAreaSection;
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
  /** Set by the loader when the English document stands in for a missing translation (noindex). */
  englishFallback?: boolean;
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
  status: "live";
}

/** `/legal/[slug]` — terms, privacy, DPA, cookies. */
export interface LegalDoc extends DocBase<"legal"> {
  summary: string;
  updated: string;
}

/** What the menu's right rail previews while an item is hovered or focused. */
export type NavPreview =
  | { kind: "persona"; persona: PersonaKey; proof: string }
  | { kind: "sport"; sport: string }
  | {
      kind: "screen";
      /** A real product screenshot in `public/product` (see `components/marketing/nav/product-screens`). */
      screen: ProductScreen;
      /** One line: the benefit this screen stands for. */
      proof: string;
      /** What the screenshot shows (alt text). */
      alt: string;
    };

/**
 * Product screenshots captured from the console's demo academy and the mobile app, cropped
 * and optimised to WebP in `apps/web/public/product/`.
 */
export type ProductScreen =
  | "owner-overview"
  | "structure"
  | "fixtures"
  | "schedule"
  | "registers"
  | "families"
  | "facilities"
  | "coach-today"
  | "family-home"
  | "athlete-card";

/** One navigation link. Shaped like a Sanity `navItem` object. */
export interface NavItem {
  title: string;
  description?: string;
  href: string;
  /** Brand pictogram name. */
  icon?: PictogramName;
  /** A UI icon instead of a pictogram, for things the pictogram set has no drawing of. */
  glyph?: IconKey;
  badge?: string;
  /** Surface motif for sport tiles. */
  motif?: PatternKey;
  preview?: NavPreview;
  /**
   * Optional photograph for the menu preview (a real, licensed photo uploaded in Sanity). The
   * preview shows the screenshot until one is set. Never stock photos of children.
   */
  image?: SanityImageRef;
}

/** A module card inside a product column of the menu (Coach Studio): a picture, words and one link. */
export interface NavModule {
  title: string;
  /** Status chip word, e.g. "Module". */
  badge?: string;
  body: string;
  link: LinkRef;
  /** Library photo behind the play mark (`lib/marketing/photos.ts`). */
  photo?: string;
  /** Length of the clip the card stands for, in seconds (shown as "12 s"). */
  seconds?: number;
}

/**
 * A picture card on the far side of an open menu. `visual` picks the drawing: the AI mark's speed
 * bars (`assistant`), a library photo (`photo`), or the data-residency map (`residency`).
 */
export interface NavBanner {
  key: string;
  visual: "assistant" | "photo" | "residency";
  /** Library photo id when `visual` is `photo`. */
  photo?: string;
  title: string;
  link: LinkRef;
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
  columns?: 1 | 2 | 3;
  items: NavItem[];
  link?: LinkRef;
  /** A product column's one-line pitch under its title ("Run every session … from one place."). */
  tagline?: string;
  /** Status of the whole group, shown as a chip ("Beta · by invitation"). */
  badge?: string;
  /** Pictogram beside the group's title. */
  icon?: PictogramName;
  /** A module card under the items (Coach Studio). */
  module?: NavModule;
}

/** The right-hand "Explore / featured" rail of a menu. */
export type NavFeatured =
  | {
      kind: "ai";
      eyebrow: string;
      title: string;
      body: string;
      badge: string;
      href: string;
      cta: string;
    }
  | { kind: "preview"; eyebrow: string; defaultPreview: NavPreview; note: string }
  | {
      kind: "whatsNew";
      eyebrow: string;
      items: { label: string; title: string; body: string; href: string; badge?: string }[];
    }
  | { kind: "trust"; eyebrow: string; title: string; body: string; links: LinkRef[] }
  | { kind: "engine"; eyebrow: string; steps: string[]; body: string; cta: LinkRef };

export interface NavMenu {
  key: string;
  title: string;
  /** Direct link when the menu has no panel. */
  href?: string;
  badge?: string;
  groups?: NavGroup[];
  /** The earlier menu's right rail. The 2026-11 header draws `banners` instead. */
  featured?: NavFeatured;
  /** Picture cards on the far side of the open menu (the 2026-11 header). */
  banners?: NavBanner[];
}

/** Singleton `siteSettings.navigation`: header menus, the menus' footer bar, footer columns, CTAs. */
export interface NavigationDoc {
  _type: "navigation";
  _id: string;
  menus: NavMenu[];
  /** Shown along the bottom of every open menu. */
  footerLinks: LinkRef[];
  footer: { heading: string; items: NavItem[] }[];
  /**
   * Header and mobile-menu actions. `startTrial` is the primary action (the console's self-serve
   * sign-up that starts the free trial, `console:/sign-up`); `dashboard` replaces sign in and
   * the trial action for a visitor the console has marked as signed in (`amx_signed_in=1`).
   */
  ctas: { demo: LinkRef; signIn: LinkRef; startTrial: LinkRef; dashboard: LinkRef };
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
