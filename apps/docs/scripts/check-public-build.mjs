#!/usr/bin/env node
// Build gate (`pnpm build` runs it after `next build`): the Help Centre output holds none of the internal documents
// (src/internal). Every internal file's path and up to three of its own sentences are searched for in .next (and in
// .open-next when the Cloudflare build made it); one hit fails the build with the document and the output file named.
// scripts/public-build.test.mjs tests the search itself.
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fingerprints, INTERNAL_DIR, publicText, scanOutput } from "./public-build.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDirs = [".next", ".open-next"].map((d) => join(app, d)).filter((d) => existsSync(d));

if (!existsSync(join(app, ".next"))) {
  console.error("check-public-build: no .next folder; run `next build` first");
  process.exit(1);
}
const prints = fingerprints(app, { shared: publicText(app) });
const documents = new Set(prints.map((p) => p.file)).size;
const leaks = scanOutput(outDirs, prints);
if (leaks.length) {
  console.error(
    `check-public-build: ${leaks.length} trace(s) of the internal documents (${INTERNAL_DIR}) in the build output:`,
  );
  for (const l of leaks.slice(0, 50))
    console.error(`  ${l.file} -> ${relative(app, l.output)}  "${l.needle.trim().slice(0, 100)}"`);
  process.exit(1);
}
console.log(
  `check-public-build: ${documents} internal document(s), ${prints.length} fingerprint(s): none in ${outDirs.map((d) => relative(app, d)).join(", ")}`,
);
