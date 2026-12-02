/**
 * New section types of the "integrations" area of the 2026-11 redesign: the directory
 * `/integrations` (board LandIntegrations, canvas v21-4) and one page per provider at
 * `/integrations/<slug>` (board LandIntegrationDetail, worked on QuickBooks), and the integrations
 * hub that `/integrations` became (ACA-2609, boards AppsStoreHub v94: `integrationsHub`,
 * `integrationsApps`, `integrationsRequest`). Mirror:
 * `apps/academorix/cms/src/constants/schema-types/sections/land/integrations.constant.ts`; drawn by
 * `apps/academorix/landing/src/components/land/sections/integrations/`.
 *
 * Which providers exist, their category, status and mark come from the product's catalogue
 * (`src/components/land/sections/integrations/catalogue.ts` over `INTEGRATIONS` in
 * `@academorix/domain`), never from these fields: a section names providers by `slug` and the
 * words about them live in `integrationsWords`.
 */
import type { IconKey } from "../icons.constant";
import type { ProductShot } from "../land.constant";
import type { LinkRef, SectionBase } from "../core.constant";

/** The directory's categories (the catalogue's order). */
export type IntegrationCategoryKey =
  | "payments"
  | "messaging"
  | "accounting"
  | "calendar"
  | "wearables"
  | "ads"
  | "signin"
  | "support"
  | "automation";

/**
 * `integrationsWords` — the words the provider cards share on a page: category names, each
 * provider's one line and price line, the status words. Draws nothing itself; the other sections
 * of the page read it.
 */
export interface IntegrationsWordsSection extends SectionBase {
  _type: "integrationsWords";
  categories: { key: IntegrationCategoryKey; name: string; lede: string }[];
  /** One line per provider (`slug` from the catalogue) and its price line ("Free · every plan"). */
  entries: { slug: string; blurb: string; price: string }[];
  /** "Live". */
  live: string;
  /** "Coming". */
  coming: string;
  /** "By Academorix", under each provider's name. */
  by: string;
  /** Accessible name of a card: `{name}, {status}`. */
  cardLabel: string;
}

/**
 * `integrationsHero` — the directory's hero: words beside the hub of real logos (every provider
 * with a mark joined to Academorix by a line, solid when live and dashed when coming; on a phone
 * the same groups as a list down one line).
 */
export interface IntegrationsHeroSection extends SectionBase {
  _type: "integrationsHero";
  title: string;
  /** Beside the eyebrow: "{count} connections, one directory". */
  summary: string;
  body: string;
  primary: LinkRef;
  secondary?: LinkRef;
  /** Accessible name of the hub. */
  hubLabel: string;
  /**
   * The hub's groups, in the phone's order: a label ("Payments") and its providers (catalogue
   * slugs). Status, name and logo come from the catalogue; a group is Coming when all of its
   * providers are.
   */
  groups: { label: string; providers: string[] }[];
  /** Under the hub: "Live today: {count}", "Coming: {count}", "Works with, not endorsed by". */
  liveKey: string;
  comingKey: string;
  worksWith: string;
  /** Accessible name of the points' list. */
  pointsLabel: string;
  points: { title: string; body: string; icon: IconKey }[];
}

/** `integrationsDirectory` — the filter panel and every provider card, category by category. */
export interface IntegrationsDirectorySection extends SectionBase {
  _type: "integrationsDirectory";
  /** Accessible name of the filter panel. */
  filterLabel: string;
  /** "View". */
  viewTitle: string;
  searchLabel: string;
  /** "All categories". */
  allCategories: string;
  categoryLabel: string;
  /** Accessible name and tooltip of the category picker's icon-only open button: "Show categories". */
  categoryTrigger: string;
  statusLabel: string;
  /** "All {count}", "Live {count}", "Coming {count}". */
  allStatus: string;
  liveStatus: string;
  comingStatus: string;
  categoriesLabel: string;
  /** Over the cards: "Every connection here is built and kept up by Academorix." */
  note: string;
  help: { title: string; body: string; link: LinkRef };
  /** When the search and filters match nothing. */
  empty: { title: string; body: string; reset: string };
  /** Announced after filtering: "{count} integrations shown". */
  resultCount: string;
}

/** `integrationsControls` — the same controls on every connection: points beside a console shot. */
export interface IntegrationsControlsSection extends SectionBase {
  _type: "integrationsControls";
  title: string;
  checks: string[];
  shot: ProductShot;
}

/**
 * `integrationsReach` — what to do when a tool is not listed: up to three boxes, each drawn only where
 * it is true (`hubReachItems` in src/functions/apps-store/hub.function.ts).
 */
