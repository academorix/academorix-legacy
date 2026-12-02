/**
 * The facts of the landing's integrations hub (ACA-2609; boards AppsStoreHub, AppsStoreHubDark and
 * AppsStoreHubPhone P1-P2; apps/academorix/docs/src/internal/standards/ui.md "The integrations hub"): every connection of the
 * integrations directory, the app of the store it lives in, its status, its tile and its place in the
 * drift-and-connect drawing, the legend's counts, the store's links for the page, each connection's
 * own page and the ways to reach an unlisted tool that are true where the page is served. Pure, so the
 * page and the tests read the same functions; every word is content.
 *
 * Status comes from the one status source the landing's Coming badges use and nothing else, read
 * for the environment the page is served in: the store catalogue's availability there
 * (`storePageApps`, built on `storeAppStatus`: the integrations directory for a provider, the Ops
 * status record, the owner's list and the price book for an add-on, then the app's pilot switch, off
 * in production for Payments, the Ads connector and Wearables until the owner turns it on). A
 * connection is Live only when its own entry and the app it lives in both read Live there: an app
 * sold as an add-on is the add-on's entry (an add-on the store does not list reads Coming), and
 * Payments also reads its page's chip in the Ops record (`/product/payments`). Beta by invitation is
 * not "Live today", so the hub shows it as Coming. No status is written here.
 *
 * Marks: the partner's own mark from `provider-marks.ts` (Simple Icons and the official Footbar and
 * Unifonic files), our own app's tile for an app we sell (Webhooks and API), else the partner's name
 * typed on the tile. UAE PASS keeps its name until the official file of the UAE PASS kit is in the
 * repository (`OFFICIAL_MARK_SLOTS`): the board's drawing of it is a stand-in and never ships.
 */
import type { AppEnv } from "@academorix/api";
import type { AppIconName } from "@academorix/brand/app-icons";

import type { PartnerTileArt } from "../../components/land/kit/partner-tile";
import { PROVIDER_MARKS } from "../../components/land/kit/provider-marks";
import {
  INTEGRATION_DIRECTORY,
  type IntegrationEntry,
} from "../../components/land/sections/integrations/catalogue";
import type { StatusRecord } from "../../constants/marketing/content/apps-store.constant";
import type { IntegrationsHubAppKey } from "../../constants/marketing/content/schema";
import type { StoreAppEntry } from "./catalogue-model.function";
import { landingStore, type StoreBuild } from "./landing.function";
import { STORE_REQUEST_HREF } from "./request.function";

/** What the hub says about a connection: "Live today" or "Coming". */
export type HubStatus = "live" | "coming";

/**
 * What the hub reads its statuses from: the store catalogue as the page builds it (`storePageApps`
 * with the Ops record), the environment the page is served in (`storeEnv`) and the Ops record itself
 * (for a page chip).
 */
export interface HubSource {
  entries: readonly StoreAppEntry[];
  env: AppEnv;
  record: StatusRecord | null;
}

/** An app of the store a connection lives in (the board's "In the app: <app>"); its name is content. */
export type HubAppKey = IntegrationsHubAppKey;

/** Every app the hub names, in the order the directory first meets them. */
export const HUB_APP_KEYS: readonly HubAppKey[] = [
  "payments",
  "text-messages",
  "email-delivery",
  "whatsapp",
  "accounting",
  "calendar",
  "wearables",
  "ads-connector",
  "sign-in",
  "support-desk",
  "automation",
  "developer-api",
];

/**
 * Where an app's own status is read, when it has one beside its connections': the store's status of
 * an add-on (its store id), or a chip of the Ops status record (a landing page's address).
 */
export type HubGate = { kind: "store"; id: string } | { kind: "chip"; key: string };

export interface HubApp {
  key: HubAppKey;
  /** The app's tile in the brand's family; null for a part of every plan with no app (sign-in). */
  icon: AppIconName | null;
  gate: HubGate | null;
}

