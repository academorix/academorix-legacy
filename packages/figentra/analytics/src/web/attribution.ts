import { allows, type ConsentState, type ConsentStorage, type ConsentStore } from "../core/consent";

/*
 * First-touch campaign attribution (launch campaign): the `utm_*` codes and ad click ids of
 * the visit that first brought someone in, kept so a trial can be tied to the post or ad.
 *
 * Two records, two rules (`bindAttributionConsent`):
 *   `utm_*`    FUNCTIONAL storage: campaign codes only (no person, no free text), this origin's
 *              localStorage for 90 days, never sent by itself — it rides on catalogued events
 *              (consent-gated) and on links into the console. Cleared when analytics is refused.
 *   click ids  MARKETING (`gclid`, `fbclid`, `ttclid`, `li_fat_id` identify one ad click): kept and
 *              forwarded to the console only while marketing is allowed; cleared otherwise.
 */

export const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;
/** Ad click ids, carried across domains so each platform's own tag can read them. */
export const CLICK_ID_KEYS = ["gclid", "fbclid", "ttclid", "li_fat_id"] as const;

export type UtmProps = Partial<Record<(typeof UTM_KEYS)[number], string>>;
export type Attribution = Readonly<Record<string, string>>;

export interface AttributionStore {
  /** Store `search`'s params unless a first touch is already stored (and fresh). */
  capture(search: string): Attribution;
  get(): Attribution;
  clear(): void;
  /** `href` with the stored params added (params already on the link win). */
  decorate(href: string): string;
  /** The stored `utm_*` codes, as event props (scrubbed again by the catalog). */
  utm(): UtmProps;
}

export interface AttributionOptions {
  /** Where the record lives (`localStorageConsent("academorix.attribution")` on web). */
  storage: ConsentStorage;
  /** Params to keep (default `UTM_KEYS`; click ids go in their own store, the console adds `plan`). */
  keys?: readonly string[];
  ttlDays?: number;
  now?: () => number;
}

const MAX_VALUE = 200;

export function createAttributionStore({
  storage,
  keys = UTM_KEYS,
  ttlDays = 90,
  now = Date.now,
}: AttributionOptions): AttributionStore {
  const read = (): Attribution => {
    try {
      const raw = storage.get();
      const v = raw ? (JSON.parse(raw) as { at?: number; params?: Record<string, unknown> }) : null;
      if (!v || typeof v.at !== "number" || now() - v.at > ttlDays * 86_400_000) return {};
      const out: Record<string, string> = {};
      for (const k of keys) if (typeof v.params?.[k] === "string") out[k] = v.params[k];
      return out;
    } catch {
      return {};
    }
  };
  const store: AttributionStore = {
    capture(search) {
      const current = read();
      if (Object.keys(current).length) return current;
      const q = new URLSearchParams(search);
      const params: Record<string, string> = {};
      for (const k of keys) {
        const v = q.get(k)?.trim();
        if (v) params[k] = v.slice(0, MAX_VALUE);
      }
      if (!Object.keys(params).length) return current;
      try {
        storage.set(JSON.stringify({ at: now(), params }));
      } catch {
        /* blocked storage: no attribution for this visit */
      }
      return params;
    },
    get: read,
    clear() {
      try {
        storage.set(null);
      } catch {
        /* nothing stored */
      }
    },
    decorate(href) {
      const params = read();
      if (!Object.keys(params).length) return href;
      try {
        const url = new URL(href);
        for (const [k, v] of Object.entries(params))
          if (!url.searchParams.has(k)) url.searchParams.set(k, v);
        return url.toString();
      } catch {
        return href; // not absolute: leave it alone
      }
    },
    utm() {
      const params = read();
      const out: UtmProps = {};
      for (const k of UTM_KEYS) if (params[k]) out[k] = params[k];
      return out;
    },
  };
  return store;
}

/**
 * Ties the two attribution records to consent: captures the `utm_*` first touch now and forgets
 * it when analytics is refused; keeps click ids from `arrivalSearch` (the page load's own query)
 * only while marketing is allowed, and forgets them as soon as it is not. Returns the
 * unsubscribe.
 */
export function bindAttributionConsent(
  consent: ConsentStore,
  { utm, clickIds }: { utm: AttributionStore; clickIds?: AttributionStore },
  arrivalSearch: string,
): () => void {
  utm.capture(arrivalSearch);
  const apply = (s: ConsentState) => {
    if (s.status === "set" && !s.choices.analytics) utm.clear();
    if (!clickIds) return;
    if (allows(s, "marketing")) clickIds.capture(arrivalSearch);
    else clickIds.clear();
  };
  apply(consent.get());
  return consent.subscribe(apply);
}
