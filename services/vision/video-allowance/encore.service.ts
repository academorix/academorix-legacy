import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { principalGuard } from "#lib/principal-guard";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";

import { supportRecorder } from "./src/modules/video_allowance/functions/support-recorder.function";

assertSelfhostBoot("video-allowance");

/**
 * video-allowance (ACA-2796) — the Video Analytics packs an academy bought (`video_top_ups`) and
 * which pack paid which video job (`video_top_up_spends`), carved out of `platform/tenancy`.
 * Internal only: the AI video pool spends and refunds here, tenancy's billing grants a paid pack
 * here and reads the balance for `GET /tenancy/billing`. The tenant comes from AuthData only.
 *
 * Behind `carve.video_allowance.enabled` (off everywhere; global): off → every endpoint answers
 * `failed_precondition` (`video_allowance_carve_off`) and tenancy keeps serving from its own
 * tables. On → the first call for an academy copies its rows from tenancy once (ids kept), then
 * this service owns them; tenancy's old internal names forward here for one release.
 */
export default new Service("video-allowance", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
