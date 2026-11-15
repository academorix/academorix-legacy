/**
 * Section components of the "roles" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * Every solution section type is drawn here (role and organisation pages share them);
 * `solutionIndex` belongs to the home area.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { RoleChecklist } from "./checklist";
import { SolutionHero } from "./hero";
import { JobTour, Jobs } from "./jobs";
import { PainOutcome } from "./pain";
import { Procurement, SolutionIntegrations } from "./procurement";
import { RoleRules } from "./rules";
import { SportTiles } from "./sport-tiles";
import { SolutionSteps } from "./steps";
import { RoleVisibility } from "./visibility";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  solutionHero: SolutionHero,
  painOutcome: PainOutcome,
  jobs: Jobs,
  jobTour: JobTour,
  solutionSteps: SolutionSteps,
  procurement: Procurement,
  solutionIntegrations: SolutionIntegrations,
  roleRules: RoleRules,
  sportTiles: SportTiles,
  roleVisibility: RoleVisibility,
  roleChecklist: RoleChecklist,
} as Record<string, ComponentType<SectionProps<never>>>;
