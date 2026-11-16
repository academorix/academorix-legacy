/**
 * Section components of the "apps" area (`/download`): section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AppBeta } from "./beta";
import { DownloadFiles } from "./files";
import { DownloadHub } from "./hub";
import { DownloadStart, DownloadTour } from "./start";

type AnyRenderer = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, AnyRenderer> = {
  downloadHub: DownloadHub as unknown as AnyRenderer,
  downloadFiles: DownloadFiles as unknown as AnyRenderer,
  downloadStart: DownloadStart as AnyRenderer,
  downloadTour: DownloadTour as AnyRenderer,
  appBeta: AppBeta as unknown as AnyRenderer,
};
