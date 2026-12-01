// docs:lint, the Help Centre style check (docs plan section 7, ACA-2685; for writers:
// apps/academorix/docs/src/internal/standards/docs.md). Reads every article (or the ones named) with lib/style-lint.ts and fails
// on any finding the baseline does not allow. The baseline (lib/style-lint.baseline.json) holds what
// the articles written before the style guide still break; it only ever comes down.
//
//   node scripts/docs-lint.mjs                    every article; exit 1 on a finding over the baseline
//   node scripts/docs-lint.mjs <file> …           only these (paths under content/docs or the repo)
//   node scripts/docs-lint.mjs --all              also print the findings the baseline allows
//   node scripts/docs-lint.mjs --write-baseline   rewrite the baseline from this run: only to lower it
//                                                 (refused while a finding is over it, or with files named)
//   node scripts/docs-lint.mjs --json             print the findings as JSON
//
// Reads files only: no network, no secret, no personal data.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import shots from "../src/constants/shots.catalogue.json" with { type: "json" };
import {
  articleRef,
  castNames,
  compareBaseline,
  countByRule,
  lintArticle,
  loadCatalogue,
  registrySportNames,
} from "../src/functions/style-lint.ts";
import words from "../src/functions/style-words.json" with { type: "json" };

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");
const baselinePath = join(app, "src", "functions", "style-lint.baseline.json");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const named = args.filter((a) => !a.startsWith("--"));

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

/** A named file as a path under content/docs. */
function underContent(name) {
  const abs = resolve(process.cwd(), name);
  const rel = relative(content, abs);
  return rel.startsWith("..") ? null : rel;
}

const targets = named.length
  ? named.map(underContent).filter((f) => f !== null && f.endsWith(".mdx"))
  : files(content).filter((f) => f.endsWith(".mdx"));

const labels = new Map();
const ctxFor = (lang) => {
  if (!labels.has(lang)) labels.set(lang, new Set(loadCatalogue(root, lang).values()));
  return {
    words,
    sportNames: registrySportNames(root),
    castNames: castNames(root),
    labels: labels.get(lang),
    shotIds: new Set(Object.keys(shots)),
  };
};

const results = targets.sort().map((file) => {
  const article = articleRef(content, file, readFileSync(join(content, file), "utf8"));
  return { file, findings: lintArticle(article, ctxFor(article.lang)) };
});

const counts = Object.fromEntries(
  results.filter((r) => r.findings.length).map((r) => [r.file, countByRule(r.findings)]),
);

const hasBaseline = existsSync(baselinePath);
const baseline = hasBaseline ? JSON.parse(readFileSync(baselinePath, "utf8")).files : {};
const scoped = named.length
  ? Object.fromEntries(Object.entries(baseline).filter(([f]) => targets.includes(f)))
  : baseline;
const { over, under } = compareBaseline(counts, scoped);

/** What the run prints and its exit code. */
function main() {
  if (flags.has("--write-baseline")) {
    if (named.length) {
      console.error("docs:lint: --write-baseline reads every article; name no files");
      return 1;
    }
    // Only the first baseline (the articles written before the style guide) may add findings.
    if (hasBaseline && over.length) {
      for (const o of over)
        console.error(`docs:lint: content/docs/${o.file} ${o.rule} ${o.count} > ${o.allowed}`);
      console.error("docs:lint: the baseline only comes down: fix the new findings first");
      return 1;
    }
    const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          $comment:
            "Findings docs:lint allows in the articles written before the style guide (apps/academorix/docs/src/internal/standards/docs.md). It only comes down: fix a page, then run pnpm --filter @academorix/docs docs:lint --write-baseline. A new page is never added here.",
          files: sorted,
        },
        null,
        2,
      )}\n`,
    );
    console.log(`docs:lint: baseline written, ${Object.keys(sorted).length} files`);
    return 0;
  }

  if (flags.has("--json")) {
    console.log(JSON.stringify({ results, over, under }, null, 2));
    return over.length ? 1 : 0;
  }

  const failing = new Set(over.map((o) => `${o.file}\0${o.rule}`));
  for (const { file, findings } of results)
    for (const f of findings)
      if (flags.has("--all") || failing.has(`${file}\0${f.rule}`))
        console.log(`content/docs/${file}:${f.line}  ${f.rule}  ${f.message}`);

  for (const o of over)
    console.error(
      `docs:lint: content/docs/${o.file} has ${o.count} ${o.rule} finding(s), the baseline allows ${o.allowed}`,
    );
  if (under.length)
    console.log(
      `docs:lint: ${under.length} baseline entr${under.length === 1 ? "y" : "ies"} can come down: run pnpm --filter @academorix/docs docs:lint --write-baseline`,
    );
  const total = results.reduce((n, r) => n + r.findings.length, 0);
  console.log(
    `docs:lint: ${results.length} files, ${total} finding(s), ${over.length ? `${over.length} over the baseline` : "none new"}`,
  );
  return over.length ? 1 : 0;
}

process.exitCode = main();