export interface IntegrationsReachSection extends SectionBase {
  _type: "integrationsReach";
  title: string;
  items: {
    title: string;
    body: string;
    icon: IconKey;
    /**
     * The connection (a catalogue slug) the box is true for: drawn, with that status chip, only while
     * it reads Live where the page is served. A box with none (write to us) is drawn only where the
     * store's request slab is not.
     */
    statusOf?: string;
    link?: LinkRef;
  }[];
}

/** One card of the previous / next pair. */
export interface IntegrationsNextCard {
  title: string;
  body: string;
  href: string;
}

/** `integrationsNext` — previous and next pages at the end, with "see all". */
export interface IntegrationsNextSection extends SectionBase {
  _type: "integrationsNext";
  title: string;
  link: LinkRef;
  previousLabel: string;
  nextLabel: string;
  prev: IntegrationsNextCard;
  next: IntegrationsNextCard;
}

/** `integrationsClose` — the closing band: words on the start side, the two actions on the end. */
export interface IntegrationsCloseSection extends SectionBase {
  _type: "integrationsClose";
  title: string;
  body: string;
  primary: LinkRef;
  secondary?: LinkRef;
  fine?: string;
  /**
   * Every action here is the outline button: the page's one lime action (Book a demo) is in its
   * hero. Without it, Book a demo is lime here; the trial never is.
   */
  quiet?: boolean;
}

/**
 * The apps of the store a connection lives in, as the hub names them (`src/functions/apps-store/hub.function.ts`,
 * `HUB_APP_KEYS`): which connection lives in which app is code; only the app's name is content.
 */
export type IntegrationsHubAppKey =
  | "payments"
  | "text-messages"
  | "email-delivery"
  | "whatsapp"
  | "accounting"
  | "calendar"
  | "wearables"
  | "ads-connector"
  | "sign-in"
  | "support-desk"
  | "automation"
  | "developer-api";

/**
 * `integrationsHub` — the integrations hub's hero (ACA-2609; boards AppsStoreHub, Dark and Phone
 * P1-P2; apps/academorix/docs/src/internal/standards/ui.md "The integrations hub"): the words beside the drift-and-connect
 * drawing of every connection around Academorix. Which connections there are, their status, marks
 * and places come from the catalogue (`src/functions/apps-store/hub.function.ts`); the counts fill `{count}`.
 */
export interface IntegrationsHubSection extends SectionBase {
  _type: "integrationsHub";
  title: string;
  /** Beside the eyebrow: "{count} connections". */
  summary: string;
  body: string;
  /** "Book a demo": the page's one lime action. */
  demo: LinkRef;
  /** "Open the Apps store": the store's home, drawn only where the store serves. */
  store: string;
  /** Where the store does not serve: "How Apps works" (`/product/apps`). */
  storeClosed: LinkRef;
  /** The legend: "Live today: {count}", "Coming: {count}", "Works with, not endorsed by". */
  liveKey: string;
  comingKey: string;
  worksWith: string;
  /** The motion's button: "Pause animation" / "Play animation". */
  pause: string;
  play: string;
}

/**
 * `integrationsApps` — the hub's directory, "Every connection, by what it does": one card per
 * connection with its category, status and "In the app: <app>". Connections, categories and
 * statuses are the catalogue's; the category words are the page's `integrationsWords`.
 */
export interface IntegrationsAppsSection extends SectionBase {
  _type: "integrationsApps";
  title: string;
  lede: string;
  /** At the head's end: "Open the Apps store", drawn only where the store serves. */
  store: string;
  /** Where the store does not serve: "How Apps works" (`/product/apps`). */
  storeClosed: LinkRef;
  /** Under a card's head: "In the app: {app}." */
  inApp: string;
  /** Each app's name, by the hub's app key. */
  apps: { _key?: string; key: IntegrationsHubAppKey; name: string }[];
}

/**
 * `integrationsRequest` — the store's lime request slab on the hub. Its words are the store's own
 * (`appsStoreHome.request`), so the hub and the store ask the same way; it is drawn only where the
 * store serves, and its action opens the store's request dialog (`#request`, ACA-2607).
 */
export interface IntegrationsRequestSection extends SectionBase {
  _type: "integrationsRequest";
}

/** A row of a provider's sync log, as the hero's phone card lists it. */
export interface IntegrationLogRow {
  record: string;
  what: string;
  result: string;
  tone: "ok" | "warn";
}

