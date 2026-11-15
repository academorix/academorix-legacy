/**
 * Section components of the "trust" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `/trust` (the trust centre): `trustHero`, `trustAccess` and `subProcessorTable` are new; the
 * other six replace the earlier components of `components/marketing/safety`. `/security` and
 * `/trust/data-residency` add the section types of `pages.tsx`. The residency map (`residency-map.tsx`) and
 * the DPA form (`dpa-form.tsx`) are the client islands; the map's drawing (`map-drawing.tsx`) is an
 * allow-listed diagram.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import {
  CertRoadmap,
  DataResidency,
  Disclosure,
  DpaRequest,
  SubProcessors,
  TrustAccess,
  TrustHero,
  TrustPractices,
} from "./sections";
import {
  RegionCells,
  SubProcessorTable,
  TrustCards,
  TrustProviders,
  TrustRoadmap,
  TrustRow,
  TrustSays,
  TrustSteps,
  TrustWalls,
} from "./pages";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  trustHero: TrustHero as Any,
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
};
