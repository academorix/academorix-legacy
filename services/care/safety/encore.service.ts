import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  readOnlyGuard,
} from "#lib/read-only";
import { supportRecorder } from "./src/modules/safety/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("safety");

/**
 * safety — Guardian safety & compliance (M11 special category):
 *   - Pickup authorisations + one-time codes (HMAC, single-use, expiry)
 *   - Safeguarding cases (restricted RLS — DSL rota only; the raiser can't read back)
 *   - Staff credentials with expiry tracking
 *   - Ratio rules integrated with scheduling
 *   - Emergency broadcast + roll-call
 *   - Access log for all medical reads (logged but hidden from family view)
 *   - Incident / injury reports and return-to-play protocol
 *
 * Every medical read is logged, never cached on clients (gcTime: 0), and shown in the family
 * access log (minus safeguarding reads). Owner / admin never read safeguarding cases (tested).
 */
export default new Service("safety", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
