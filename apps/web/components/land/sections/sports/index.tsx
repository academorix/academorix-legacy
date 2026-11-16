/**
 * Section components of the "sports" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { SportPageHero } from "./hero";
import {
  SportAttributes,
  SportCardRow,
  SportDirectory,
  SportFaq,
  SportNext,
  SportSplit,
  SportTerminology,
  SportTopic,
} from "./sections";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  sportPageHero: SportPageHero,
  sportTopic: SportTopic,
  sportTerminology: SportTerminology,
  sportAttributes: SportAttributes,
  sportFaq: SportFaq,
  sportNext: SportNext,
  sportDirectory: SportDirectory,
  sportCardRow: SportCardRow,
  sportSplit: SportSplit,
} as Record<string, ComponentType<SectionProps<never>>>;
