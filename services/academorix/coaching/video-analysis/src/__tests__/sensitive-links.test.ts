// Academorix file contract:
// Purpose: pins that every endpoint whose response carries a signed link to a child's video is `sensitive: true`, so request traces never keep the link.
// Boundary: a source check only; no service is started.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const services = join(__dirname, "../../../../..");

/** [file, the endpoint's path] for every endpoint that answers with a signed upload or download link. */
const LINK_ENDPOINTS: [file: string, path: string][] = [
  [
    "vision/video-analysis/src/modules/match_analysis/actions/api.action.ts",
    "/video/matches/:id/upload",
  ],
  [
    "vision/video-analysis/src/modules/skills_challenges/actions/skills-api.action.ts",
    "/video/skills/attempts/:id/upload",
  ],
  [
    "vision/video-analysis/src/modules/trial_day/actions/trial-day-api.action.ts",
    "/video/trials/sessions/:id/upload",
  ],
  [
    "vision/video-analysis/src/modules/highlights/actions/highlights-api.action.ts",
    "/video/highlights/:id/play",
  ],
  [
    "vision/video-analysis/src/modules/trial_day/actions/trial-day-api.action.ts",
    "/video/trials/clips/:id/play",
  ],
  ["platform/files/src/modules/files/actions/api.action.ts", "/internal/files/owned-url"],
  ["platform/files/src/modules/files/actions/api.action.ts", "/internal/files/owned-urls"],
  [
    "platform/files/src/modules/video/actions/video-upload.action.ts",
    "/internal/files/video-uploads",
  ],
  [
    "platform/files/src/modules/video/actions/video-upload.action.ts",
    "/internal/files/video-uploads/resign",
  ],
  ["platform/files/src/modules/video/actions/skill-clip.action.ts", "/internal/files/skill-clips"],
  [
    "platform/files/src/modules/video/actions/video-job-files.action.ts",
    "/internal/files/video-jobs/input",
  ],
  [
    "platform/files/src/modules/video/actions/video-job-files.action.ts",
    "/internal/files/video-jobs/outputs",
  ],
];

/** The options object of the `api(…)` call whose path is exactly `path`. */
function optionsOf(source: string, path: string): string {
  const at = source.indexOf(`path: "${path}"`);
  if (at < 0) throw new Error(`endpoint not found: ${path}`);
  const open = source.lastIndexOf("{", at);
  const close = source.indexOf("}", at);
  return source.slice(open, close + 1);
}

describe("endpoints that return a signed link to a child's video are sensitive", () => {
  for (const [file, path] of LINK_ENDPOINTS)
    it(`${file} ${path}`, () => {
      expect(optionsOf(readFileSync(join(services, file), "utf8"), path)).toContain(
        "sensitive: true",
      );
    });
});
