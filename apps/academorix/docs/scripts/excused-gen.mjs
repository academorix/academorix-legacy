// Makes lib/publish-excused.json from git, never by hand (CTO rulings 29 Nov 2026): a Care, Pay or
// Shop page still `review: pending` is excused only when the production ref (`productionRef`, `main`:
// frontends.yml deploys production from it alone) held the file at the same path when it entered main
// before `liveBefore` (main's first-parent history, never a commit's own dates: lib/publish-git.mjs
// `liveBlob`), with the very text the page has now. Each entry is
// `{ path, excusedOn, reason }`; `excusedOn` is the day before the ruling. check-publish proves each
// entry again at every run (lib/publish-git.mjs `excuseStands`), so an edit or a hand-made entry
// never passes.
//
//   node scripts/excused-gen.mjs           print the list git proves
//   node scripts/excused-gen.mjs --write   write it to lib/publish-excused.json
//   node scripts/excused-gen.mjs --check   exit 1 when the file differs from what git proves
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parseFrontmatter } from "../src/functions/frontmatter.ts";
import { needsReview } from "../src/functions/publish-gate.ts";
import {
  dayBefore,
  fileBlob,
  liveBlob,
  readExcused,
  RULING,
} from "../src/functions/publish-git.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = join(app, "src", "content", "docs");
const listFile = join(app, "src", "functions", "publish-excused.json");

/** Every file under `dir`, relative to it, with forward slashes. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => `${name}/${f}`) : [name];
  });
}

const current = readExcused(listFile);
const { productionRef: ref, liveBefore } = current;
if (ref !== RULING.productionRef || liveBefore !== RULING.liveBefore) {
  console.error(
    `lib/publish-excused.json says ${ref} / ${liveBefore}, the ruling is ${RULING.productionRef} / ${RULING.liveBefore} (lib/publish-git.mjs RULING)`,
  );
  process.exit(1);
}
const pages = files(content)
  .filter((f) => f.endsWith(".mdx"))
  .sort()
  .flatMap((f) => {
    const fm = parseFrontmatter(readFileSync(join(content, f), "utf8"));
    if (!fm || !needsReview(fm)) return [];
    const live = liveBlob(f, { cwd: app, ref, liveBefore });
    if (live === undefined || fileBlob(join(content, f)) !== live) return [];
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
