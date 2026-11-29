/**
 * Section components of the "roles" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * Every solution section type is drawn here: the `/solutions` index, the role pages and the
 * organisation pages (boards LandSolutions, LandRole*, LandOrgSchools, canvas v43).
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { SolutionCards } from "./cards";
import { RoleChecklist } from "./checklist";
import { RoleHero } from "./hero";
import { JobTour, RoleRow } from "./jobs";
import { RoleList } from "./list";
import { RoleNext } from "./next";
import { PainOutcome } from "./pain";
import { Procurement, SolutionIntegrations } from "./procurement";
import { RoleQuestions } from "./questions";
import { RoleRules } from "./rules";
import { SportTiles } from "./sport-tiles";
import { SolutionSteps } from "./steps";
import { RoleVisibility } from "./visibility";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  roleHero: RoleHero,
  painOutcome: PainOutcome,
  jobTour: JobTour,
  roleRow: RoleRow,
  roleList: RoleList,
  roleQuestions: RoleQuestions,
  roleNext: RoleNext,
  solutionCards: SolutionCards,
  solutionSteps: SolutionSteps,
  procurement: Procurement,
  roleProcurement: Procurement,
  solutionIntegrations: SolutionIntegrations,
  roleIntegrations: SolutionIntegrations,
  roleRules: RoleRules,
  sportTiles: SportTiles,
  roleVisibility: RoleVisibility,
  roleChecklist: RoleChecklist,
} as Record<string, ComponentType<SectionProps<never>>>;
