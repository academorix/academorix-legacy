import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { principalGuard } from "../../lib/principal-guard";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * trinkets: a small fixture service: things an academy keeps in a drawer.
 * The codemod's tests convert it.
 */
export default new Service("trinkets", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
