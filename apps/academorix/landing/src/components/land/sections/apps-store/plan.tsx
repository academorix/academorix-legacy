"use client";

/**
 * The plan the store's prices are for (ACA-2603; board AppsStoreHome, "Prices for Pro" in the
 * header): one choice for the whole page. `StorePlan` holds it and writes it on the document's root
 * as `data-store-plan` (no box of its own, so the page's sections stay the main column's children and
 * keep their panels); every price on the page was drawn on the server once per plan (`data-plan`),
 * and the store's stylesheet shows only the chosen plan's (styles/land/apps-store.css), so the page
 * is whole without script (Pro, the first choice, shows while the root names no plan) and a change
 * shows at once, with no motion. Leaving the page takes the attribute away.
 *
 * `StorePlanPicker` is the shared preference picker (apps/academorix/docs/src/internal/standards/ui.md "Choosing a value": a
 * HeroUI Select, a bottom sheet on phones). The header carries one; on phones, where the header has
 * no room, the add-on shelf carries the same picker.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { PreferencePicker } from "../../util/preferences/picker";

interface PlanState {
  plan: string;
  choose: (plan: string) => void;
}

const PlanContext = createContext<PlanState | null>(null);

export function StorePlan({ initial, children }: { initial: string; children: ReactNode }) {
  const [plan, choose] = useState(initial);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.storePlan = plan;
    return () => {
      delete root.dataset.storePlan;
    };
  }, [plan]);
  return <PlanContext.Provider value={{ plan, choose }}>{children}</PlanContext.Provider>;
}

/** The plan the page's prices are for (the category page's filter reads it); null outside `StorePlan`. */
export function useStorePlan(): string | null {
  return useContext(PlanContext)?.plan ?? null;
}

export function StorePlanPicker({
  label,
  plans,
  className,
}: {
  /** "Prices for": the picker's name and the words before the chosen plan. */
  label: string;
  plans: readonly { key: string; name: string }[];
  className?: string;
}) {
  const state = useContext(PlanContext);
  if (!state) return null;
  return (
    <PreferencePicker
      className={className}
      label={label}
      options={plans.map((p) => ({ id: p.key, label: p.name, textValue: p.name }))}
      selected={state.plan}
      triggerText={(option) => (
        <span className="flex items-baseline gap-1">
          <span className="font-normal">{label}</span>
          <span className="font-semibold">{option.label}</span>
        </span>
      )}
      onSelect={state.choose}
    />
  );
}
