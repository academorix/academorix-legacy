import { Service } from "encore.dev/service";

import { assertSelfhostBoot } from "#lib/selfhost-boot";

import { impersonationGuard } from "#lib/impersonation";
import { readOnlyAuthExposed, readOnlyAuthInternal, readOnlyGuard } from "#lib/read-only";
import { supportRecorder } from "./src/modules/video_analysis/functions/support-recorder.function";
import { principalGuard } from "#lib/principal-guard";

assertSelfhostBoot("video-analysis");

/**
 * video-analysis (phase 5a, ADR 0041) — recorded matches under analysis: the coach's signed
 * private upload (a `match_video` file slot), the per-match job run through the runner seam
 * (`runner.ts`: the local fake is the only runner before the video DPIA is signed), tracked
 * identities a coach confirms (shirt number, never a face), events and per-player metrics with
 * their confidence, and the coach's approval that sends confident numbers of video-consented
 * athletes to development. Every endpoint is behind `video.analysis` (off everywhere).
 */
export default new Service("video-analysis", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    impersonationGuard(supportRecorder),
  ],
});
