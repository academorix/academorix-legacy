import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * calendar-sync — staff members' Google / Microsoft calendars: OAuth per user (PKCE, tokens
 * sealed at rest), push channels / Graph subscriptions with incremental sync tokens (renewed by
 * a cron), free/busy only (times, never titles) fed to scheduling, and our sessions written into
 * the coach's calendar. ICS feeds stay in scheduling.
 */
export default new Service("calendar-sync", {
  middlewares: [
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
