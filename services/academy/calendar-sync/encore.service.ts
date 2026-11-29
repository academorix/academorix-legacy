import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./src/modules/calendar_sync/functions/support-recorder";
import { registerEdgeProof } from "../../lib/rate-limit";
import { readAppSecret } from "../../lib/secrets";
import { principalGuard } from "../../lib/principal-guard";

/*
 * Proof for the client IP our own Workers forward (`lib/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));

/**
 * calendar-sync — staff members' Google / Microsoft calendars: OAuth per user (PKCE, tokens
 * sealed at rest), push channels / Graph subscriptions with incremental sync tokens (renewed by
 * a cron), free/busy only (times, never titles) fed to scheduling, and our sessions written into
 * the coach's calendar. ICS feeds stay in scheduling.
 */
export default new Service("calendar-sync", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
