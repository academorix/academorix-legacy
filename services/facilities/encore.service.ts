import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * facilities — spaces on top of scheduling's resources: opening hours, pricing, public
 * booking rules, sub-divisions, blackouts / maintenance, and bookings (holds + hires) checked
 * against scheduling's sessions by the same conflict engine.
 */
export default new Service("facilities", { middlewares: [readOnlyGuard] });
