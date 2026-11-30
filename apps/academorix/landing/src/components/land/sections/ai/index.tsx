/**
 * Section components of the "ai" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `/ai` (boards LandAIPageP1 to P3, canvas v43, with the AI journey restored): the sport carousel
 * hero (`aiJourneyHero`, the session photo dissolving into the brand's bars) and "Academorix AI at
 * work" (`aiJourney`, six chapters as one scroll over a pinned stage), the Assistant at the heart of
 * the console (`aiHeart`), then what comes out
 * (`aiOutputs`), for coaches and for the office (`aiChecks`), credits (`aiAllowance`), consent and
 * data use (`aiConsent`), questions (`aiQuestions`), the previous / next cards (`aiNext`) and the
 * generic closing `cta`. Notes: `./journey-notes.md`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AiJourneyHero } from "./hero";
import { AiJourney } from "./journey";
import {
  AiChecks,
  AiConsent,
  AiAllowance,
  AiHeart,
  AiNext,
  AiOutputs,
  AiQuestions,
} from "./sections";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  aiJourneyHero: AiJourneyHero as Any,
  aiJourney: AiJourney as Any,
  aiHeart: AiHeart as Any,
  aiOutputs: AiOutputs as Any,
  aiChecks: AiChecks as Any,
  aiAllowance: AiAllowance as Any,
  aiConsent: AiConsent as Any,
  aiQuestions: AiQuestions as Any,
  aiNext: AiNext as Any,
};
