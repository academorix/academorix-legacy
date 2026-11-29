/** Section components of the "modules" area (the capability page template): section `_type` → component. */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import {
  ModuleCards,
  ModuleCase,
  ModuleChecklist,
  ModuleFaq,
  ModuleOverview,
  ModulePlans,
  ModuleRelated,
  ModuleSays,
  ModuleSplit,
} from "./body";
import { ModuleClosing, ModuleSiblings } from "./end";
import { ModuleHero } from "./hero";

type AnyRenderer = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, AnyRenderer> = {
  moduleHero: ModuleHero as AnyRenderer,
  moduleOverview: ModuleOverview as AnyRenderer,
  moduleCards: ModuleCards as AnyRenderer,
  moduleSplit: ModuleSplit as AnyRenderer,
  moduleSays: ModuleSays as AnyRenderer,
  modulePlans: ModulePlans as AnyRenderer,
  moduleChecklist: ModuleChecklist as AnyRenderer,
  moduleCase: ModuleCase as AnyRenderer,
  moduleFaq: ModuleFaq as AnyRenderer,
  moduleRelated: ModuleRelated as AnyRenderer,
  moduleSiblings: ModuleSiblings as AnyRenderer,
  moduleClosing: ModuleClosing as AnyRenderer,
};
