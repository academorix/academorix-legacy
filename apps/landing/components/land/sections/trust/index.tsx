/**
 * Section components of the "trust" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `/trust` (the trust centre): `trustHero` (the scene of who reads the data, `heroes.tsx`),
 * `trustAccess` and `subProcessorTable` are new; the other six replace the earlier components of
 * `components/marketing/safety`. `/security` and `/trust/data-residency` have their own heroes
 * (`securityHero`, `residencyHero` in `heroes.tsx`) and the section types of `pages.tsx`. The
 * residency map (`residency-map.tsx`) and the DPA form (`dpa-form.tsx`) are the client islands;
 * the maps' drawings (`map-drawing.tsx`) are allow-listed diagrams.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { ResidencyHero, SecurityHero, TrustHero } from "./heroes";
import {
  RegionCells,
  SubProcessorTable,
  TrustCards,
  TrustChecks,
  TrustClosing,
  TrustNext,
  TrustProviders,
  TrustQa,
  TrustRoadmap,
  TrustRow,
  TrustSays,
  TrustSteps,
  TrustWalls,
} from "./pages";
import {
  CertRoadmap,
  DataResidency,
  Disclosure,
  DpaRequest,
  SubProcessors,
  TrustAccess,
  TrustPractices,
} from "./sections";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  trustHero: TrustHero as Any,
  securityHero: SecurityHero as Any,
  residencyHero: ResidencyHero as Any,
  trustPractices: TrustPractices as Any,
  dataResidency: DataResidency as Any,
  trustAccess: TrustAccess as Any,
  subProcessors: SubProcessors as Any,
  certRoadmap: CertRoadmap as Any,
  dpaRequest: DpaRequest as Any,
  disclosure: Disclosure as Any,
  subProcessorTable: SubProcessorTable as Any,
  trustSays: TrustSays as Any,
  trustRow: TrustRow as Any,
  trustWalls: TrustWalls as Any,
  trustSteps: TrustSteps as Any,
  trustCards: TrustCards as Any,
  trustRoadmap: TrustRoadmap as Any,
  trustProviders: TrustProviders as Any,
  regionCells: RegionCells as Any,
  trustChecks: TrustChecks as Any,
  trustQa: TrustQa as Any,
  trustClosing: TrustClosing as Any,
  trustNext: TrustNext as Any,
};
