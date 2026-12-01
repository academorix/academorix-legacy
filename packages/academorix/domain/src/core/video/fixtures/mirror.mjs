// Writes result-v1.ts from result-v1.json (the worker's fake pipeline output), so the backend's
// local fake runner and the worker's pytest read the same result. `result-schema.test.ts` fails
// if the two drift. Usage: node packages/academorix/domain/src/core/video/fixtures/mirror.mjs, then
// pnpm exec oxfmt packages/academorix/domain/src/core/video/fixtures/result-v1.ts
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const result = JSON.parse(readFileSync(join(here, "result-v1.json"), "utf8"));
const header = `/**
 * The shared fake result (generated from fixtures/result-v1.json by fixtures/mirror.mjs;
 * \`result-schema.test.ts\` checks the two are equal). Regenerate with \`workers/academorix/vision-worker\`:
 * \`python -I -m worker.main --job src/worker/__tests__/fixtures/job-spec-v1.json --out <this folder>/result-v1.json\`, then
 * \`node packages/academorix/domain/src/core/video/fixtures/mirror.mjs\`. The local fake runner
 * (\`services/academorix/coaching/video-analysis/src/modules/match_analysis/services/runner.service.ts\`) returns it.
 */
import type { VideoResultV1 } from "../result-schema";

export const VIDEO_FAKE_RESULT_V1: VideoResultV1 = `;
writeFileSync(join(here, "result-v1.ts"), `${header}${JSON.stringify(result, null, 2)};\n`);
