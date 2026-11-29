import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  readOnlyGuard,
} from "../../lib/read-only";
import { supportRecorder } from "./src/modules/messaging/functions/support-recorder";
import { principalGuard } from "../../lib/principal-guard";

/**
 * messaging — threads between staff and families under the safeguarding rules (guardian copied
 * on staff ↔ minor threads, no family ↔ family threads, staff can't delete, 7y / 2y retention
 * with a daily purge), team broadcasts with private replies, read receipts, attachments through
 * the files service, and "report message" → a safety concern for the DSL rota.
 */
export default new Service("messaging", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
