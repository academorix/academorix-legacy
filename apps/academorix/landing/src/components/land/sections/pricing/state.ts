"use client";

/**
 * Pricing page client state shared across its sections: the billing period (page-local) and the
 * display currency (the site-wide preference of `./currency`, a copy of the earlier tree's module).
 *
 * While the footer's currency picker still lives in the earlier tree it keeps its own copy of that
 * store; both write the same `amx-currency` cookie. After any click or key press this page re-reads
 * the cookie and follows a choice made there, so a pick in the header or footer picker updates the
 * prices at once. (When the picker moves to this folder's store the bridge is harmless.)
 */
import { useEffect, useSyncExternalStore } from "react";

import type { PricingCurrency, PricingRegion } from "@/src/constants/marketing/content";

import { useSiteCopy } from "#components/land/util/site-copy";
import { isSupportedCurrency, setCurrency, useCurrency } from "./currency";
import type { Billing } from "./pricing-math";

let sharedBilling: Billing = "monthly";
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setBilling(next: Billing) {
  sharedBilling = next;
  for (const fn of listeners) fn();
}

function readCookie(): PricingCurrency | null {
  try {
    const hit = document.cookie.split("; ").find((c) => c.startsWith("amx-currency="));
    const value = hit ? decodeURIComponent(hit.slice("amx-currency=".length)) : null;
    return isSupportedCurrency(value) ? value : null;
  } catch {
    return null;
  }
}

let bridged = false;
let lastSeen: PricingCurrency | null = null;

/** Follows a currency chosen in another copy of the store (see the file header). */
function useCurrencyBridge() {
  useEffect(() => {
    if (bridged) return;
    bridged = true;
    lastSeen = readCookie();
    const check = () =>
      window.setTimeout(() => {
        const now = readCookie();
        if (now && now !== lastSeen) {
          lastSeen = now;
          setCurrency(now);
        }
      }, 0);
    document.addEventListener("click", check, true);
    document.addEventListener("keyup", check, true);
  }, []);
}

/**
 * Shared selection: switching billing in one section updates the others. The currency is the
 * visitor's display currency when the page has prices in it, else the page's first region.
 */
export function usePricing(regions: readonly PricingRegion[]) {
  const { locale } = useSiteCopy();
  useCurrencyBridge();
  const preferred = useCurrency(locale);
  const billing = useSyncExternalStore(
    subscribe,
    () => sharedBilling,
    () => "monthly" as Billing,
  );
  const region = regions.find((r) => r.currency === preferred) ?? regions[0];
  return { currency: region?.currency ?? preferred, region, billing, setBilling };
}
