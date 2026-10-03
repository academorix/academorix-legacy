import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * notifications — turns intents (from events and internal calls) into an inbox row and
 * per-channel deliveries under `shouldDeliver` (preferences, quiet hours, digest, mandatory);
 * the delivery log with retries; email (Resend), push (Expo), SMS / WhatsApp stubs;
 * announcements with audiences; daily digests.
 */
export default new Service("notifications", { middlewares: [readOnlyGuard] });
