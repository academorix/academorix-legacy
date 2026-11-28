// The publish gate (ACA-2683, owner decision 7), run first by `build:cf`, the build that deploys the
// Help Centre: every article must carry frontmatter v2 (lib/frontmatter.ts), and no Care or money
// page (care, pay, shop) may still say `review: pending`. A person reads those pages before they go
// out; the reviewer sets `review: done`. Exit 1 with one line per problem.
//
//   node scripts/check-publish.mjs                 check content/docs
//   node scripts/check-publish.mjs <content dir>   check another tree (the tests use a fixture)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkFrontmatter, parseFrontmatter, publishIssues } from "../lib/frontmatter.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = resolve(process.argv[2] ?? join(app, "content", "docs"));

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const problems = [];
let pages = 0;
for (const f of files(content).filter((n) => n.endsWith(".mdx"))) {
  pages++;
  const path = join(content, f);
  const source = readFileSync(path, "utf8");
  const result = checkFrontmatter(parseFrontmatter(source), { path, source });
  if (result.issues) {
    for (const issue of result.issues) problems.push(`${f}: ${issue.message}`);
    continue;
  }
  for (const why of publishIssues(result.value)) problems.push(`${f}: ${why}`);
}

if (problems.length) {
  console.error(
    `Not published: ${problems.length} problem(s) in ${relative(process.cwd(), content) || "."}`,
  );
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`${pages} articles ready to publish`);
