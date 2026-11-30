"use client";

/**
 * The visitor's display currency for the home's plan prices: the same preference the footer's
 * currency picker sets (cookie `amx-currency`), else the visitor's market currency from
 * `CF-IPCountry` where the site prices in it, else the locale's default (AED on `/ar`, USD on
 * English and Russian pages). Copied from the earlier preferences module, which this area may not
 * import; to follow a change made in the footer without sharing its store, the cookie is read again
 * after every press and key on the page (a cheap read), so the prices update as the picker closes.
 */
import { MARKET_CURRENCY } from "@academorix/domain";
import { useSyncExternalStore } from "react";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { PricingCurrency } from "@/src/constants/marketing/content";

const SUPPORTED: readonly PricingCurrency[] = ["USD", "SAR", "AED", "QAR", "KWD", "BHD", "OMR"];
// The other languages default to USD: the visitor's price region (geo, cookie) decides, not the language.
const DEFAULT_BY_LOCALE: Partial<Record<Locale, PricingCurrency>> = {
  en: "USD",
  ar: "AED",
  ru: "USD",
};
const COOKIE = "amx-currency";

function isSupported(value: unknown): value is PricingCurrency {
  return (SUPPORTED as readonly unknown[]).includes(value);
}

function readStored(): PricingCurrency | null {
  try {
    const hit = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`));
    const value = hit ? decodeURIComponent(hit.slice(COOKIE.length + 1)) : null;
    return isSupported(value) ? value : null;
  } catch {
    return null;
  }
}

let geo: PricingCurrency | null = null;
let geoAsked = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const fn of listeners) fn();
};

/** Ask once, only while the visitor hasn't chosen a currency; any failure keeps the default. */
function askGeo() {
  if (geoAsked || readStored()) return;
  geoAsked = true;
  fetch("/api/geo")
    .then((r) => (r.ok ? (r.json() as Promise<{ country?: unknown }>) : null))
    .then((b) => {
      const c = typeof b?.country === "string" ? MARKET_CURRENCY[b.country.toUpperCase()] : null;
      geo = isSupported(c) ? c : null;
      if (geo) notify();
    })
    .catch(() => {});
}

/** After a press or a key anywhere, look at the cookie again once the picker has written it. */
const recheck = () => setTimeout(notify, 0);

function subscribe(fn: () => void) {
  if (!listeners.size) {
    document.addEventListener("click", recheck, true);
    document.addEventListener("keyup", recheck, true);
  }
  listeners.add(fn);
  askGeo();
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      document.removeEventListener("click", recheck, true);
      document.removeEventListener("keyup", recheck, true);
    }
  };
}

const snapshot = (): PricingCurrency | null => readStored() ?? geo;
const serverSnapshot = (): PricingCurrency | null => null;

/** The display currency for `locale`. */
export function useCurrency(locale: Locale): PricingCurrency {
  return (
    useSyncExternalStore(subscribe, snapshot, serverSnapshot) ?? DEFAULT_BY_LOCALE[locale] ?? "USD"
  );
}
