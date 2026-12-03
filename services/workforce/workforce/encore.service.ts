import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/workforce/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("workforce");

/**
 * workforce — the duty rota (shifts and who is on them), shift swaps and cover offers, staff
 * availability and leave with entitlement balances, and clock-in / clock-out with a place check
 * (design: WORKFORCE-END-TO-END.md W1 to W4 and W6, PRESENCE-AND-PROOF.md section 3). Server only
 * for now, behind the `workforce` module flag.
 */
export default new Service("workforce", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
