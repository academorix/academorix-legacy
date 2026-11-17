// Academorix file contract:
// Purpose: internal, part of this unit.
// Boundary: what internal declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { journeySummary, type JourneySummaryWire } from "./summary";

/*
 * Internal: the Onboarding Summary for spec 042's member payload (`GET /me/config` →
 * `onboarding`). The config service composes it with the caller's user and active tenant; it
 * decides `includeAcademy` from the member's grants (settings.tenant.edit), as it does for the
 * other sections. Not exposed.
 */

interface SummaryRequest {
  tenantId: string;
  userId: string;
  includeAcademy: boolean;
}

export interface InternalOnboardingSummary {
  personal: { status: JourneySummaryWire["status"]; nextStep: string | null };
  academy: { status: JourneySummaryWire["status"]; nextStep: string | null } | null;
}

export const internalOnboardingSummary = api(
  { expose: false, method: "POST", path: "/internal/onboarding/summary" },
  async (req: SummaryRequest): Promise<InternalOnboardingSummary> =>
    guard(async () => {
      const who = { tenantID: req.tenantId, userID: req.userId };
      const personal = await journeySummary(who, "personal");
      const academy = req.includeAcademy ? await journeySummary(who, "academy") : null;
      const pick = (s: JourneySummaryWire) => ({ status: s.status, nextStep: s.nextStep });
      return { personal: pick(personal), academy: academy ? pick(academy) : null };
    }),
);
