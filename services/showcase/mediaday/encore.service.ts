import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/mediaday/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("mediaday");

/**
 * mediaday — AI studio portraits of athletes (Media day, ACA-1068 row MD-1): the portrait job, a
 * provider interface with a local fake only, and the private file slots. Server only for now,
 * behind the `mediaday` module flag (off for the pilot) until its privacy assessment is signed.
 */
export default new Service("mediaday", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
