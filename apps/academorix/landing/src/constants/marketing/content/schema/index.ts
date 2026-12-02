/**
 * The marketing content model: document types and the section union. This file is the
 * list the Sanity schemas will be generated from — one document type per `DocType`, one
 * object type per `Section["_type"]`.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { AboutSection } from "./about.constant";
import type { AiSection } from "./ai.constant";
import type { CoreSection, LinkRef, PatternKey, SanityImageRef, Seo } from "./core.constant";
import type { HomeSection, PersonaKey } from "./home.constant";
import type { LandCoreSection } from "./land.constant";
import type { LandAreaSection } from "./land/index";
import type { LibraryListSection } from "./library.constant";
import type { PricingSection } from "./pricing.constant";
import type { SafetySection } from "./safety.constant";
import type { SolutionSection } from "./solutions.constant";
import type { SportSection, SportTheme } from "./sports.constant";

export type * from "./about.constant";
export type * from "./ai.constant";
export type * from "./core.constant";
export type * from "./home.constant";
export type * from "./land.constant";
export type * from "./land/index";
export type * from "./library.constant";
export type * from "./pricing.constant";
export type * from "./safety.constant";
export type * from "./solutions.constant";
export type * from "./site.constant";
export type * from "./sports.constant";
export type { IconKey } from "./icons.constant";
import type { IconKey } from "./icons.constant";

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
  /**
   * Locales whose translation is approved and final (ACA-2108: terms, privacy and DPA v1.0 in
   * Arabic): there the document is not a draft, so no notice and indexed. In every other locale a
   * legal document stays `translationPending` + `noindex` (English prevails).
   */
  translationFinal?: readonly string[];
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
 * and optimised to WebP in `apps/academorix/landing/public/product/`.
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
  /**
   * A named product (Pay, Studio, Sites, Shop, the app, Academorix AI): its row is one step larger
   * than a capability's. The four of the family carry their glyph (`kit/family.tsx`); the app its
   * icon; Academorix AI its mark.
   */
  product?: "pay" | "studio" | "sites" | "shop" | "app" | "ai";
  /**
   * A drawn role avatar (the brand package's `assets/avatars`) at 36 px: the Solutions menu's
   * "By role" rows. Never a photograph.
   */
  avatar?: "owner" | "coach" | "admin" | "medical" | "guardian" | "athlete";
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
  /** Library photo behind the play mark (`src/functions/marketing/photos.function.ts`). */
  photo?: string;
  /** Length of the clip the card stands for, in seconds (shown as "12 s"). */
  seconds?: number;
  /**
   * What the card draws in place of a photo: `fan` shows the sport cards of `fan` (hrefs of the
   * menu's own items) fanned out, with the card's words under them.
   */
  visual?: "photo" | "fan";
  /** The menu items (by `href`) whose pictograms the fanned cards carry (`visual: "fan"`). */
  fan?: string[];
}

/**
 * A picture card on the far side of an open menu. `visual` picks the drawing: the AI mark's speed
 * bars (`assistant`), a library photo (`photo`), or the data-residency map (`residency`).
 */
export interface NavBanner {
  key: string;
  /**
   * `oversight` (the 15 Nov header): the second-product band under the Product menu's columns,
   * on night, with the Oversight lockup, its status chip, one line and one action.
   */
  visual: "assistant" | "photo" | "residency" | "oversight";
  /** Library photo id when `visual` is `photo`. */
  photo?: string;
  title: string;
  link: LinkRef;
  /** One line beside the lockup (the `oversight` band). */
  body?: string;
  /** Status chip words, e.g. "Beta · by invitation" (the `oversight` band). */
  badge?: string;
  /** A short line under the action, e.g. "A call with our public-sector team". */
  note?: string;
}

/**
 * One link of a menu's own footer row (the Product menu: platform overview, what's new, where data
 * is stored). `latest: "changelog"` adds the newest changelog entry's title and date beside it.
 */
export interface NavFootLink {
  label: string;
  href: string;
  glyph?: IconKey;
  latest?: "changelog";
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
  /**
   * Drawn under the other groups across the panel's full width instead of as a column (the
   * Solutions menu's "For authorities" row with the Oversight card, LandNavMega C).
   */
  below?: boolean;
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
  /** The feature card on the far side of the columns (the 15 Nov Product menu: Coach Studio). */
  feature?: NavModule;
  /** The menu's own footer row of links, under the columns. */
  foot?: NavFootLink[];
  /** A one-line job under each item's title is drawn (`true`) or left out for plain links. */
  plain?: boolean;
}

