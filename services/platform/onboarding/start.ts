// Academorix file contract:
// Purpose: start, part of this unit.
// Boundary: what start declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { isJourneyId, type JourneyId } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { startRun } from "./src/modules/onboarding/services/journey-runs.service";
import type { JourneyRunWire } from "./wire";

/*
 * `POST /onboarding/runs`: start (or return) the caller's run. Written by hand, listed under
 * `handWritten` in service.declaration.ts: the permission for the academy journey is checked
 * INSIDE the replay (after the key, before the connection), and the transaction is wrapped in
 * `retryOnConflict` (two devices starting the same run at once must both get the run, not a
 * unique-violation). The generated wrapper opens the transaction first and has no retry.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

interface StartRequest extends Idem {
  journey: JourneyId;
}

export const startOnboardingRun = api(
  { expose: true, auth: true, method: "POST", path: "/onboarding/runs" },
  async (req: StartRequest): Promise<JourneyRunWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isJourneyId(req.journey))
        throw coded.invalidArgument("onboarding_unknown_journey", "unknown journey");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `startOnboardingRun:${a.userID}`,
          key: req.idempotencyKey,
        },
        () => startRun(a, req.journey),
      );
    }),
);
