/**
 * Section components of the "oversight" area (the Academorix Oversight page, `/oversight`): section
 * `_type` → component. The registry (`../registry.tsx`) spreads this map.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { OvsBriefing } from "./briefing";
import { OvsBuilt } from "./built";
import { OvsCards } from "./cards";
import { OvsCase } from "./case";
import { OvsHero } from "./hero";
import { OvsPain } from "./pain";
import { OvsPrivacy } from "./privacy";
import { OvsStart } from "./start";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  ovsHero: OvsHero,
  ovsPain: OvsPain,
  ovsCards: OvsCards,
  ovsPrivacy: OvsPrivacy,
  ovsBuilt: OvsBuilt,
  ovsCase: OvsCase,
  ovsStart: OvsStart,
  ovsBriefing: OvsBriefing,
} as Record<string, ComponentType<SectionProps<never>>>;