/**
 * The provider's own Connectors page in the console, drawn beside the words when no board scene
 * exists (ACA-2280): the console's Connectors copy, never a made-up figure.
 */
export interface IntegrationPreview {
  /** Accessible name of the picture; `{name}` is the provider's name. */
  label: string;
  /** "Connectors": the category's name follows it. */
  crumb: string;
  /** The console's status word: "Connected", "Coming soon". */
  state: string;
  cards: { title: string; items: string[] }[];
  /** "If you disconnect": what stops, what is kept; or the console's "Coming soon" note. */
  foot?: { title: string; rows: { label: string; value: string }[] };
  note?: string;
}

/** A small sample screen in the row under a provider's header (ACA-2280). */
export interface IntegrationGalleryCard {
  /** Accessible name of the picture. */
  label: string;
  /** The words under the picture. */
  caption: string;
  head: string;
  sub?: string;
  chip?: { label: string; tone: "ok" | "wait" | "warn" };
  /** A large amount under the heading ("AED 310.00"). */
  amount?: string;
  rows?: { label: string; value: string }[];
  note?: string;
  /** Buttons drawn in the sample, the first one solid. */
  buttons?: string[];
}

/** `integrationHero` — a provider page's header: who it is, what it does, the scene. */
export interface IntegrationHeroSection extends SectionBase {
  _type: "integrationHero";
  /** The catalogue slug of the provider. */
  provider: string;
  back: LinkRef;
  /** Under the provider's name: "Accounting · built by Academorix". */
  kicker: string;
  title: string;
  body: string;
  /** Chips after the status chip: the category, "Every plan". */
  chips: string[];
  primary: LinkRef;
  secondary?: LinkRef;
  /** The scene beside the words; without one the provider's card stands in the tray. */
  scene?: {
    /** The pill over the shot: "Posts to your books". */
    badge: string;
    shot: ProductShot;
    /** The record lifted out in front of the shot (a family invoice and where it was posted). */
    record?: {
      title: string;
      number: string;
      lines: { label: string; amount: string }[];
      totalLabel: string;
      total: string;
      posted: string;
      postedWhere: string;
      /** Accessible name of the card. */
      label: string;
    };
    /** The phone's version of the scene: the sync log as a list. */
    log?: { title: string; label: string; rows: IntegrationLogRow[] };
  };
  /** Without a scene: the provider's Connectors page in the console. */
  preview?: IntegrationPreview;
  /** A row of small sample screens under the header, with its label. */
  gallery?: { label: string; items: IntegrationGalleryCard[] };
}

/** `integrationBody` — a provider page's body: the reading column and the facts panel. */
export interface IntegrationBodySection extends SectionBase {
  _type: "integrationBody";
  /** The catalogue slug of the provider, for the summary card. */
  provider?: string;
  title: string;
  paragraphs: { text: string; muted?: boolean }[];
  /** "What it does": short points. */
  does?: { title: string; items: string[] };
  /** What syncs, as a three-column table. */
  sync?: {
    title: string;
    label: string;
    columns: [string, string, string];
    rows: { from: string; to: string; when: string }[];
  };
  /** "What never leaves Academorix" or "What it can see". */
  never?: { title: string; items: string[] };
  shot?: ProductShot;
  steps?: { title: string; items: { title: string; body: string }[] };
  faq?: { title: string; items: { q: string; a: string }[] };
  /** What it costs: one card per plan, with a lede and a note (ACA-2280). */
  pricing?: {
    title: string;
    lede: string;
    plans: { label: string; value: string; body: string }[];
    note?: string;
  };
  /** The facts panel: the summary card at the top, then the facts. */
  side: {
    label: string;
    /** The summary card's price line ("Free · every plan"). */
    price?: string;
    /** A link under the actions ("How Academorix Pay works"). */
    link?: LinkRef;
    facts: { label: string; value: string }[];
    primary: LinkRef;
    secondary?: LinkRef;
  };
}

/** `integrationAlike` — "You may also like": three provider cards by slug. */
export interface IntegrationAlikeSection extends SectionBase {
  _type: "integrationAlike";
  title: string;
  link: LinkRef;
  providers: string[];
}

export type LandIntegrationsSection =
  | IntegrationsWordsSection
  | IntegrationsHeroSection
  | IntegrationsDirectorySection
  | IntegrationsControlsSection
  | IntegrationsReachSection
  | IntegrationsNextSection
  | IntegrationsCloseSection
  | IntegrationsHubSection
  | IntegrationsAppsSection
  | IntegrationsRequestSection
  | IntegrationHeroSection
  | IntegrationBodySection
  | IntegrationAlikeSection;
