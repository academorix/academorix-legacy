/**
 * Section components of the three add-on pages drawn in this group: Showcase studio, Shop and
 * Operations. `./index.tsx` spreads this map into the area's registry.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { OpsDesk, OpsHero } from "./operations";
import { ShopHero, ShopOrders, ShopSizes } from "./shop";
import { ShowcaseFormats, ShowcaseGate, ShowcaseHero } from "./showcase-studio";

export const STUDIO_SECTIONS = {
  aoShowcaseHero: ShowcaseHero,
  aoShowcaseFormats: ShowcaseFormats,
  aoShowcaseGate: ShowcaseGate,
  aoShopHero: ShopHero,
  aoShopOrders: ShopOrders,
  aoShopSizes: ShopSizes,
  aoOpsHero: OpsHero,
  aoOpsDesk: OpsDesk,
} as unknown as Record<string, ComponentType<SectionProps<never>>>;
