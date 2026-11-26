/**
 * Section components of "How academies are verified" (`/trust/how-academies-are-verified`,
 * ACA-2323, design "Academy Verification Marks"): section `_type` → component. The registry
 * (`../registry.tsx` via `../areas.ts`) spreads this map.
 *
 * The page's shared trust types (`trustQa`, `trustClosing`) stay in `../trust`; the verification
 * mark (`./mark.tsx`) and the closing band's certificate (`./seal.tsx`) are drawn here and used by
 * both.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { VerifyChecks } from "./checks";
import { VerifyHero } from "./hero";
import { VerifyLifecycle } from "./lifecycle";
import { VerifyMarks } from "./marks";
import { VerifyMeaning } from "./meaning";
import { VerifyPlaces } from "./places";
import { VerifyPromises } from "./promises";

type Any = ComponentType<SectionProps<never>>;

export const SECTIONS: Record<string, Any> = {
  verifyHero: VerifyHero as Any,
  verifyMarks: VerifyMarks as Any,
  verifyChecks: VerifyChecks as Any,
  verifyLifecycle: VerifyLifecycle as Any,
  verifyPromises: VerifyPromises as Any,
  verifyPlaces: VerifyPlaces as Any,
  verifyMeaning: VerifyMeaning as Any,
};
