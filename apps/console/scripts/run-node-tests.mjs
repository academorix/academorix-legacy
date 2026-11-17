#!/usr/bin/env node
/*
 * `pnpm --filter @academorix/console test`: every `scripts/*.test.mjs` and every `.test.ts` under `src`
 * (the model tests beside their components; all on `node:test`) under `node --test`, with
 * the repo's TypeScript resolver and `--experimental-transform-types` (some sources use TypeScript-
 * only syntax, such as parameter properties, which plain type stripping refuses). That flag exists on
 * the repo's pinned Node (24, `mise.toml`); a newer Node that dropped it (26) re-runs the tests on the
 * pinned one through `mise exec`, and says so. Extra arguments replace the file list.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const flags = [
  "--experimental-transform-types",
  "--no-warnings",
  "--import",
  "../../tools/scripts/ts-resolve.mjs",
];
const pinned = process.allowedNodeEnvironmentFlags.has("--experimental-transform-types");
const asked = process.argv.slice(2);
/** Every `.test.ts` and `.test.tsx` under `dir`, as paths relative to the package. */
const srcTests = (dir) =>
  readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? srcTests(join(dir, e.name))
      : /\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const files = asked.length
  ? asked
  : [
      ...readdirSync(new URL(".", import.meta.url))
        .filter((f) => f.endsWith(".test.mjs"))
        .sort()
        .map((f) => `scripts/${f}`),
      ...srcTests("src").sort(),
    ];
const [cmd, args] = pinned
  ? [process.execPath, [...flags, "--test", ...files]]
  : ["mise", ["exec", "--", "node", ...flags, "--test", ...files]];
if (!pinned)
  console.warn(`Node ${process.version} has no type transform: running the tests on mise's Node.`);
const r = spawnSync(cmd, args, { stdio: "inherit" });
if (r.error) {
  console.error(`Run the console tests on Node 24 (mise.toml): ${r.error.message}`);
  process.exit(1);
}
process.exit(r.status ?? 1);
