import { Subscription } from "encore.dev/pubsub";

import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import { getSettings } from "../functions/usage-policy.function";

/** An academy's settings changed: drop its cached set (the video cap is read from it, ACA-2797). */
export const _settingsCache = new Subscription(settingsChanged, "video-allowance-settings-cache", {
  handler: async (e) => (await getSettings()).invalidate(e.tenantId),
});
