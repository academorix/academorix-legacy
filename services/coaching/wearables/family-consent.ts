import { safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { isTest } from "./config";

/*
 * First-use family consent (owner decision of 27 Nov 2026, FIG-88): wearables process a child's
 * data only once the child's family has given it (an adult athlete decides for themself). Safety
 * keeps the ledger and answers ids in, ids out (`safety.familyConsents`), asked on every connect,
 * import and paid fetch, so a withdrawal counts at once. Without it:
 *   - connecting Footbar for the child is refused (`wearables_family_consent_required`);
 *   - a paid EPTS fetch for the child is refused the same way;
 *   - sessions are not imported for the child (the webhook and the first sync skip them).
 * Data imported before stays under the academy's retention choice (the AGENTS PII table).
 */

let testAnswer: ((tenantId: string, ids: readonly string[]) => readonly string[]) | null = null;

/**
 * Tests only: answer the family consent question without calling safety (wearables' test world
 * knows its athletes from the enrolment read model only, not from safety's roster).
 */
export function setFamilyConsentForTests(
  f: ((tenantId: string, ids: readonly string[]) => readonly string[]) | null,
) {
  if (!isTest()) throw new Error("setFamilyConsentForTests is for tests only");
  testAnswer = f;
}

/** Of these athletes, the ones whose family consent lets wearables process their data. */
export async function familyConsented(
  tenantId: string,
  athleteIds: readonly string[],
  authData?: AuthData,
): Promise<Set<string>> {
  const ids = [...new Set(athleteIds)];
  if (!ids.length) return new Set();
  if (testAnswer) return new Set(testAnswer(tenantId, ids));
  const r = await safety.familyConsents(
    { athleteIds: ids },
    { authData: authData ?? authAs({ tenantID: tenantId, name: "Wearables" }) },
  );
  return new Set(r.allowed);
}

/** Refuse (a typed answer the apps render) when the child's family has not consented. */
export async function requireFamilyConsent(a: AuthData & { tenantID: string }, athleteId: string) {
  if (!(await familyConsented(a.tenantID, [athleteId], a)).has(athleteId))
    throw coded.failedPrecondition(
      "wearables_family_consent_required",
      "Wearables are off for this athlete until their family gives the first-use consent in the app",
    );
}
