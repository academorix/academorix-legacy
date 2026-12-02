#!/usr/bin/env node
/**
 * Writes the press kit's colour and type sheet, `public/press/academorix-colours-and-type.svg`,
 * from `src/functions/marketing/press-sheet.function.ts` (ACA-2341): every colour, face and the wordmark read from the
 * brand files, never typed.
 *
 *   node --experimental-transform-types scripts/gen-press-sheet.mjs          rewrite the sheet
 *   node --experimental-transform-types scripts/gen-press-sheet.mjs --check  fail when it is stale
 *
 * Run it after a brand colour, a face or the wordmark changes; `scripts/__tests__/press-kit.test.mjs` fails
 * while the file on disk differs from the render.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SHEET = resolve(WEB, "public/press/academorix-colours-and-type.svg");
export const LOGO = resolve(WEB, "public/press/logos/academorix-logo-light.svg");

const { renderPressSheet } = await import("../src/functions/marketing/press-sheet.function.ts");

/** The sheet's text as the brand files give it today. */
export const render = () => renderPressSheet(readFileSync(LOGO, "utf8"));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const next = render();
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(SHEET, "utf8");
    } catch {
      // missing: stale
    }
    if (current !== next) {
      console.error(
        "academorix-colours-and-type.svg is stale: run node scripts/gen-press-sheet.mjs",
      );
      process.exit(1);
    }
  } else {
    writeFileSync(SHEET, next);
    console.log(`wrote ${SHEET}`);
  }
}
