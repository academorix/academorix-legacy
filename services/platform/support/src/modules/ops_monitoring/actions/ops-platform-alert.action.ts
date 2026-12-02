// Academorix file contract:
// Purpose: The internal endpoint other services call to raise a platform-level Ops alert (tied to no academy).
// Boundary: what ops-platform-alert.action declares and nothing the rest of the ops_monitoring module owns.
// Runtime: node
// Governing contract: Linear ACA-3115 (ACA-3101 follow-up); apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/**
 * Platform-level Ops alerts (ACA-3115). Most Ops alerts ride the audit stream, which seals every
 * event onto one academy's chain; a fact tied to no academy (the safeguarding no-lead reminder run
 * could not even list academies) has no chain to land on. A service calls `opsPlatformAlert` instead:
 * a catalogued action, the check id, the error class and the time. It posts one line to the
 * action's Ops channel (ops-slack.service.ts `opsPlatformMessage`); never an academy, a person or an
 * error message. Throttling is the caller's (the no-lead run: at most once per hour).
 */
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import {
  opsPlatformMessage,
  postOpsSlack,
  type OpsPlatformAlertAction,
} from "../services/ops-slack.service";

/** The request: written out (Encore reads it statically). */
export interface OpsPlatformAlertRequest {
  /** The catalogued platform-level action. */
  action: OpsPlatformAlertAction;
  /** The job or check that failed (a fixed id, e.g. `safety-no-lead-reminder`). */
  check: string;
  /** The error's class name, never its message. */
  errorClass: string;
  /** When the run happened (ISO). */
  at: string;
}

/** Whether the alert was routed (false: not a routed action). A missing webhook still answers true. */
export interface OpsPlatformAlertResponse {
  routed: boolean;
}

export const opsPlatformAlert = api(
  { expose: false, method: "POST", path: "/internal/support/ops/platform-alert" },
  async (req: OpsPlatformAlertRequest): Promise<OpsPlatformAlertResponse> =>
    guard(async () => {
      const msg = opsPlatformMessage(req, appMeta().environment.name);
      if (!msg) return { routed: false };
      await postOpsSlack(msg, req.action);
      return { routed: true };
    }),
);
