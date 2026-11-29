/**
 * Writes src/core/notice.generated.ts from the brand artwork and the catalogues.
 *
 *   pnpm --filter @academorix/console-notice gen          write it
 *   pnpm --filter @academorix/console-notice gen:check    fail when the committed file differs
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { readCommitted, readInputs, ROOT } from "./inputs.ts";
import { render, SOURCES } from "./render.ts";

const expected = render(readInputs());
if (process.argv.includes("--check")) {
  if (readCommitted() !== expected) {
    console.error(
      `${SOURCES.output} is out of date: run \`pnpm --filter @academorix/console-notice gen\`.`,
    );
    process.exit(1);
  }
  console.warn(`${SOURCES.output} matches the generator.`);
} else {
  writeFileSync(join(ROOT, SOURCES.output), expected);
  console.warn(`wrote ${SOURCES.output}`);
}