/** Each app the hub names, with its tile and where its own status is read. */
export const HUB_APPS: Readonly<Record<HubAppKey, HubApp>> = {
  payments: { key: "payments", icon: "payments", gate: { kind: "chip", key: "/product/payments" } },
  "text-messages": { key: "text-messages", icon: "text-messages", gate: null },
  "email-delivery": { key: "email-delivery", icon: "email-delivery", gate: null },
  whatsapp: { key: "whatsapp", icon: "whatsapp", gate: null },
  accounting: { key: "accounting", icon: "accounting", gate: null },
  calendar: { key: "calendar", icon: "calendar", gate: null },
  wearables: { key: "wearables", icon: "wearables", gate: { kind: "store", id: "wearables" } },
  "ads-connector": {
    key: "ads-connector",
    icon: "ads-connector",
    gate: { kind: "store", id: "ads-connector" },
  },
  "sign-in": { key: "sign-in", icon: null, gate: null },
  "support-desk": { key: "support-desk", icon: "support-desk", gate: null },
  automation: { key: "automation", icon: "automation", gate: null },
  "developer-api": {
    key: "developer-api",
    icon: "developer-api",
    gate: { kind: "store", id: "developer-api" },
  },
};

/** The app each connection of the directory lives in, by the directory's slug. */
export const HUB_APP_OF: Readonly<Record<string, HubAppKey>> = {
  stripe: "payments",
  unifonic: "text-messages",
  twilio: "text-messages",
  whatsapp: "whatsapp",
  resend: "email-delivery",
  quickbooks: "accounting",
  xero: "accounting",
  odoo: "accounting",
  "google-calendar": "calendar",
  footbar: "wearables",
  xbotgo: "wearables",
  meta: "ads-connector",
  tiktok: "ads-connector",
  "uae-pass": "sign-in",
  zendesk: "support-desk",
  freshdesk: "support-desk",
  "tawk-to": "support-desk",
  zapier: "automation",
  "webhooks-api": "developer-api",
};

/**
 * Partners whose official mark is waiting for its file: the slot it fills and where the file comes
 * from. Until the file is in the repository and in `provider-marks.ts`, the tile carries the name.
 */
export const OFFICIAL_MARK_SLOTS: Readonly<Record<string, { file: string; source: string }>> = {
  "uae-pass": {
    file: "public/logos/providers/uae-pass.svg",
    source:
      "the official UAE PASS kit (TDRA), per the design logos README; never a traced or derived mark",
  },
};

/** The drawing's field (board AppsStoreHub): 700 x 740, Academorix in the middle. */
export const HUB_FIELD: { readonly width: number; readonly height: number } = {
  width: 700,
  height: 740,
};
const CENTRE = { x: HUB_FIELD.width / 2, y: HUB_FIELD.height / 2 };

/** A length rounded to a tenth of a pixel (the board's precision). */
const n1 = (v: number) => Number(v.toFixed(1));

/** A tile's place in the field (its centre, px) and its tilt (degrees), as the board draws it. */
export interface HubSlot {
  x: number;
  y: number;
  tilt: number;
}

/** Every connection's place on the board, by the directory's slug. */
export const HUB_SLOTS: Readonly<Record<string, HubSlot>> = {
  stripe: { x: 350, y: 69.3, tilt: -4 },
  zapier: { x: 425, y: 171.9, tilt: 3 },
  "webhooks-api": { x: 551, y: 139.7, tilt: -2 },
  "google-calendar": { x: 539.9, y: 264.6, tilt: 4 },
  meta: { x: 658, y: 317.8, tilt: -3 },
  tiktok: { x: 565.9, y: 406.6, tilt: 2 },
  footbar: { x: 620.8, y: 520.3, tilt: -4 },
  odoo: { x: 490.9, y: 531.5, tilt: 3 },
  xero: { x: 457, y: 652.6, tilt: -2 },
  quickbooks: { x: 350, y: 580.8, tilt: 4 },
  // ACA-2628: not on the board yet; a free place below QuickBooks until design places it. Straight
  // below the centre, so clockwise from the top it comes right after QuickBooks (same bearing).
  xbotgo: { x: 350, y: 690, tilt: -3 },
  resend: { x: 243, y: 652.6, tilt: -3 },
  "uae-pass": { x: 209.1, y: 531.5, tilt: 2 },
  "tawk-to": { x: 79.2, y: 520.3, tilt: -4 },
  freshdesk: { x: 134.1, y: 406.6, tilt: 3 },
  zendesk: { x: 42, y: 317.8, tilt: -2 },
  whatsapp: { x: 160.1, y: 264.6, tilt: 4 },
  twilio: { x: 149, y: 139.7, tilt: -3 },
  unifonic: { x: 275, y: 171.9, tilt: 2 },
};

