import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  readOnlyGuard,
} from "#lib/read-only";
import { supportRecorder } from "./src/modules/medical/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("medical");

/**
 * medical — special-category data in its own database: the medical card, the profile extension
 * (immunisations, emergency plan), clinical notes (medical staff only, behind a restrictive RLS
 * policy), clearances and injuries. Guardians and medical staff read the full profile, an on-duty
 * coach the emergency subset inside the session window, status holders only the status words.
 * Every read is audited (`record.viewed`) and reaches the family's access log (via
 * `medical-accessed`); status changes publish `medical-status-changed`.
 */
export default new Service("medical", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
