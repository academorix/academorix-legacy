/**
 * Section components of the "flows" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { CertificateCheckSection } from "./certificate-check";
import { SiteSearchSection } from "./site-search";
import { StatusBoard } from "./status";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  statusBoard: StatusBoard as ComponentType<SectionProps<never>>,
  certificateCheck: CertificateCheckSection as ComponentType<SectionProps<never>>,
  siteSearch: SiteSearchSection,
};
