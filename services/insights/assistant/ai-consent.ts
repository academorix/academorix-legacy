import { coded } from "../../lib/errors";
import { safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { AI_CONSENT_MISSING } from "./ai-consent-rule";

export { AI_CONSENT_MISSING, namesAny, splitByConsent, withoutNames } from "./ai-consent-rule";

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

/** Refuse when the one athlete a capability is about has no AI "yes". */
export async function assertAiConsent(athleteId: string, authData?: AuthData): Promise<void> {
  if (!(await aiAllowedAthletes([athleteId], authData)).has(athleteId))
    throw coded.failedPrecondition("assistant_ai_consent_missing", AI_CONSENT_MISSING);
}
