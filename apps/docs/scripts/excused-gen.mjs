// Makes lib/publish-excused.json from git, never by hand (CTO rulings 29 Nov 2026): a Care, Pay or
// Shop page still `review: pending` is excused only when the production ref (`productionRef`, `main`:
// frontends.yml deploys production from it alone) held the file at the same path in its newest
// commit dated before `liveBefore`. Each entry is `{ path, excusedOn, reason }`; `excusedOn` is the
// day before the ruling, so any commit to the page from the ruling on drops its excuse.
//
//   node scripts/excused-gen.mjs           print the list git proves
//   node scripts/excused-gen.mjs --write   write it to lib/publish-excused.json
//   node scripts/excused-gen.mjs --check   exit 1 when the file differs from what git proves
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parseFrontmatter } from "../lib/frontmatter.ts";
import { needsReview } from "../lib/publish-gate.ts";
import { provesLive, readExcused } from "../lib/publish-git.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = join(app, "content", "docs");
const listFile = join(app, "lib", "publish-excused.json");

/** Every file under `dir`, relative to it, with forward slashes. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => `${name}/${f}`) : [name];
  });
}

/** The day before `day` (YYYY-MM-DD, UTC). */
function dayBefore(day) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const current = readExcused(listFile);
const { productionRef: ref, liveBefore } = current;
const pages = files(content)
  .filter((f) => f.endsWith(".mdx"))
  .sort()
  .flatMap((f) => {
    const fm = parseFrontmatter(readFileSync(join(content, f), "utf8"));
    if (!fm || !needsReview(fm)) return [];
    if (!provesLive(f, { cwd: app, ref, liveBefore })) return [];
    return [
      {
        path: f,
        excusedOn: dayBefore(liveBefore),
        reason: `on ${ref} at its last commit before ${liveBefore}, waiting for its human review`,
      },
    ];
  });
const next = `${JSON.stringify({ ...current, pages }, null, 2)}\n`;

if (process.argv.includes("--write")) {
  writeFileSync(listFile, next);
  console.log(`${pages.length} excused page(s) written to lib/publish-excused.json`);
} else if (process.argv.includes("--check")) {
  if (readFileSync(listFile, "utf8") !== next) {
    console.error(
      "lib/publish-excused.json is not what git proves: run node scripts/excused-gen.mjs --write",
    );
    process.exit(1);
  }
  console.log(`lib/publish-excused.json matches git (${pages.length} excused)`);
} else {
  process.stdout.write(next);
}
