import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { noStore } from "./src/modules/settings/services/no-store.service";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("settings");

/**
 * settings — the settings framework's store (spec 049): Setting Values per scope (platform,
 * academy, scope node, user), Effective Sets with inheritance, enforced locks and
 * stricter-only clamps, versioned and audited writes, `settings-changed` events, and
 * write-only tenant secrets. Keys are declared in each service's `settings.ts`; this service
 * holds values, never UI.
 */
export default new Service("settings", {
  middlewares: [principalGuard, readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard, noStore],
});