/**
 * The drawing's order, clockwise from the top as the board places the tiles (the phone grid reads the
 * same order, row by row): the keys of `HUB_SLOTS`.
 */
export const HUB_DRAW_ORDER: readonly string[] = Object.keys(HUB_SLOTS);

/** `connections` in the drawing's order; one the order does not name goes last, in its own order. */
export function inDrawOrder<T extends { slug: string }>(connections: readonly T[]): T[] {
  const rank = (slug: string) => {
    const i = HUB_DRAW_ORDER.indexOf(slug);
    return i < 0 ? HUB_DRAW_ORDER.length : i;
  };
  return connections
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c.slug) - rank(b.c.slug) || a.i - b.i)
    .map(({ c }) => c);
}

/** The lime dot of a Live line sits at this share of the line from the middle ... */
export const DOT_AT = 0.55;
/** ... and runs this share of the line towards the tile and back. */
export const DOT_RUN = 0.25;

/** How far a tile drifts from its place, at most (px). */
export const DRIFT_PX = 6;

/**
 * Tile `i`'s drift (transform only): the offset it eases to and back, a few pixels in its own
 * direction (the golden angle, so neighbours never move together), and one trip's length in seconds
 * (7 to 11, so the field never pulses as one).
 */
export function hubDrift(i: number): { dx: number; dy: number; seconds: number } {
  const rad = ((i * 137.5) % 360) * (Math.PI / 180);
  return {
    dx: n1(Math.cos(rad) * DRIFT_PX),
    dy: n1(Math.sin(rad) * DRIFT_PX),
    seconds: 7 + ((i * 3) % 5),
  };
}

/** What a tile shows: the partner's mark, our app's tile, or the partner's name (the kit's tile). */
export type HubTile = PartnerTileArt;

/** One connection as the hub draws it. */
export interface HubConnection {
  slug: string;
  /** The provider's product name (never translated). */
  name: string;
  category: IntegrationEntry["category"];
  status: HubStatus;
  app: HubApp;
  tile: HubTile;
  slot: HubSlot;
  /** A wide tile: a wordmark file or a typed name (92 px instead of 64). */
  wide: boolean;
}

const fromRecord = (s: "live" | "beta_invite" | "coming"): HubStatus =>
  s === "live" ? "live" : "coming";

/** A store entry's status where the page is served, as the hub says it (Beta is Coming). */
const entryStatus = (entry: StoreAppEntry, env: AppEnv): HubStatus =>
  entry.availability[env].status === "live" ? "live" : "coming";

/** The store's entry of a connection of the directory, by its slug. */
const connectionEntry = (slug: string, entries: readonly StoreAppEntry[]) =>
  entries.find((e) => e.ref.kind === "connection" && e.ref.slug === slug);

/**
 * An app's own status: an add-on's entry in the store where the page is served (Coming when the
 * store does not list it), a page chip's status, or null where the app has none of its own (its
 * connections' status stands).
 */
export function hubGateStatus(gate: HubGate | null, source: HubSource): HubStatus | null {
  if (gate === null) return null;
  if (gate.kind === "store") {
    const entry = source.entries.find((e) => e.ref.kind === "addOn" && e.id === gate.id);
    return entry ? entryStatus(entry, source.env) : "coming";
  }
  const chip = source.record?.get(gate.key);
  return chip ? fromRecord(chip) : null;
}

