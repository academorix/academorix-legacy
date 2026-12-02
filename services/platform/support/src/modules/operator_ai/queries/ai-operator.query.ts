// Academorix file contract:
// Purpose: Operator reads of Academorix AI spend and feedback counts, served here for the operator app.
// Boundary: what ai-operator.query declares and nothing the rest of the operator_ai module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { api } from "encore.dev/api";
import { ai, assistant } from "~encore/clients";

import type { OperatorFeedbackWire } from "../../../../../../academorix/assistant/src/modules/drafts/functions/operator-feedback-wire.function";
import { guard } from "#lib/errors";
import type { AiSpendWire } from "../../../../../ai/src/modules/credits/functions/credits-wire.function";
import { operatorFor } from "../../support/actions/operator-console.action";

/*
 * The operator app's Academorix AI views (plan ai-full-scope §11, ADR 0038; runbook
 * apps/academorix/docs/src/internal/runbooks/ai-operator.md). Served here because a tenant-data service answers an operator
 * `not_found` outside a support session (impersonationGuard, spec 046 criterion 3.5); the owning
 * services' internal endpoints re-check the roster flag and the second factor.
 *
 *   GET /support/operator/ai/spend      credits + provider cost per academy per month (ai)
 *   GET /support/operator/ai/feedback   thumbs and reasons per capability / model / price version
 *                                       (assistant), counts only, never text
 */

export const operatorAiSpend = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/ai/spend" },
  async (req: { months?: number }): Promise<AiSpendWire> =>
    guard(async () => {
      await operatorFor(false);
      return ai.aiOperatorSpend(req.months !== undefined ? { months: req.months } : {});
    }),
);

export const operatorAiFeedback = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/ai/feedback",
  },
  async (req: { days?: number }): Promise<OperatorFeedbackWire> =>
    guard(async () => {
      await operatorFor(false);
      return assistant.operatorFeedback(req.days !== undefined ? { days: req.days } : {});
    }),
);
