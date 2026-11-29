import { appMeta } from "encore.dev";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coded } from "../../../../../../lib/errors";

/*
 * First-use family consent (owner decision of 27 Nov 2026, FIG-88; round-1 review D4a): a stylised
 * avatar sends the child's photo to the avatar provider, so it needs the child's family consent as
 * well as the photo consent (an adult athlete decides for themself). Safety keeps the ledger and
 * answers ids in, ids out (`safety.familyConsents`), asked before the photo leaves and again before
 * the avatar is kept, so a withdrawal while the provider works counts.
 */

let testAnswer: ((tenantId: string, ids: readonly string[]) => readonly string[]) | null = null;

/**
 * Tests only: answer the family consent question without calling safety (development's test world
 * knows its athletes from its own read model only, not from safety's roster).
 */
export function setFamilyConsentForTests(
  f: ((tenantId: string, ids: readonly string[]) => readonly string[]) | null,
): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setFamilyConsentForTests is for tests only");
  testAnswer = f;
}

/** Does the child's family consent let their data (here: their photo) be processed? */
export async function familyConsented(
  a: AuthData & { tenantID: string },
  athleteId: string,
): Promise<boolean> {
  if (testAnswer) return testAnswer(a.tenantID, [athleteId]).includes(athleteId);
  const r = await safety.familyConsents({ athleteIds: [athleteId] }, { authData: a });
  return r.allowed.includes(athleteId);
}

/** The typed refusal the apps render while the child's family has not consented. */
export const familyConsentRefusal = () =>
  coded.failedPrecondition(
    "development_family_consent_required",
    "A player avatar can't be made for this child until their family gives consent in the app",
  );

/** Refuse when the child's family has not consented. */
export async function requireFamilyConsent(
  a: AuthData & { tenantID: string },
  athleteId: string,
): Promise<void> {
  if (!(await familyConsented(a, athleteId))) throw familyConsentRefusal();
}
