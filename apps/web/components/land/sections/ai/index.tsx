/**
 * Section components of the "ai" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * `/ai` (boards LandAIPageP1 to P3, canvas v43): the night hero (`aiHero`), the engine's phases
 * (`aiPhases`), what comes out (`aiOutputs`), for coaches and for the office (`aiChecks`), credits
 * (`aiAllowance`), consent and data use (`aiConsent`), questions (`aiQuestions`), the previous / next
 * cards (`aiNext`) and the generic closing `cta`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { AiPhases } from "./phases";
import { AiHero } from "./hero";
import { AiChecks, AiConsent, AiAllowance, AiNext, AiOutputs, AiQuestions } from "./sections";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  aiHero: AiHero as Any,
  aiPhases: AiPhases as Any,
  aiOutputs: AiOutputs as Any,
  aiChecks: AiChecks as Any,
  aiAllowance: AiAllowance as Any,
  aiConsent: AiConsent as Any,
  aiQuestions: AiQuestions as Any,
  aiNext: AiNext as Any,
};
