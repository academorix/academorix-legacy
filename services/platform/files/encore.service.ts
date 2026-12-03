import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/files/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("files");

/**
 * files — uploads and downloads for the care services through a private Encore object-storage
 * bucket: signed upload URLs after a type / size check, a completion step that verifies the
 * object, a virus scan (`scan.ts`: local EICAR check, GuardDuty Malware Protection for S3 in the cloud; infected or unscannable files are quarantined) and signed download URLs for the uploader
 * and the readers the owning service granted. Nothing is public except an academy's clean, attached
 * logo, copied to the `brand-assets` bucket for emails and signed-out screens.
 */
export default new Service("files", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
