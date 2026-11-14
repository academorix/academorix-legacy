/**
 * Section components of the "trust" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `/trust` (the trust centre): `trustHero` and `trustAccess` are new; the other six replace the
 * earlier components of `components/marketing/safety`. The residency map (`residency-map.tsx`) and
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
};
