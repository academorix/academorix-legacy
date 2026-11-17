import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * competition — competitions (league, cup, gala, tournament), generated fixtures, results
 * validated by the sport's rules, standings with the sport's points and tie-breakers, gala
 * times → personal bests (through development). Our fixtures become schedule match events
 * through the `fixture-changed` event (scheduling owns the event).
 */
export default new Service("competition", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
