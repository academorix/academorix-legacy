#!/usr/bin/env node
/*
 * Language readiness (ACA-2331): `node scripts/readiness.mjs [--state DIR] [--strict]`.
 * Reads the tracker (default /work/state/i18n-tracker) and readiness.config.json and prints, per language, how many
 * keys are approved and which gates (all approved, reader named, RTL checked, fonts checked) are still open.
 * --strict exits 1 when a language that is not on the Beta list is not ready (the badge may not go early).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { badgeViolations, readiness } from "../src/core/check/readiness.ts";
import { readCatalogue } from "./catalogue-parts.mjs";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const i = args.indexOf("--state");
const state = i === -1 ? "/work/state/i18n-tracker" : args[i + 1];
const strict = args.includes("--strict");
const config = JSON.parse(readFileSync(join(pkg, "readiness.config.json"), "utf8"));
// English's keys: its main file and its parts (scripts/catalogue-parts.mjs).
const sourceKeys = Object.keys(readCatalogue(pkg, "en")).length;
const langs = ["ar", ...config.beta.filter((l) => l !== "ar")];

const results = langs.map((lang) => {
  const p = join(state, `${lang}.jsonl`);
  const rows = existsSync(p)
    ? readFileSync(p, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
  return readiness(lang, rows, sourceKeys, config);
});
for (const r of results) {
  const open = Object.entries(r.gates)
    .filter(([, ok]) => !ok)
    .map(([g]) => g);
  console.log(
    `${r.lang.padEnd(8)} ${String(r.approved).padStart(6)}/${sourceKeys} approved  ${r.beta ? "Beta " : "      "} ${r.ready ? "READY" : `open: ${open.join(", ")}`}`,
  );
}
for (const s of config.rtlSweepNext ?? [])
  console.log(`next RTL visual sweep: ${s.lang} (added ${s.added}): ${s.note}`);
const bad = badgeViolations(results);
if (bad.length) console.error(`not on the Beta list but not ready: ${bad.join(", ")}`);
process.exit(strict && bad.length ? 1 : 0);
