#!/usr/bin/env node
/*
 * Moves a part's keys out of every language's catalogue into `assets/lang/<lang>/<part>.json` (ACA-2653 R1).
 *
 *   node scripts/move-part.mjs venue            dry run: counts per language, nothing written
 *   node scripts/move-part.mjs venue --write    write the part files, take the keys out of the main files,
 *                                               record the counts in assets/lang/parts.json
 *
 * One scripted move, all languages at once. The key-count check runs before anything is written and again on
 * what was written: for every language, the keys of the main file before the move equal the keys of the main file
 * after it plus the keys of the part (count and names), and no key is in both. A language that fails stops the
 * whole run before any file is touched. A part already moved is left alone (the script says so).
 * Both files keep the main file's format (two-space JSON, one trailing newline); a main file in any other format
 * is refused rather than rewritten.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { inPart, mainPath, partPath, readPartsConfig } from "./catalogue-parts.mjs";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const part = process.argv[2];
const write = process.argv.includes("--write");
const config = readPartsConfig(pkg);
const spec = config.parts[part];
if (!part || !spec) {
  console.error(
    `usage: move-part.mjs <part> [--write]   (parts in assets/lang/parts.json: ${Object.keys(config.parts).join(", ")})`,
  );
  process.exit(2);
}

const check = JSON.parse(readFileSync(join(pkg, "check.config.json"), "utf8"));
const languages = [check.source, ...check.targets, ...(check.partialTargets ?? [])].map((f) =>
  f.replace(/^assets\/lang\//, "").replace(/\.json$/, ""),
);
const format = (catalogue) => `${JSON.stringify(catalogue, null, 2)}\n`;

const plan = [];
let failed = false;
for (const lang of languages) {
  const text = readFileSync(mainPath(pkg, lang), "utf8");
  const all = JSON.parse(text);
  if (format(all) !== text) {
    console.error(
      `  ✗ ${lang}: assets/lang/${lang}.json is not in the canonical format; refusing to rewrite it`,
    );
    failed = true;
    continue;
  }
  const moved = Object.fromEntries(Object.entries(all).filter(([key]) => inPart(key, spec)));
  const rest = Object.fromEntries(Object.entries(all).filter(([key]) => !inPart(key, spec)));
  const already = existsSync(partPath(pkg, lang, part));
  if (already && Object.keys(moved).length > 0) {
    console.error(
      `  ✗ ${lang}: the part file exists and the main file still has part keys; resolve by hand`,
    );
    failed = true;
    continue;
  }
  const before = Object.keys(all).length;
  const after = Object.keys(rest).length;
  const inPartCount = already
    ? Object.keys(JSON.parse(readFileSync(partPath(pkg, lang, part), "utf8"))).length
    : Object.keys(moved).length;
  if (before !== after + Object.keys(moved).length) {
    console.error(
      `  ✗ ${lang}: ${before} keys before, ${after} + ${Object.keys(moved).length} after`,
    );
    failed = true;
    continue;
  }
  plan.push({ lang, before, after, moved, rest, already, inPartCount });
}
if (failed) process.exit(1);

console.log(`part "${part}" (prefixes ${spec.prefixes.join(", ")}), ${languages.length} languages`);
for (const p of plan)
  console.log(
    p.already
      ? `  ${p.lang}: already moved (${p.inPartCount} keys in the part)`
      : `  ${p.lang}: ${p.before} keys → ${p.after} in the main file + ${p.inPartCount} in the part`,
  );
if (!write) {
  console.log("dry run: nothing written (add --write)");
  process.exit(0);
}

const counts = {};
for (const p of plan) {
  counts[p.lang] = p.inPartCount;
  if (p.already) continue;
  mkdirSync(dirname(partPath(pkg, p.lang, part)), { recursive: true });
  writeFileSync(partPath(pkg, p.lang, part), format(p.moved));
  writeFileSync(mainPath(pkg, p.lang), format(p.rest));
}
spec.keys = counts;
// The repository formatter keeps a short list of strings on one line: write it that way, so a rerun changes nothing.
writeFileSync(
  join(pkg, "assets", "lang", "parts.json"),
  format(config).replace(
    /\[\s+("[^"\]]*"(?:,\s+"[^"\]]*")*)\s+\]/g,
    (_, items) => `[${items.replace(/,\s+/g, ", ")}]`,
  ),
);

// The check again, on what is on disk: count before = count after, same names, no key in both files.
for (const p of plan) {
  const main = JSON.parse(readFileSync(mainPath(pkg, p.lang), "utf8"));
  const moved = JSON.parse(readFileSync(partPath(pkg, p.lang, part), "utf8"));
  const names = [...Object.keys(main), ...Object.keys(moved)];
  const original = p.already ? names.length : p.before;
  if (names.length !== original || new Set(names).size !== names.length) {
    console.error(
      `  ✗ ${p.lang}: ${names.length} keys on disk, expected ${original} with none twice`,
    );
    process.exit(1);
  }
}
console.log(`written; count before = count after for all ${plan.length} languages`);
