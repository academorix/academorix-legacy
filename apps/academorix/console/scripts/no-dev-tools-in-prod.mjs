#!/usr/bin/env node
/*
 * R1-07: a production console bundle holds no Dev tools. Chained onto `pnpm --filter
 * @academorix/console build` after `vite build`: when the build's app env is production
 * (`VITE_APP_ENV=production`, as `build:prod`, the production deploy and the desktop release set it),
 * every text file in `dist` is scanned for the drawer's markers (`src/build/dev-tools.plugin.ts`: its module and
 * test ids, its `console.dev.*` keys, its subtitle in en / ar / ru), and no source map may list
 * the drawer's own source. A development, staging or
 * preview build carries Dev tools on purpose and is not scanned.
 *
 *   node scripts/no-dev-tools-in-prod.mjs [--dist <dir>] [--env <app env>]
 *
 * Exit 0 clean (or not a production build), 1 on a marker, 2 when `dist` is missing.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { devToolsBuild, devToolsLeaks } from "../src/build/dev-tools.plugin.ts";

const TEXT = /\.(m?js|css|html|json|webmanifest|txt|map)$/i;

/** Every text file under `dir`, with its path relative to it. */
export function readDist(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (TEXT.test(e.name))
        out.push({ path: relative(dir, p), text: readFileSync(p, "utf8") });
    }
  };
  walk(dir);
  return out;
}

/** 0 clean or not production, 1 leaked, 2 missing `dist`; `log` receives the report lines. */
export function checkDist(dist, appEnv, log = console.error) {
  if (devToolsBuild(appEnv)) return 0;
  if (!existsSync(dist)) {
    log(`no-dev-tools-in-prod: ${dist} does not exist (run the build first).`);
    return 2;
  }
  const leaks = devToolsLeaks(readDist(dist));
  for (const l of leaks) log(`  ✗ ${l.path}: "${l.marker}"`);
  if (leaks.length) {
    log("no-dev-tools-in-prod: the production bundle holds Dev tools (see above).");
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { dist: { type: "string" }, env: { type: "string" } },
    strict: true,
  });
  const dist = values.dist ?? fileURLToPath(new URL("../dist", import.meta.url));
  process.exit(checkDist(dist, values.env ?? process.env.VITE_APP_ENV));
}
