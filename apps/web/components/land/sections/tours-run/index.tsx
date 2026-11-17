/**
 * Section components of the "tours-run" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map.
 *
 * Five capability pages from canvas-v21-4: `/product/payments`, `/product/finance`,
 * `/product/coaching`, `/product/app` and `/product/messaging`. They are built with the capability
 * template's types (`../modules`) first; these five add what those boards draw beyond it.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { RunClosing, RunFees, RunHero, RunList, RunSplit } from "./run";

type AnyRenderer = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, AnyRenderer> = {
  runHero: RunHero as AnyRenderer,
  runSplit: RunSplit as AnyRenderer,
  runFees: RunFees as AnyRenderer,
  runList: RunList as AnyRenderer,
  runClosing: RunClosing as AnyRenderer,
};