/**
 * A connection's status on the hub: Live only when the connection's own entry and the app it lives
 * in both read Live where the page is served; null for a slug the store or the hub does not list.
 */
export function hubStatus(slug: string, source: HubSource): HubStatus | null {
  const appKey = Object.hasOwn(HUB_APP_OF, slug) ? HUB_APP_OF[slug] : undefined;
  const entry = connectionEntry(slug, source.entries);
  if (appKey === undefined || entry === undefined) return null;
  const app = hubGateStatus(HUB_APPS[appKey].gate, source);
  return entryStatus(entry, source.env) === "live" && (app === null || app === "live")
    ? "live"
    : "coming";
}

/** A connection's tile: the approved mark, our app's tile from the catalogue, or its name. */
export function hubTile(slug: string, entries: readonly StoreAppEntry[]): HubTile {
  const mark = Object.hasOwn(PROVIDER_MARKS, slug) ? PROVIDER_MARKS[slug] : undefined;
  if (mark) return { kind: "mark", mark };
  const icon = entries.find((e) => e.id === slug)?.icon;
  return icon?.kind === "app" ? { kind: "app", name: icon.name } : { kind: "name" };
}

/**
 * Every connection of the directory, in the directory's order (category by category), with its app,
 * status, tile and place. A connection the hub has no app or place for is left out (the tests keep
 * the two lists equal).
 */
export function hubConnections(source: HubSource): HubConnection[] {
  return INTEGRATION_DIRECTORY.flatMap((e): HubConnection[] => {
    const status = hubStatus(e.slug, source);
    const appKey = Object.hasOwn(HUB_APP_OF, e.slug) ? HUB_APP_OF[e.slug] : undefined;
    const slot = Object.hasOwn(HUB_SLOTS, e.slug) ? HUB_SLOTS[e.slug] : undefined;
    if (status === null || appKey === undefined || slot === undefined) return [];
    const tile = hubTile(e.slug, source.entries);
    return [
      {
        slug: e.slug,
        name: e.name,
        category: e.category,
        status,
        app: HUB_APPS[appKey],
        tile,
        slot,
        wide: tile.kind === "name" || (tile.kind === "mark" && tile.mark.src !== undefined),
      },
    ];
  });
}

/** The legend: Live and Coming connections, and all of them. */
export function hubCounts(connections: readonly HubConnection[]): {
  live: number;
  coming: number;
  all: number;
} {
  const live = connections.filter((c) => c.status === "live").length;
  return { live, coming: connections.length - live, all: connections.length };
}

/** One line of the drawing: from the middle to the tile, and a Live line's dot and its run. */
export interface HubLine {
  slug: string;
  status: HubStatus;
  /** The SVG path, in the field's units. */
  d: string;
  /** A Live line's dot: where it sits and how far it runs (px in the field). */
  dot: { cx: number; cy: number; dx: number; dy: number } | null;
}

/** The drawing's lines, one per connection, in the connections' order. */
export function hubLines(connections: readonly HubConnection[]): HubLine[] {
  return connections.map((c) => {
    const vx = c.slot.x - CENTRE.x;
    const vy = c.slot.y - CENTRE.y;
    return {
      slug: c.slug,
      status: c.status,
      d: `M${n1(CENTRE.x)} ${n1(CENTRE.y)} L${n1(c.slot.x)} ${n1(c.slot.y)}`,
      dot:
        c.status === "live"
          ? {
              cx: n1(CENTRE.x + vx * DOT_AT),
              cy: n1(CENTRE.y + vy * DOT_AT),
              dx: n1(vx * DOT_RUN),
              dy: n1(vy * DOT_RUN),
            }
          : null,
    };
  });
}

