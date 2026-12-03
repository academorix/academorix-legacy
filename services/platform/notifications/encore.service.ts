import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/notifications/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("notifications");

/**
 * notifications — turns intents (from events and internal calls) into an inbox row and
 * per-channel deliveries under `shouldDeliver` (preferences, quiet hours, digest, mandatory);
 * the delivery log with retries; email (Resend), push (Expo), SMS (Unifonic / Twilio),
 * WhatsApp (Meta Cloud API) with signed delivery webhooks;
 * announcements with audiences; daily digests.
 */
export default new Service("notifications", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
