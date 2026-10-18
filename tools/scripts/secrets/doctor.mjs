#!/usr/bin/env node
// Secrets doctor — NAMES only, never values.
//
//   node tools/scripts/secrets/doctor.mjs
//     Lists every application secret declared with secret("…") under services/, with the files
//     that declare it. It reads source code only: no vault, no Encore store, no .env.
//
//   node tools/scripts/secrets/doctor.mjs --type development [--env staging]
//     Also runs `encore secret list` (names and which environments have a value — never the
//     values) and reports declared secrets that have no value for that environment type (or the
//     named environment's override), plus stored names no code declares. Exit 1 when any is missing.
//
// Values are set by a human (`encore secret set --type <env> NAME`); Worker secrets are named in
// each app's wrangler.jsonc comments and set with `wrangler secret put`.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = ["production", "development", "local", "preview"];

/**
 * Parse `encore secret list`'s table: header `Secret Key  Production  Development  Local  Preview
 * Specific Envs`, then one row per name with a set / unset mark per type and, last, any
 * environment-specific overrides. Returns name → { types: Set, envs: Set }.
 */
export function parseSecretList(text) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const head = lines.findIndex((l) => /^secret key\b/i.test(l));
  if (head < 0)
    throw new Error("unrecognised `encore secret list` output (no 'Secret Key' header)");
  const out = new Map();
  for (const line of lines.slice(head + 1)) {
    const [name, ...cells] = line.split(/\s+/);
    if (!name || !/^[A-Za-z0-9_]+$/.test(name)) continue;
    const types = new Set(TYPES.filter((_, i) => isSet(cells[i])));
    const envs = new Set(
      cells
        .slice(TYPES.length)
        .join(" ")
        .split(/[\s,]+/)
        .filter(Boolean),
    );
    out.set(name, { types, envs });
  }
  return out;
}

const isSet = (cell = "") => /^(✓|✔|✅|yes|y|true|set)$/i.test(cell);

/** Declared names with no value for `type` (or the `env` override), and stored names nobody declares. */
export function compareSecrets(declaredNames, stored, { type, env }) {
  const missing = [...declaredNames]
    .filter((n) => {
      const s = stored.get(n);
      return !s || !(s.types.has(type) || (env && s.envs.has(env)));
    })
    .sort();
  const undeclared = [...stored.keys()].filter((n) => !declaredNames.has(n)).sort();
  return { missing, undeclared };
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "encore.gen" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (path.endsWith(".ts") && !path.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();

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

  const type = arg("--type");
  if (!type) return;
  if (!TYPES.includes(type)) throw new Error(`--type must be one of ${TYPES.join(", ")}`);
  const env = arg("--env");
  // `encore secret list` prints names and set/unset marks only; never `encore secret get`.
  const listed = execFileSync("encore", ["secret", "list"], {
    cwd: join(root, "services"),
    encoding: "utf8",
  });
  const { missing, undeclared } = compareSecrets(
    new Set(declared.keys()),
    parseSecretList(listed),
    {
      type,
      env,
    },
  );
  const where = env ? `${type} (or env ${env})` : type;
  for (const n of missing) console.log(`MISSING  ${n} has no value for ${where}`);
  for (const n of undeclared) console.log(`UNUSED   ${n} is stored but no service declares it`);
  console.log(`${missing.length} missing, ${undeclared.length} unused for ${where}`);
  if (missing.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
