/**
 * Section components of the "apps" area (`/download`): section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { Section } from "@/src/constants/marketing/content";
import type { SectionProps } from "../types";
import { AppBeta } from "./beta";
import { DownloadFiles } from "./files";
import { DownloadHub } from "./hub";
import { DownloadStart, DownloadTour } from "./start";

type AnyRenderer = ComponentType<SectionProps<never>>;

/** A section component under the registry's renderer type (the registry looks them up by `_type`, so the props are checked where the section is written). */
const renderer = <P extends Section>(component: ComponentType<SectionProps<P>>): AnyRenderer =>
  component as unknown as AnyRenderer;

export const SECTIONS: Record<string, AnyRenderer> = {
  downloadHub: renderer(DownloadHub),
  downloadFiles: renderer(DownloadFiles),
  downloadStart: DownloadStart as AnyRenderer,
  downloadTour: DownloadTour as AnyRenderer,
  appBeta: renderer(AppBeta),
};
