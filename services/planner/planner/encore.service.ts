import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/planner/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("planner");

/**
 * planner — Planner by Academorix: a plan for a new venue or a change to one, kept as a draft
 * with its plot, up to three layout options (A, B, C), the academy's own assumptions and its own
 * evidence of demand. A plan holds places, sizes, assumptions and totals; never a child's name or
 * a family's data. The pure planning engine lives in `@academorix/venue` (planner/); this service
 * stores and guards the plans and answers, on the server only, who may plan (`canPlan`).
 */
export default new Service("planner", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
