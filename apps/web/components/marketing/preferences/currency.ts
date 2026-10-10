"use client";

/**
 * The visitor's display currency: a site-wide preference set by the footer's currency picker and
 * read by every price on the site (pricing page, home teaser).
 *
 * Stored in a first-party cookie (`amx-currency`, one year, `SameSite=Lax`) so a later server
 * render could read it too; it is a preference the visitor chose, not tracking. Until the visitor
 * picks one — or when the cookie cannot be read — the locale's default applies: AED on `/ar`,
 * USD on English pages. Pages are static, so the server renders the default and the stored
 * choice replaces it after hydration (`useSyncExternalStore`'s server snapshot).
 */
import { useSyncExternalStore } from "react";

import type { Locale } from "@/lib/i18n/locale";
import type { PricingCurrency } from "@/lib/marketing/content";

/** Every currency the pricing tables carry prices in (`PriceTable`), in picker order. */
export const SUPPORTED_CURRENCIES = [
  "USD",
  "SAR",
  "AED",
] as const satisfies readonly PricingCurrency[];

/** ISO 3166 region whose flag stands for the currency in the picker. */
export const CURRENCY_FLAG: Record<PricingCurrency, "US" | "SA" | "AE"> = {
  USD: "US",
  SAR: "SA",
  AED: "AE",
};

const DEFAULT_BY_LOCALE: Record<Locale, PricingCurrency> = { en: "USD", ar: "AED", ru: "USD" };

const COOKIE = "amx-currency";
const MAX_AGE = 60 * 60 * 24 * 365;

export function isSupportedCurrency(value: unknown): value is PricingCurrency {
  return (SUPPORTED_CURRENCIES as readonly unknown[]).includes(value);
}

export function defaultCurrency(locale: Locale): PricingCurrency {
  return DEFAULT_BY_LOCALE[locale];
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
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function snapshot(): PricingCurrency | null {
  if (stored === undefined) stored = readStored();
  return stored;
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

/** The display currency for `locale`: the stored choice, else the locale's default. */
export function useCurrency(locale: Locale): PricingCurrency {
  const choice = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return choice ?? defaultCurrency(locale);
}
