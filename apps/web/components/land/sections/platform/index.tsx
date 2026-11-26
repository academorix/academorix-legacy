/**
 * Section components of the "platform" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * The `/product` overview (LandProductOverview boards, canvas v43): its own hero with a tile per
 * capability (`platformHero`), then `platformSays`, `platformGroup` and `platformChecklist`. These
 * stay renderable for a dataset not yet re-imported.
 *
 * The 25 Nov redesign (ACA-2306): every band its own shape, one academy's day and week.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { PlatformBento } from "./bento";
import { PlatformCoaching } from "./coaching";
import { PlatformDay } from "./day";
import { PlatformDuo } from "./duo";
import { PlatformHero } from "./hero";
import { PlatformIndex } from "./index-band";
import { PlatformIntroHero } from "./intro";
import { PlatformNumbers } from "./numbers";
import { PlatformChecklist, PlatformGroup, PlatformSays } from "./overview";
import { PlatformPicture } from "./picture";
import { PlatformStack } from "./stack";
import { PlatformStory } from "./story";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  platformHero: PlatformHero as ComponentType<SectionProps<never>>,
  platformSays: PlatformSays as ComponentType<SectionProps<never>>,
  platformGroup: PlatformGroup as ComponentType<SectionProps<never>>,
  platformChecklist: PlatformChecklist as ComponentType<SectionProps<never>>,
  platformIntroHero: PlatformIntroHero as ComponentType<SectionProps<never>>,
  platformPicture: PlatformPicture as ComponentType<SectionProps<never>>,
  platformNumbers: PlatformNumbers as ComponentType<SectionProps<never>>,
  platformDay: PlatformDay as ComponentType<SectionProps<never>>,
  platformBento: PlatformBento as ComponentType<SectionProps<never>>,
  platformStory: PlatformStory as ComponentType<SectionProps<never>>,
  platformCoaching: PlatformCoaching as ComponentType<SectionProps<never>>,
  platformDuo: PlatformDuo as ComponentType<SectionProps<never>>,
  platformStack: PlatformStack as ComponentType<SectionProps<never>>,
  platformIndex: PlatformIndex as ComponentType<SectionProps<never>>,
};
