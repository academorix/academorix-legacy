/**
 * The store's search data, built from the catalogue (ACA-2603, wave a3): `search.generated.json`,
 * the search's projection of every catalogue entry (`searchableOf`), written by
 * `scripts/gen-apps-store-catalogue.mjs` beside `catalogue.generated.json` from the same build, and
 * nothing hand-written here. Plain data, the same for every visitor: no
 * tenant, no session, no request. Server only: the page builds the index once per render and hands
 * it to the search field as plain data.
 *
 * The index holds only the apps the page shows (the shelves' apps, in their order), each also
 * under the name the page shows it by, so a result always has a row to draw and the status beside
 * it is the shelves' (the one status source, for the environment the page is served in): a Coming
 * app is found and shows as Coming, never with a price.
 */
import { storeTagline, type StoreAppStatus } from "./catalogue-model.function";
import { STORE_SEARCH_EXAMPLES } from "./catalogue-source.function";
import {
  buildStoreSearchIndex,
  type SearchableApp,
  type StoreSearchIndex,
} from "./search.function";
import searchData from "./search.generated.json";

/** Every app of the generated catalogue, as the search reads it, in the store's order. */
export const STORE_SEARCHABLE: readonly SearchableApp[] = searchData.apps;

/** One app the page shows: its catalogue id and the name the page shows it by. */
export interface ShownApp {
  id: string;
  name: string;
}

/**
 * The index of the apps the page shows, in the page's order (ties keep it). An app the catalogue
 * does not hold is left out: the search finds only what the catalogue describes.
 */
export function storeSearchIndex(
  shown: readonly ShownApp[],
  apps: readonly SearchableApp[] = STORE_SEARCHABLE,
): StoreSearchIndex {
  const byId = new Map(apps.map((app) => [app.id, app]));
  const list: SearchableApp[] = [];
  for (const { id, name } of shown) {
    const app = byId.get(id);
    if (app) list.push({ ...app, alsoNamed: [name] });
  }
  return buildStoreSearchIndex(list);
}

/** A partner the search band offers under the field, by its key and its product name. */
export interface StoreSearchExampleWords {
  key: string;
  name: string;
}

/**
 * The partners the search band offers under the field, each with its product name (boards
 * AppsStoreHome: "Try Odoo, Meta, Twilio"); a partner no app of the page works with is left out.
 */
export function storeSearchExamples(
  shown: readonly ShownApp[],
  apps: readonly SearchableApp[] = STORE_SEARCHABLE,
): StoreSearchExampleWords[] {
  const ids = new Set(shown.map((s) => s.id));
  const partners = apps.filter((a) => ids.has(a.id)).flatMap((a) => a.worksWith);
  return STORE_SEARCH_EXAMPLES.flatMap((key) => {
    const partner = partners.find((p) => p.key === key);
    return partner ? [{ key, name: partner.name }] : [];
  });
}

/**
 * An app's one line in the page's language, for the status the page shows beside it (lt6,
 * ACA-2971: its Coming line while Coming, `storeTagline`): the catalogue writes it in English and
 * Arabic (the store's languages), so an Arabic page reads the Arabic and every other page the
 * English; empty when the catalogue holds no such app.
 */
export function storeAppLine(
  id: string,
  locale: string,
  status: StoreAppStatus | null,
  apps: readonly SearchableApp[] = STORE_SEARCHABLE,
): string {
  const app = apps.find((a) => a.id === id);
  if (!app) return "";
  const line = storeTagline(app, status);
  return locale === "ar" ? line.ar : line.en;
}
