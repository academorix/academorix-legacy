"use client";

/**
 * Pricing page client state shared across the page's sections: the billing period (page-local)
 * and the display currency (the site-wide preference the footer's currency picker sets, see
 * `../preferences/currency`). The billing switch is a single-select toggle group (radio
 * semantics via React Aria).
 */
import { Segment } from "@heroui-pro/react/segment";
import { useSyncExternalStore } from "react";

import type { PricingRegion } from "@/lib/marketing/content";

import type { Billing } from "./pricing-math";

import { useSiteCopy } from "../../site/site-copy";
import { useCurrency } from "../preferences/currency";

let sharedBilling: Billing = "monthly";
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setBilling(next: Billing) {
  sharedBilling = next;
  for (const fn of listeners) fn();
}

/**
 * Shared selection: switching billing in one section updates the others. The currency is the
 * visitor's display currency when the page has prices in it, else the page's first region.
 */
export function usePricingState(regions: readonly PricingRegion[]) {
  const { locale } = useSiteCopy();
  const preferred = useCurrency(locale);
  const billing = useSyncExternalStore(
    subscribe,
    () => sharedBilling,
    () => "monthly" as Billing,
  );
  const region = regions.find((r) => r.currency === preferred) ?? regions[0];
  return { currency: region?.currency ?? preferred, region, billing, setBilling };
}

export function BillingSwitch({
  billing,
  onChange,
  savingLabel,
}: {
  billing: Billing;
  onChange: (b: Billing) => void;
  savingLabel: string | null;
}) {
  const t = useSiteCopy().settings.labels.pricing;
  return (
    <Segment
      aria-label={t.billingPeriod}
      selectedKey={billing}
      size="sm"
      onSelectionChange={(k) => onChange(k === "annual" ? "annual" : "monthly")}
    >
      <Segment.Item id="monthly">{t.monthly}</Segment.Item>
      <Segment.Item aria-label={savingLabel ? `${t.annual}, ${savingLabel}` : t.annual} id="annual">
        {t.annual}
        {savingLabel ? (
          <span className="ms-1.5 rounded-full bg-accent-soft px-1.5 text-[10px] font-semibold text-accent-soft-foreground">
            {savingLabel}
          </span>
        ) : null}
      </Segment.Item>
    </Segment>
  );
}
