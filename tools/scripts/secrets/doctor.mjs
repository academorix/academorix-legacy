#!/usr/bin/env node
// Secrets doctor — NAMES only, never values.
//
//   node tools/scripts/secrets/doctor.mjs
//     Drift check (safe for agents and CI): every secret("…") declared in services/ must be
//     listed in SECRETS-NEEDED.txt, and every backend name listed there must still be declared.
//
//   node tools/scripts/secrets/doctor.mjs --vault dev
//     Also asks Infisical whether each backend name has a value in that environment
//     (a human runs this; the value is read into memory only to test that it is non-empty).
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "encore.gen" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

const declared = new Set();
for (const file of walk(join(root, "services"))) {
  for (const match of readFileSync(file, "utf8").matchAll(/secret\("([A-Za-z0-9_]+)"\)/g)) {
    declared.add(match[1]);
  }
}

const listing = readFileSync(join(root, "SECRETS-NEEDED.txt"), "utf8");
const backendSection =
  listing.split(/^FOLDER: \/services\/backend/m)[1]?.split(/^FOLDER: /m)[0] ?? "";
const listed = new Set(
  [...backendSection.matchAll(/^\d+\s+([A-Za-z][A-Za-z0-9_]+)\s/gm)].map((m) => m[1]),
);

let problems = 0;
for (const name of declared) {
  if (!listed.has(name)) {
    console.log(`declared in code, missing from SECRETS-NEEDED.txt:  ${name}`);
    problems++;
  }
}
for (const name of listed) {
  if (!declared.has(name)) {
    console.log(`listed in SECRETS-NEEDED.txt, no longer declared:   ${name}`);
    problems++;
  }
}
console.log(`${declared.size} backend secrets declared; drift: ${problems}`);

const vaultIndex = process.argv.indexOf("--vault");
if (vaultIndex > -1) {
  const env = process.argv[vaultIndex + 1] ?? "dev";
  let missing = 0;
  for (const name of [...declared].sort()) {
    let present = false;
    try {
      const value = execFileSync(
        "infisical",
        ["secrets", "get", name, `--env=${env}`, "--path=/services/backend", "--plain", "--silent"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      );
      present = value.trim().length > 0;
    } catch {}
    if (!present) missing++;
    console.log(`${present ? "ok      " : "MISSING "} ${name}`);
  }
  console.log(`Infisical ${env}: ${declared.size - missing}/${declared.size} present`);
}

process.exit(problems ? 1 : 0);
