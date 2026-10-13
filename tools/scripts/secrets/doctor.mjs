#!/usr/bin/env node
// Secrets doctor — NAMES only, never values.
//
//   node tools/scripts/secrets/doctor.mjs
//     Lists every application secret declared with secret("…") under services/, with the files
//     that declare it. It reads source code only: no vault, no Encore store, no .env.
//     Values are set by a human (`encore secret set --type <env> NAME`); Worker secrets are
//     named in each app's wrangler.jsonc comments and set with `wrangler secret put`.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "encore.gen" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (path.endsWith(".ts") && !path.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

/** name → files that declare it */
const declared = new Map();
for (const file of walk(join(root, "services"))) {
  for (const match of readFileSync(file, "utf8").matchAll(
    /\bsecret\(\s*["']([A-Za-z0-9_]+)["']\s*\)/g,
  )) {
    const files = declared.get(match[1]) ?? new Set();
    files.add(relative(root, file));
    declared.set(match[1], files);
  }
}

for (const name of [...declared.keys()].sort()) {
  console.log(`${name.padEnd(36)} ${[...declared.get(name)].sort().join(", ")}`);
}
console.log(`${declared.size} application secrets declared in services/ (names only)`);
