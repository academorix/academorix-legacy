"use client";

/**
 * The visitor's display currency: a site-wide preference set by the footer's currency picker and
 * read by every price on the site (pricing page, home teaser).
 *
 * Stored in a first-party cookie (`amx-currency`, one year, `SameSite=Lax`) so a later server
 * render could read it too; it is a preference the visitor chose, not tracking. Until the visitor
 * picks one — or when the cookie cannot be read — the visitor's market currency from
 * `CF-IPCountry` applies where the site prices in it (row 20.17, display only), else the locale's
 * default: AED on `/ar`, USD on English pages. Pages are static, so the server renders the default and the stored
 * choice replaces it after hydration (`useSyncExternalStore`'s server snapshot).
 */
import { MARKET_CURRENCY } from "@academorix/domain";
import { useSyncExternalStore } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { PricingCurrency } from "@/src/constants/marketing/content";

/** Every currency the pricing tables carry prices in (`PriceTable`), in picker order. */
export const SUPPORTED_CURRENCIES = [
  "USD",
  "SAR",
  "AED",
  "QAR",
  "KWD",
  "BHD",
  "OMR",
] as const satisfies readonly PricingCurrency[];

/** ISO 3166 region whose flag stands for the currency in the picker. */
export const CURRENCY_FLAG: Record<
  PricingCurrency,
  "US" | "SA" | "AE" | "QA" | "KW" | "BH" | "OM"
> = {
  USD: "US",
  SAR: "SA",
  AED: "AE",
  QAR: "QA",
  KWD: "KW",
  BHD: "BH",
  OMR: "OM",
};

// The other languages default to USD: the visitor's price region (geo, cookie) decides, not the language.
const DEFAULT_BY_LOCALE: Partial<Record<Locale, PricingCurrency>> = {
  en: "USD",
  ar: "AED",
  ru: "USD",
};

const COOKIE = "amx-currency";
const MAX_AGE = 60 * 60 * 24 * 365;

export function isSupportedCurrency(value: unknown): value is PricingCurrency {
  return (SUPPORTED_CURRENCIES as readonly unknown[]).includes(value);
}

export function defaultCurrency(locale: Locale): PricingCurrency {
  return DEFAULT_BY_LOCALE[locale] ?? "USD";
}

function readStored(): PricingCurrency | null {
  try {
    const hit = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
    const value = hit ? decodeURIComponent(hit.slice(COOKIE.length + 1)) : null;
    return isSupportedCurrency(value) ? value : null;
  } catch {
    return null;
  }
}

let stored: PricingCurrency | null | undefined;
/** The visitor's market currency from `CF-IPCountry` (`/api/geo`); display only, never stored. */
let geo: PricingCurrency | null = null;
let geoAsked = false;
const listeners = new Set<() => void>();

/** A market country's currency (`@academorix/domain` price books) when the site prices in it. */
export function currencyForCountry(country: unknown): PricingCurrency | null {
  const c = typeof country === "string" ? MARKET_CURRENCY[country.toUpperCase()] : undefined;
  return isSupportedCurrency(c) ? c : null;
}

/** Ask once, only when the visitor hasn't chosen a currency; any failure keeps the default. */
function askGeo() {
  if (geoAsked || snapshot()) return;
  geoAsked = true;
  fetch("/api/geo")
    .then((r) => (r.ok ? (r.json() as Promise<{ country?: unknown }>) : null))
    .then((b) => {
      geo = currencyForCountry(b?.country);
      if (geo) for (const fn of listeners) fn();
    })
    .catch(() => {});
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  askGeo();
  return () => listeners.delete(fn);
}

function snapshot(): PricingCurrency | null {
  if (stored === undefined) stored = readStored();
  return stored ?? geo;
}

function serverSnapshot(): PricingCurrency | null {
  return null;
}

/** Remembers the visitor's choice and updates every price on the page. */
export function setCurrency(currency: PricingCurrency) {
  stored = currency;
  try {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${COOKIE}=${currency}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Storage blocked: the choice still applies until the page is left.
  }
  for (const fn of listeners) fn();
}

/** Why the display currency is what it is: the visitor chose it, their country, or the locale. */
export type CurrencyOrigin = "chosen" | "geo" | "default";

function originSnapshot(): CurrencyOrigin {
  if (stored === undefined) stored = readStored();
  return stored ? "chosen" : geo ? "geo" : "default";
}

/** The origin of the display currency (server render: "default"). */
export function useCurrencyOrigin(): CurrencyOrigin {
  return useSyncExternalStore(subscribe, originSnapshot, () => "default" as const);
}

/** The display currency for `locale`: the stored choice, else the geo currency, else the locale's default. */
export function useCurrency(locale: Locale): PricingCurrency {
  const choice = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return choice ?? defaultCurrency(locale);
}
