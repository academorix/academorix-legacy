/**
 * Section components of the "demo" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { DemoBooking } from "./booking";
import { DemoCall } from "./call";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  demoBooking: DemoBooking as ComponentType<SectionProps<never>>,
  demoCall: DemoCall as ComponentType<SectionProps<never>>,
};
