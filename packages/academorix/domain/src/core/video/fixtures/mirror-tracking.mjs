// Writes tracking-result-v1.ts from tracking-result-v1-home.json and tracking-result-v1-away.json
// (the worker's recompute over the fake pipeline's tracking file, ADR 0080), so the service's fake
// path and the worker's pytest read the same results. `tracking.test.ts` fails if they drift.
// Usage: node packages/academorix/domain/src/core/video/fixtures/mirror-tracking.mjs, then
// pnpm exec oxfmt packages/academorix/domain/src/core/video/fixtures/tracking-result-v1.ts
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (side) =>
  JSON.parse(readFileSync(join(here, `tracking-result-v1-${side}.json`), "utf8"));
const header = `/**
 * The shared fake tracking results (generated from fixtures/tracking-result-v1-home.json and
 * -away.json by fixtures/mirror-tracking.mjs; \`tracking.test.ts\` checks they are equal). Regenerate
 * with \`workers/vision/video-analysis\`: \`python -m worker.tracking.fixture --out-dir <this folder>\`, then
 * \`node packages/academorix/domain/src/core/video/fixtures/mirror-tracking.mjs\`. The service's fake path
 * (\`services/vision/video-analysis/src/modules/video_analysis/functions/tracking-jobs.ts\`) loads the one for the match's side.
 */
import type { VideoTrackingResultV1 } from "../tracking";

export const VIDEO_FAKE_TRACKING_RESULT_V1: {
  home: VideoTrackingResultV1;
  away: VideoTrackingResultV1;
} = `;
writeFileSync(
  join(here, "tracking-result-v1.ts"),
  `${header}${JSON.stringify({ home: read("home"), away: read("away") }, null, 2)};\n`,
);
