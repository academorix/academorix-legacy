// Academorix file contract:
// Purpose: Test world for wearables tests: a tenant with a team, a placed athlete, an owner, a coach and a scripted recorded Footbar.
// Boundary: what test-world declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { newPublicId } from "@academorix/db";
import { createFootbarClient, type FootbarClient } from "@academorix/footbar";

import {
  SESSION_DETAIL,
  TOKEN_RESPONSE,
} from "../../../../../../../packages/shared/integrations/footbar/src/core/__recorded__/recorded";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, testSlug } from "#lib/testing";
import { setFamilyConsentForTests } from "../../modules/wearables/services/family-consent.service";
import { applyEnrollment } from "../../modules/wearables/listeners/placements-read-model.listener";
import {
  footbarJson,
  recordedFootbar,
  type FakeFootbar,
} from "../../modules/wearables/drivers/recorded-footbar.driver";

/*
 * Test world for wearables: a tenant with one football team, an athlete placed on it, an
 * owner and a coach — plus a scripted Footbar (recorded responses, fake tokens, zero network).
 * Tests only; never imported by a handler.
 */

export interface WearablesWorld {
  tenantId: string;
  teamId: string;
  teamPath: string;
  athleteId: string;
  owner: AuthData;
  coach: AuthData;
  stranger: AuthData;
}

/*
 * The first-use family consent (owner decision of 27 Nov 2026) lives in safety, which does not know
 * these athletes (they exist only in wearables' enrolment read model): the world says which
 * athletes' families have given it. A world's athlete starts with it given, as a family that uses
 * the app; `setWorldFamilyConsent(id, false)` takes it back for a gate test.
 */
const familyConsented = new Set<string>();

export function setWorldFamilyConsent(athleteId: string, given: boolean): void {
  if (given) familyConsented.add(athleteId);
  else familyConsented.delete(athleteId);
  setFamilyConsentForTests((_tenantId, ids) => ids.filter((id) => familyConsented.has(id)));
}

export async function wearablesWorld(label = "wr"): Promise<WearablesWorld> {
  const tenantId = newPublicId("tenant");
  const root = testSlug(label);
  const teamId = newPublicId("team");
  const teamPath = `${root}.u12`;
  const athleteId = newPublicId("athlete");
  await applyEnrollment({
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    scopePath: teamPath,
    kind: "started",
    enrollmentId: newPublicId("enrollment"),
    athleteId,
    teamId,
    seasonId: newPublicId("season"),
    sportKey: "football",
    on: "2026-09-01",
    endReason: null,
    transferId: null,
    occurredAt: new Date().toISOString(),
  });
  setWorldFamilyConsent(athleteId, true);
  return {
    tenantId,
    teamId,
    teamPath,
    athleteId,
    owner: authAs({ tenantID: tenantId, grants: [grant("owner", root)], name: "Olivia Owner" }),
    coach: authAs({ tenantID: tenantId, grants: [grant("coach", teamPath)], name: "Carl Coach" }),
    stranger: authAs({
      tenantID: tenantId,
      grants: [grant("coach", `${root}.u8`)],
      name: "Other Coach",
    }),
  };
}

/** A recorded-fixture Footbar: token, session list / detail, EPTS streams (recorded-footbar.ts). */
export const fakeFootbar = recordedFootbar;
export type { FakeFootbar };

export const tokenJson = footbarJson;

/** A client over a scripted fetch with a fixed fake token (EPTS job / webhook worker tests). */
export function scriptedClient(fetch: FakeFootbar["fetch"]): FootbarClient {
  return createFootbarClient({
    fetch,
    getAccessToken: async () => "fixture-access-1",
    retry: { maxAttempts: 1 },
  });
}

export { SESSION_DETAIL, TOKEN_RESPONSE };
