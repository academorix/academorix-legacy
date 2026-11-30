/**
 * Numbers in the role pages' words come from code, never from the document: a `{token}` in a
 * sentence is filled here from `@academorix/domain` (today only the trial's length).
 */
import { TRIAL_DAYS } from "@/src/functions/marketing/plan-facts.function";

import { fill } from "@/src/constants/marketing/copy.constant";

const FACTS = { trialDays: TRIAL_DAYS } as const;

/** `text` with its `{trialDays}` (and any later fact) filled in. */
export function withFacts(text: string): string {
  return fill(text, FACTS);
}