/** A link of the product bar's sibling menu or its group's See all. */
export interface NavBarLink {
  name: string;
  href: string;
  coming?: boolean;
  /**
   * One line for the previous / next cards. May carry the founding offer's `{plan}` `{months}`
   * `{places}` tokens (filled on the server from the offer's terms).
   */
  brief?: string;
}

/** One topic of a product bar: an anchor on the same page (`id`) or another page (`href`). */
export interface NavBarTopic {
  label: string;
  id?: string;
  href?: string;
  coming?: boolean;
  external?: boolean;
}

/**
 * The product bar of one page (PAGE-TYPES section 3; data generated into
 * `src/functions/marketing/product-bar.function.ts` from the design kit's `pages.json`).
 */
export interface NavProductBar {
  /** The page's own address. */
  href: string;
  name: string;
  /** Sibling group key, e.g. `money-and-growth`. */
  group: string;
  groupLabel: string;
  siblings: NavBarLink[];
  seeAll: NavBarLink;
  topics: NavBarTopic[];
  /** Key of the header menu lit on the page (`product`, `solutions`, `pricing`, `resources`). */
  menu: string;
  /** The Help Centre article (an outside link). */
  help?: { href: string };
  /** One-line job, for the previous / next cards. */
  brief?: string;
  /** Status chip words beside the name ("Beta · by invitation"). */
  status?: string;
  /** The page is not on sale yet (Shop): the name carries the Coming chip. */
  coming?: boolean;
  /** A page on night. */
  dark?: boolean;
  /** PAGE-TYPES has no row for the page yet: the topics' words are proposals. */
  topicsProposed?: boolean;
  /** Replaces "Book a demo" in the header on this page. */
  headerCta?: LinkRef;
  /** Replaces "Book a demo" in the stuck bar. */
  barCta?: LinkRef;
  /** The name is drawn with a product lockup (Oversight: its glyph; the others: glyph · word · by Academorix). */
  lockup?: "oversight" | "pay" | "studio" | "sites" | "shop";
  /** The sibling group as the previous / next heading names it ("Keep exploring roles"). */
  exploreLabel?: string;
}

/**
 * One group of the phone footer (ACA-2360, ACA-2819): closed at rest, at most `PHONE_FOOTER_MAX` (6) links,
 * then "All <group>" to its part of the More page.
 */
export interface NavPhoneGroup {
  /** Stable id, never shown: the More page's anchor (`/more#product`). */
  key: "product" | "scale" | "solutions" | "sports" | "resources" | "company" | "trust";
  heading: string;
  /** At most six. A new link reaches the phone footer only by replacing one of them. */
  items: NavItem[];
  /** "All product pages": the group's part of the More page; none when the six links cover the group. */
  all?: NavItem | null;
  /** Every footer link of the group (its desktop columns folded in), as the More page lists them. */
  more: NavItem[];
}

/** The phone footer's seven groups and the More page (`/more`) that lists every footer link. */
export interface NavPhoneFooter {
  /** The More page's title and description (its heading and its SEO fields). */
  page: { title: string; description: string };
  groups: NavPhoneGroup[];
}

/** Singleton `siteSettings.navigation`: header menus, the menus' footer bar, footer columns, CTAs. */
export interface NavigationDoc {
  _type: "navigation";
  _id: string;
  menus: NavMenu[];
  /** Shown along the bottom of every open menu. */
  footerLinks: LinkRef[];
  /**
   * Footer columns. A column longer than twelve links runs over two tracks on desktop (Product);
   * `extra` links sit under a hairline at its foot (Pricing, Download).
   */
  footer: { heading: string; items: NavItem[]; extra?: NavItem[] }[];
  /** The legal row's links (Privacy, Terms, Cookies, Delete account), beside Privacy choices. */
  legal?: NavItem[];
  /**
   * The phone footer and the More page (ACA-2360). A dataset navigation without it takes the
   * snapshot's (the loader fills it), so the phone footer never falls back to seven long columns.
   */
  phoneFooter?: NavPhoneFooter;
  /** The product bar of every page that has one (looked up by the page's address). */
  productBar?: NavProductBar[];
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
