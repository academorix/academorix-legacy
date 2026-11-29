// Academorix file contract:
// Purpose: Asks safety's ledger whether a child's family has given the first-use consent (ids in, ids out), on every connect, import, paid fetch and read, and holds the typed refusal the apps render.
// Boundary: what family-consent.service declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coded } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { isTest } from "./footbar-config.service";

/*
 * First-use family consent (owner decision of 27 Nov 2026, FIG-88): wearables process a child's
 * data only once the child's family has given it (an adult athlete decides for themself). Safety
 * keeps the ledger and answers ids in, ids out (`safety.familyConsents`), asked on every connect,
 * import, paid fetch and read, so a withdrawal counts at once. Without it:
 *   - connecting Footbar for the child is refused (`wearables_family_consent_required`);
 *   - a paid EPTS fetch for the child is refused the same way, and a fetch confirmed before a
 *     withdrawal is skipped when its job runs (`runEptsJob`, audited with ids only);
 *   - sessions are not imported for the child (the webhook and the first sync skip them);
 *   - the child's imported data is not served: one athlete's sessions, one session and its EPTS
 *     timeline are refused the same way, and team / event load leave the child out;
 *   - a withdrawal pauses the child's Footbar link and deletes its tokens (`family-withdrawal.ts`).
 * Data imported before stays stored under the academy's retention choice (the AGENTS PII table).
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

/** Safety answers at most this many athletes per call. */
const PER_CALL = 500;

/** Of these athletes, the ones whose family consent lets wearables process their data. */
export async function familyConsented(
  tenantId: string,
  athleteIds: readonly string[],
  authData?: AuthData,
): Promise<Set<string>> {
  const ids = [...new Set(athleteIds)];
  if (!ids.length) return new Set();
  if (testAnswer) return new Set(testAnswer(tenantId, ids));
  const auth = authData ?? authAs({ tenantID: tenantId, name: "Wearables" });
  const allowed = new Set<string>();
  for (let i = 0; i < ids.length; i += PER_CALL) {
    const r = await safety.familyConsents(
      { athleteIds: ids.slice(i, i + PER_CALL) },
      { authData: auth },
    );
    for (const id of r.allowed) allowed.add(id);
  }
  return allowed;
}

/** The typed refusal the apps render while the child's family has not consented. */
export const familyConsentRefusal = () =>
  coded.failedPrecondition(
    "wearables_family_consent_required",
    "Wearables are off for this athlete until their family gives the first-use consent in the app",
  );

/** Refuse when the child's family has not consented. */
export async function requireFamilyConsent(a: AuthData & { tenantID: string }, athleteId: string) {
  if (!(await familyConsented(a.tenantID, [athleteId], a)).has(athleteId))
    throw familyConsentRefusal();
}