/** A tile's place as CSS: its centre in % of the field (from the inline start) and its tilt. */
export function hubPlace(slot: HubSlot): { x: string; y: string; tilt: string } {
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  return {
    x: pct(slot.x, HUB_FIELD.width),
    y: pct(slot.y, HUB_FIELD.height),
    tilt: `${slot.tilt}deg`,
  };
}

/**
 * The store's home and its request for a page in `locale`, both null where the store does not serve
 * (production while `APPS_STORE_IN_PRODUCTION` is off): the page then links "How Apps works" instead
 * and leaves the request slab out, so it never links to an address that answers 404. The home is the
 * landing's own answer (`landingStore`); the request is the home with `#request`, where the store
 * opens its request dialog (ACA-2607).
 */
export function hubStoreLinks(
  locale: string,
  defaultLocale: string,
  build: StoreBuild,
): { home: string | null; request: string | null } {
  const home = landingStore(locale, defaultLocale, build).href;
  return { home, request: home ? `${home}${STORE_REQUEST_HREF}` : null };
}

/**
 * A partner named in a "Works with" band: Coming when the hub says so for a connection of the
 * directory with that name; the band's own flag for a partner the directory does not list.
 */
export function partnerComing(
  name: string,
  ownFlag: boolean | undefined,
  source: HubSource,
): boolean {
  const entry = INTEGRATION_DIRECTORY.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (!entry) return ownFlag === true;
  return hubStatus(entry.slug, source) !== "live";
}

/**
 * A connection's own page on the landing, `/integrations/<slug>` (the route builds one for every
 * connection of the directory). Every tile of the hub links there, so no provider page loses its
 * internal link (CTO ruling, 30 Nov, ACA-2609 r3); the page's language is added by the caller.
 */
export function hubDetailHref(slug: string): string {
  return `/integrations/${slug}`;
}

/** The element ids of a directory card's description: its category line and its "In the app" line. */
export interface HubCardIds {
  category: string;
  app: string;
}

/**
 * The ids a directory card's link is described by (`aria-describedby`, ACA-2609 r4): the link is
 * named by the provider and its status, so its category and the app it lives in are read as its
 * description, never lost. Unique on the page: the directory's anchor, then the connection's slug.
 */
export function hubCardIds(anchor: string, slug: string): HubCardIds {
  const base = `${anchor}-${slug}`;
  return { category: `${base}-category`, app: `${base}-app` };
}

/**
 * The category anchors of the directory (ACA-3038): the directory lists its cards category by
 * category, so the first card of each category carries the category's key as its id
 * (`/integrations#payments`). Each connection's page links "All <category> apps" there, in every
 * language.
 *
 * @param connections - The directory's cards, in the directory's order.
 * @returns The first card of each category (by slug) and the category key it is anchored by.
 */
export function hubCategoryAnchors(
  connections: readonly Pick<HubConnection, "slug" | "category">[],
): ReadonlyMap<string, HubConnection["category"]> {
  const anchors = new Map<string, HubConnection["category"]>();
  const seen = new Set<string>();
  for (const c of connections) {
    if (seen.has(c.category)) continue;
    seen.add(c.category);
    anchors.set(c.slug, c.category);
  }
  return anchors;
}

/** One way to reach a tool the directory does not list, as the page's words give it. */
export interface HubReachItem {
  /** A connection whose status decides whether the item is true where the page is served. */
  statusOf?: string;
}

/**
 * The ways to reach an unlisted tool that are true where the page is served (CTO ruling, 30 Nov,
 * ACA-2609 r3): an item tied to a connection (Zapier and webhooks, the developer API) only while
 * that connection reads Live there (`hubStatus`, the same one source as the tiles); the item with no
 * connection (writing to us) only where the store's request slab is not served, so the page offers
 * one way to ask, never two. An item whose connection the hub does not list is left out.
 */
export function hubReachItems<T extends HubReachItem>(
  items: readonly T[],
  source: HubSource,
  storeRequest: string | null,
): T[] {
  return items.filter((item) =>
    item.statusOf === undefined
      ? storeRequest === null
      : hubStatus(item.statusOf, source) === "live",
  );
}
