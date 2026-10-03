import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * scheduling — resources, recurring series and sessions (DST-safe), the conflict engine with
 * safety's ratio guard, RSVPs, ICS feeds, free/busy, and the `session-changed` event.
 */
export default new Service("scheduling", { middlewares: [readOnlyGuard] });
