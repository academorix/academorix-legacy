import { coded } from "../../../../../../lib/errors";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { AI_CONSENT_MISSING, FAMILY_CONSENT_MISSING } from "./ai-consent-rule";

export {
  AI_CONSENT_MISSING,
  FAMILY_CONSENT_MISSING,
  namesAny,
  splitByConsent,
  withoutNames,
} from "./ai-consent-rule";

/**
 * C9: of these athletes, the ones whose Consent Centre allows Academorix AI, read from safety
 * on every call (so a withdrawal applies to the very next request). Pass `authData` outside a
 * request context (the MCP endpoint).
 */
export async function aiAllowedAthletes(
  athleteIds: readonly string[],
  authData?: AuthData,
): Promise<Set<string>> {
  const ids = [...new Set(athleteIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const r = authData
    ? await safety.aiConsents({ athleteIds: ids }, { authData })
    : await safety.aiConsents({ athleteIds: ids });
  return new Set(r.allowed);
}

/**
 * Refuse when the one athlete a capability is about has no AI "yes". When the child's family has
 * not given the first-use consent (owner decision of 27 Nov 2026) the refusal says so with its own
 * code, so the app can show the way to give it rather than the Consent Centre toggle.
 */
export async function assertAiConsent(athleteId: string, authData?: AuthData): Promise<void> {
  const r = authData
    ? await safety.aiConsents({ athleteIds: [athleteId] }, { authData })
    : await safety.aiConsents({ athleteIds: [athleteId] });
  if (r.allowed.includes(athleteId)) return;
  if (r.familyConsentRequired.includes(athleteId))
    throw coded.failedPrecondition("assistant_family_consent_required", FAMILY_CONSENT_MISSING);
  throw coded.failedPrecondition("assistant_ai_consent_missing", AI_CONSENT_MISSING);
}
