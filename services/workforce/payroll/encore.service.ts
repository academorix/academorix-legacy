import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { principalGuard } from "#lib/principal-guard";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";

import { supportRecorder } from "./src/modules/payroll/functions/support-recorder.function";

assertSelfhostBoot("payroll");

/**
 * payroll (ACA-2800) — pay profiles (bank details and the MOL number are PII), the payroll
 * preview, pay runs (delivered sessions → payslips, four-eyes approval, the bank CSV / UAE WPS
 * exports, the ledger accrual and payment postings) and a member's pay for the staff file,
 * carved out of `services/pay/finance`. Internal only (`/internal/payroll/*`): finance keeps the
 * public `/finance/…` paths and forwards here for one release. The tenant and the caller come
 * from AuthData only.
 *
 * Behind `carve.payroll.enabled` (off everywhere; global): off → every endpoint answers
 * `failed_precondition` (`payroll_carve_off`) and finance keeps serving from its own tables.
 * On → the first call for an academy copies its pay profiles and runs from finance once (ids
 * kept), then this service owns them; finance's public endpoints forward here, each use logged as
 * deprecated.
 */
export default new Service("payroll", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
