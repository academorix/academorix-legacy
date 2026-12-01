#!/usr/bin/env node
// Refresh test-weights.json (the per-file durations test-shards.ts packs the CI shards by) from the
// logs of one backend.yml run: `node scripts/test-weights.mjs <run id>`. Reads the run through the
// `gh` CLI (already signed in for this repository); sends nothing anywhere. Pick a recent run whose
// shards all finished; a file that failed early just gets a smaller weight until the next refresh.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

const run = process.argv[2];
if (!/^\d+$/.test(run ?? "")) {
  console.error("usage: node scripts/test-weights.mjs <backend.yml run id>");
  process.exit(1);
}
const gh = (...args) =>
  execFileSync("gh", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });

const jobs = JSON.parse(gh("run", "view", run, "--json", "jobs")).jobs.filter((j) =>
  /^encore test \(\d+\/\d+\)$/.test(j.name),
);
if (jobs.length === 0) {
  console.error(`run ${run} has no "encore test (n/m)" jobs`);
  process.exit(1);
}
// Vitest's per-file line: "✓ academorix/academy/people/src/modules/athletes/__tests__/athletes.test.ts (31 tests) 205123ms".
const line = /\s[✓❯×↓]\s+([\w./-]+\.test\.ts)\s+\(\d+ tests?[^)]*\)\s*(\d+)ms/;
const files = {};
for (const job of jobs) {
  const log = gh("run", "view", run, "--log", "--job", String(job.databaseId))
    // Colour codes: raw, or as the literal "^[[" that gh prints in their place.
    // eslint-disable-next-line no-control-regex
    .replace(/(?:\u001b|\^\[)\[[0-9;]*[A-Za-z]/g, "");
  for (const l of log.split("\n")) {
    const m = line.exec(l);
    // Round to 100 ms: the packing needs no more, and the file stays small and stable.
    if (m) files[m[1]] = Math.max(100, Math.round(Number(m[2]) / 100) * 100);
  }
}
const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
const out = path.join(import.meta.dirname, "test-weights.json");
writeFileSync(
  out,
  `${JSON.stringify({ source: `backend.yml run ${run}`, unit: "ms", files: sorted }, null, 2)}\n`,
);
const total = Object.values(files).reduce((a, b) => a + b, 0);
console.log(
  `${Object.keys(files).length} files, ${(total / 60_000).toFixed(1)} min in all → ${path.relative(process.cwd(), out)}`,
);
