// Academorix file contract:
// Purpose: support recorder, part of this unit.
// Boundary: what support-recorder declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { support } from "~encore/clients";

import type { ImpersonationRecorder } from "../../lib/impersonation";

/**
 * Records every request this service serves inside an Impersonation Session (spec 046) through
 * the Support Service — mounted by `impersonationGuard` in encore.service.ts. Lives in this
 * service's own file so Encore attributes the calls to this service (see lib/impersonation.ts).
 */
export const supportRecorder: ImpersonationRecorder = {
  begin: (route) => support.beginImpersonatedRequest(route),
  end: (req) => support.endImpersonatedRequest(req),
};
