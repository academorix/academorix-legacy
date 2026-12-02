// The publish gate (ACA-2683; the docs review gate, CTO ruling 29 Nov 2026), run first by `build:cf`,
// the build that deploys the Help Centre: every article must carry frontmatter v2
// (lib/frontmatter.ts) on every build. On the PRODUCTION build only (NEXT_PUBLIC_APP_ENV production,
// as packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh sets it) a new or changed Care, Pay or Shop page must also
// say `review: done`; a page on the excused list (lib/publish-excused.json) passes only when git
// proves its excuse again at this run: the list is the ruling's, the entry is excused-gen's, and the
// text is what main held when it entered main before the ruling (lib/publish-git.mjs). Staging and
// preview builds publish pending pages, which show the review-pending banner. Exit 1 with one line
// per problem.
//
//   node scripts/check-publish.mjs                 check content/docs
//   node scripts/check-publish.mjs <content dir>   check another tree (the tests use a fixture)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkFrontmatter, parseFrontmatter } from "../src/functions/frontmatter.ts";
import { excuseFor, gateIssues, isProductionEnv } from "../src/functions/publish-gate.ts";
import { excuseStands } from "../src/functions/publish-git.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = resolve(process.argv[2] ?? join(app, "src", "content", "docs"));

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const production = isProductionEnv(process.env.NEXT_PUBLIC_APP_ENV);
const problems = [];
let pages = 0;
let pending = 0;
for (const f of files(content).filter((n) => n.endsWith(".mdx"))) {
  pages++;
  const path = join(content, f);
  const source = readFileSync(path, "utf8");
  const result = checkFrontmatter(parseFrontmatter(source), { path, source });
  if (result.issues) {
    for (const issue of result.issues) problems.push(`${f}: ${issue.message}`);
    continue;
  }
  // git is asked only about a page on the excused list, and proves its excuse again every run.
  const entry = excuseFor(f);
  const issues = gateIssues(result.value, f, entry ? excuseStands(content, entry) : false);
  if (issues.length && !production) pending++;
  if (production) for (const why of issues) problems.push(`${f}: ${why}`);
}

if (problems.length) {
  console.error(
    `Not published: ${problems.length} problem(s) in ${relative(process.cwd(), content) || "."}`,
  );
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  production
    ? `${pages} articles ready to publish to production`
    : `${pages} articles ready to publish to a preview (${pending} waiting for review show the review-pending banner)`,
);
