/**
 * Section components of the "pricing" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * Pricing maths and the display-currency store are copied unchanged from the earlier
 * tree (`./pricing-math.ts`, `./currency.ts`; `./plan-limits.ts` had no user and was removed), so `scripts/__tests__/pricing-catalogue.test.mjs`
 * can import them from here once that tree is removed.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { PRICING_SECTIONS } from "./sections";

export const SECTIONS: Record<
  string,
  ComponentType<SectionProps<never>>
> = PRICING_SECTIONS as unknown as Record<string, ComponentType<SectionProps<never>>>;
