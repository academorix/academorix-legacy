import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * studio — Coach Studio: tactics boards (versioned board schema), drills (own / academy /
 * template), session plans and match-day lineups. The Agenda (scheduling) owns when / where /
 * who; Studio owns what happens inside. The one link is attaching a plan / lineup to a session.
 */
export default new Service("studio", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
