/**
 * Status chips (Live, Beta by invitation, Coming) and the providers the site names, from
 * `GET /website/public/status` and `GET /website/public/providers`. Server only.
 *
 * A chip's key is a page address (`/product/shop`) or a topic of a page (`/product/staff#rota`),
 * with no language prefix. The site's own word for the three is `ShipStatus`:
 *   live -> shipped, beta_invite -> beta, coming -> coming.
 *
 * Where each is drawn:
 *   - the product bar, its sibling menu and its topics: `applyStatuses(nav, ...)` (the content
 *     loader runs the navigation document through it);
 *   - a provider tile or page: `providerStatusOf(key)` (the product's own status, locked in the
 *     backend), and `providerWording` for the site's name and subprocessor facts.
 *
 * When an endpoint does not answer, every reader answers null / the document unchanged: the
 * content document's own chip stays, and the read has recorded the fallback.
 */
import type { PublicProvider, WebsiteStatus } from "@academorix/api";

import { stripLocale } from "@/src/functions/i18n/locale.function";
import type {
  NavBarLink,
  NavBarTopic,
  NavigationDoc,
  NavProductBar,
} from "@/src/constants/marketing/content/schema";

import { applyAddOnStatuses } from "@/src/constants/marketing/content/addon-status-overlay.constant";

import { readProviders, readStatuses } from "./client.function";

export type ShipStatus = "shipped" | "beta" | "coming";

export const shipStatusOf = (s: WebsiteStatus): ShipStatus =>
  s === "live" ? "shipped" : s === "beta_invite" ? "beta" : "coming";

/** Chip key -> status. Null when the endpoint did not answer. */
export type StatusMap = ReadonlyMap<string, WebsiteStatus>;

export async function getStatusMap(): Promise<StatusMap | null> {
  const read = await readStatuses();
  if (read.status !== "ok" || !Array.isArray(read.data.statuses)) return null;
  return new Map(read.data.statuses.map((s) => [s.key, s.status]));
}

/** The chip of a page or topic (`/product/shop`, `/product/staff#rota`) as the site's word, or null. */
export async function shipStatusFor(key: string): Promise<ShipStatus | null> {
  const map = await getStatusMap();
  const s = map?.get(key);
  return s ? shipStatusOf(s) : null;
}

/**
 * A `/pricing...` document with each add-on's chip from the Ops status record (`/pricing/add-ons/<slug>`)
 * where the endpoint answers; the document as built otherwise (see `addon-status-overlay.ts`).
 */
export async function withAddOnStatuses<T>(doc: T): Promise<T> {
  const path = (doc as { path?: unknown } | null)?.path;
  if (typeof path !== "string" || !path.startsWith("/pricing")) return doc;
  return applyAddOnStatuses(doc, await getStatusMap());
}

/* ---------------------------------------------------------------------------- the navigation */

const keyOf = (href: string): string => {
  const [path = "", hash] = href.split("#");
  const bare = stripLocale((path.split("?")[0] ?? "") || "/");
  const clean = bare.length > 1 ? bare.replace(/\/$/, "") : bare;
  return hash ? `${clean}#${hash}` : clean;
};

/** A link's Coming flag from the chip: only a differing chip changes the document's. */
function linkComing<T extends { href?: string; coming?: boolean }>(link: T, map: StatusMap): T {
  if (!link.href) return link;
  const chip = map.get(keyOf(link.href));
  if (!chip) return link;
  const coming = chip === "coming";
  return coming === Boolean(link.coming) ? link : { ...link, coming: coming || undefined };
}

function topicComing(topic: NavBarTopic, page: string, map: StatusMap): NavBarTopic {
  const key = topic.href ? keyOf(topic.href) : topic.id ? `${page}#${topic.id}` : null;
  const chip = key ? map.get(key) : undefined;
  if (!chip) return topic;
  const coming = chip === "coming";
  return coming === Boolean(topic.coming) ? topic : { ...topic, coming: coming || undefined };
}

function pageBar(bar: NavProductBar, map: StatusMap, beta: string | undefined): NavProductBar {
  const page = keyOf(bar.href);
  const chip = map.get(page);
  let next = bar;
  if (chip && (chip !== "beta_invite" || beta)) {
    const docState = bar.coming ? "coming" : bar.status ? "beta_invite" : "live";
    // Only a chip that differs from the document's changes it; the document's words stay otherwise.
    if (chip !== docState)
      next = {
        ...bar,
        coming: chip === "coming" || undefined,
        status: chip === "beta_invite" ? beta : undefined,
      };
  }
  const siblings = bar.siblings.map((s): NavBarLink => linkComing(s, map));
  const topics = bar.topics.map((t) => topicComing(t, page, map));
  const seeAll = linkComing(bar.seeAll, map);
  const changed =
    siblings.some((s, i) => s !== bar.siblings[i]) ||
    topics.some((t, i) => t !== bar.topics[i]) ||
    seeAll !== bar.seeAll;
  return changed ? { ...next, siblings, topics, seeAll } : next;
}

/**
 * The navigation with its product bars' status chips taken from the endpoint. Only a chip that
 * differs from the document's changes it, so the document's words stay wherever the two agree.
 * `betaWords` is the site copy's "Beta · by invitation".
 */
export function applyStatuses(
  nav: NavigationDoc,
  map: StatusMap | null,
  betaWords?: string,
): NavigationDoc {
  if (!map || !nav.productBar?.length) return nav;
  let changed = false;
  const productBar = nav.productBar.map((bar) => {
    const next = pageBar(bar, map, betaWords);
    if (next !== bar) changed = true;
    return next;
  });
  return changed ? { ...nav, productBar } : nav;
}

/* ------------------------------------------------------------------------------- the providers */

/** Provider key -> what the site may say about it. Null when the endpoint did not answer. */
export async function getProviders(): Promise<ReadonlyMap<string, PublicProvider> | null> {
  const read = await readProviders();
  if (read.status !== "ok" || !Array.isArray(read.data.groups)) return null;
  return new Map(read.data.groups.flatMap((g) => g.providers.map((p) => [p.key, p] as const)));
}

/** The product's own status of a provider (`stripe`, `uae_pass`) as the site's word, or null. */
export async function providerStatusOf(key: string): Promise<ShipStatus | null> {
  const p = (await getProviders())?.get(key);
  return p ? (p.status === "live" ? "shipped" : "coming") : null;
}
