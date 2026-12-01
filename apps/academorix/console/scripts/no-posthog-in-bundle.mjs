#!/usr/bin/env node
/*
 * Console bundle diet cut 5 (ACA-2643): no console bundle holds PostHog code. After a member
 * allows analytics, the adapter loads PostHog's pinned, integrity-checked build from PostHog's
 * asset host (`src/lib/posthog-sdk.ts`). Chained onto `pnpm --filter @academorix/console build`
 * after `vite build`: every text file in `dist` is scanned for the markers in `build/posthog.ts`,
 * and no source map may list a PostHog package. Web and desktop builds alike.
 *
 *   node scripts/no-posthog-in-bundle.mjs [--dist <dir>]
 *
 * Exit 0 clean, 1 on a marker, 2 when `dist` is missing.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { posthogLeaks } from "../src/build/posthog.ts";
import { readDist } from "./no-dev-tools-in-prod.mjs";

/** 0 clean, 1 leaked, 2 missing `dist`; `log` receives the report lines. */
export function checkPostHogDist(dist, log = console.error) {
  if (!existsSync(dist)) {
    log(`no-posthog-in-bundle: ${dist} does not exist (run the build first).`);
    return 2;
  }
  const leaks = posthogLeaks(readDist(dist));
  for (const l of leaks) log(`  ✗ ${l.path}: "${l.marker}"`);
  if (leaks.length) {
    log(
      "no-posthog-in-bundle: the console bundle holds PostHog code (see above). The SDK loads " +
        "after consent from PostHog's asset host (src/lib/posthog-sdk.ts), never from the bundle.",
    );
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { dist: { type: "string" } }, strict: true });
  const dist = values.dist ?? fileURLToPath(new URL("../dist", import.meta.url));
  process.exit(checkPostHogDist(dist));
}
