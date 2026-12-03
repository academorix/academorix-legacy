import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/finance/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("finance");

/**
 * finance — expenses (four eyes, VAT reclaim), vendors and categories, pay profiles, pay runs
 * (delivered sessions → payslips), bank CSV / UAE WPS exports, and the P&L read from the one
 * ledger (commerce). Money postings go to commerce's ledger through its internal postLedger.
 */
export default new Service("finance", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
