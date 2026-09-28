"use client";

/**
 * Pricing page client state (currency + billing period), shared across the page's sections,
 * and the two switches that drive it. Both switches are single-select toggle groups
 * (radio semantics via React Aria).
 */
import { Segment } from "@heroui-pro/react/segment";
import { useSyncExternalStore } from "react";

import type { PricingCurrency, PricingRegion } from "@/lib/marketing/content";

import type { Billing } from "./pricing-math";

interface PricingState {
  /** `null` until the visitor picks one: the page's first region is the default. */
  currency: PricingCurrency | null;
  billing: Billing;
}

let state: PricingState = { currency: null, billing: "monthly" };
const INITIAL = state;
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(patch: Partial<PricingState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

/** Shared selection: switching currency or billing in one section updates the others. */
export function usePricingState(defaultCurrency: PricingCurrency) {
  const s = useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
  return {
    currency: s.currency ?? defaultCurrency,
    billing: s.billing,
    setCurrency: (currency: PricingCurrency) => set({ currency }),
    setBilling: (billing: Billing) => set({ billing }),
  };
}

export function CurrencySwitch({
  regions,
  currency,
  onChange,
}: {
  regions: readonly PricingRegion[];
  currency: PricingCurrency;
  onChange: (c: PricingCurrency) => void;
}) {
  return (
    <Segment
      aria-label="Currency and region"
      selectedKey={currency}
      size="sm"
      onSelectionChange={(k) => {
        const r = regions.find((x) => x.currency === k);
        if (r) onChange(r.currency);
      }}
    >
      {regions.map((r) => (
        <Segment.Item key={r.currency} aria-label={`${r.label}, ${r.region}`} id={r.currency}>
          {r.label}
        </Segment.Item>
      ))}
    </Segment>
  );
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
  return (
    <Segment
      aria-label="Billing period"
      selectedKey={billing}
      size="sm"
      onSelectionChange={(k) => onChange(k === "annual" ? "annual" : "monthly")}
    >
      <Segment.Item id="monthly">Monthly</Segment.Item>
      <Segment.Item aria-label={savingLabel ? `Annual, ${savingLabel.toLowerCase()}` : "Annual"} id="annual">
        Annual
        {savingLabel ? (
          <span className="ms-1.5 rounded-full bg-accent-soft px-1.5 text-[10px] font-semibold text-accent-soft-foreground">
            {savingLabel}
          </span>
        ) : null}
      </Segment.Item>
    </Segment>
  );
}
