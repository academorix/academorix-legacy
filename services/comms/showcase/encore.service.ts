import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "../../platform/service-kit/impersonation";
import { principalGuard } from "../../platform/service-kit/principal-guard";
import {
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  readOnlyGuard,
} from "../../platform/service-kit/read-only";
import { supportRecorder } from "./src/modules/showcase/functions/support-recorder";

assertSelfhostBoot("showcase");

/**
 * showcase (spec 059) — the academy's studio: pieces (collages, photo sets and clips) made only
 * from photos the media library holds with consent, a render queue on our own workers in the
 * academy's data region, outputs kept private (signed links only, never public, never a social
 * channel), publishing to the academy community through its own gates, and a take-down that
 * reaches every rendered output within 5 minutes. Behind the `showcase` module flag (off in
 * production until the video renderer is wired and the Showcase DPIA addendum is signed).
 */
export default new Service("showcase", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
