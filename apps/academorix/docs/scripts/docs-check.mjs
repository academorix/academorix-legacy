// docs:check, the nightly Help Centre drift report (docs plan section 8, ACA-2686). Built on
// guides:check: it rebuilds the guide anchor manifest from the code, reads flags.ts, the iam
// catalogue, the console routes, the in-app help ids, the interface catalogues and git, and lists
// page by page what an article says that the code no longer backs (lib/drift.ts). One entry per
// drifted page; with --ledger each becomes one "new issue" line of the Linear ledger (deduped by its
// drift-key). It never writes to Linear and never fails the build: it is a report.
//
//   pnpm academorix check docs-check                                print the report
//   pnpm academorix check docs-check --json <file>                  also write the entries as JSON
//   pnpm academorix check docs-check --ledger <file>                append a new-issue line per page with a broken finding
//   pnpm academorix check docs-check --ledger <file> --review       … and per page with only review findings
//   pnpm academorix check docs-check --strict                       exit 1 when any finding is broken
//
// DOCS_CHECK_LEDGER=<file> stands for --ledger <file>. The nightly full run (packages/academorix/cli/src/core/scripts/ci/full-checks.sh)
// runs `pnpm academorix check docs-check`; the build box sets DOCS_CHECK_LEDGER to its Linear ledger, so each drifted
// page becomes one new-issue line there (apps/academorix/docs/src/internal/standards/docs.md, "Keeping pages true").
//
// Run through packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs (the package sources are TypeScript). Reads code and git
// only: no network, no secret, no personal data.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MODULE_FLAGS } from "../../../../packages/academorix/api/src/core/flags.ts";
import { GUIDE_ANCHOR_DEFS } from "../../../../packages/academorix/domain/src/core/onboarding/guide-anchors.ts";
import {
  UI_ROUTE_IDS,
  UI_ROUTES,
  uiRouteLabelKey,
} from "../../../../packages/academorix/domain/src/core/ui/ui-routes.ts";
import { ACADEMORIX_PERMISSIONS } from "../../../../packages/academorix/iam/src/core/permissions/permissions.ts";
import { HELP_ARTICLES } from "../../../../services/platform/support/src/modules/support/functions/help-articles.function.ts";
import {
  buildManifest,
  render,
} from "../../../../packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs";
import { ARTICLE_IDS } from "../src/functions/article-ids.function.mjs";
import { findDrift, newLedgerLines } from "../src/functions/drift.ts";
import { parseFrontmatter } from "../src/functions/frontmatter.ts";
import generated from "../src/functions/product-facts.generated.json" with { type: "json" };
import shots from "../src/constants/shots.catalogue.json" with { type: "json" };
import styleBaseline from "../src/functions/style-lint.baseline.json" with { type: "json" };
import { articleRef, loadCatalogue } from "../src/functions/style-lint.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const git = (gitArgs) => {
  const r = spawnSync("git", gitArgs, { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "";
};

const pages = files(content)
  .filter((f) => f.endsWith(".mdx"))
  .sort()
  .map((f) => {
    const a = articleRef(content, f, readFileSync(join(content, f), "utf8"));
    return { page: a.page, lang: a.lang, source: a.source };
  });

// flags.ts and the iam catalogue as they are now, in the shape of product-facts.generated.json.
const live = {
  modules: Object.fromEntries(
    Object.entries(MODULE_FLAGS).map(([key, flag]) => [
      key,
      { label: flag.label, pilot: flag.pilot },
    ]),
  ),
  permissions: Object.fromEntries(
    ACADEMORIX_PERMISSIONS.keys.map((key) => {
      const info = ACADEMORIX_PERMISSIONS.info(key);
      return [key, { label: info.label, group: info.group, restricted: info.restricted === true }];
    }),
  ),
};
const factsCurrent =
  JSON.stringify({ modules: generated.modules, permissions: generated.permissions }) ===
  JSON.stringify(live);

const catalogues = {
  en: loadCatalogue(root, "en"),
  ar: loadCatalogue(root, "ar"),
  ru: loadCatalogue(root, "ru"),
};
const labels = {
  en: new Set(catalogues.en.values()),
  ar: new Set(catalogues.ar.values()),
  ru: new Set(catalogues.ru.values()),
};
const labelKeys = new Map();
for (const [key, value] of catalogues.en)
  labelKeys.set(value, [...(labelKeys.get(value) ?? []), key]);

// guides:check: the manifest from the code now, and whether the committed one matches it.
const { rows: manifest, undefinedAnchors } = await buildManifest();
const manifestFile = join(root, "packages/academorix/domain/src/core/generated/guide-manifest.ts");
const guides = {
  current: existsSync(manifestFile) && readFileSync(manifestFile, "utf8") === render(manifest),
  undefinedAnchors,
};
const anchorLabelKeys = new Set([
  ...Object.values(GUIDE_ANCHOR_DEFS).map((d) => d.label),
  ...UI_ROUTE_IDS.filter((r) => UI_ROUTES[r].apps.includes("console")).map(uiRouteLabelKey),
]);

// The console's routes: every react-router path (nested ones join their parents) and the paths
// the UI registry maps route ids and create flows to.
const consoleRoutes = [
  ...readFileSync(join(root, "apps/academorix/console/src/app/router.tsx"), "utf8").matchAll(
    /\bpath: "([^"]*)"/g,
  ),
].map((m) => m[1]);
for (const m of readFileSync(
  join(root, "apps/academorix/console/src/components/platform/ui-tools/registry.ts"),
  "utf8",
).matchAll(/: "(\/[a-z0-9/:._-]*)",?$/gm))
  consoleRoutes.push(m[1]);

const helpRoutes = Object.fromEntries(
  Object.entries(HELP_ARTICLES).map(([route, defs]) => [route, defs.map((d) => d.id)]),
);

// Each source file's last change day, or null when it is gone.
const sourceDays = new Map();
for (const p of pages) {
  const fm = parseFrontmatter(p.source) ?? {};
  const listed = Array.isArray(fm.sources) ? fm.sources.filter((f) => typeof f === "string") : [];
  for (const file of listed.filter((f) => f !== ""))
    if (!sourceDays.has(file))
      sourceDays.set(
        file,
        existsSync(join(root, file)) ? git(["log", "-1", "--format=%cs", "--", file]) : null,
      );
}

const entries = findDrift({
  pages,
  live,
  generated,
  labels,
  labelKeys,
  manifest,
  anchorLabelKeys,
  guides,
  consoleRoutes,
  articleIds: ARTICLE_IDS,
  helpRoutes,
  shots,
  sourceDays,
  factsCurrent,
  labelDebt: new Map(
    Object.entries(styleBaseline.files).map(([file, rules]) => [file, rules["bold-label"] ?? 0]),
  ),
});

const broken = entries.filter((e) => e.findings.some((f) => f.severity === "broken"));
for (const e of entries) {
  console.log(`${e.page}  (updated ${e.updated ?? "-"}, drift-key ${e.key})`);
  for (const f of e.findings) console.log(`  [${f.severity}] ${f.kind}: ${f.message}`);
}
console.log(
  `docs:check: ${new Set(pages.map((p) => p.page)).size} pages, ${entries.length} drifted (${broken.length} with a broken finding)`,
);

const jsonOut = option("--json");
if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(entries, null, 2)}\n`);

const ledger = option("--ledger") || process.env.DOCS_CHECK_LEDGER || undefined;
if (ledger) {
  const day = new Date().toISOString().slice(0, 10);
  const sha = git(["rev-parse", "--short=10", "HEAD"]) || "unknown";
  const existing = existsSync(ledger) ? readFileSync(ledger, "utf8") : "";
  const lines = newLedgerLines(entries, existing, { day, sha, review: args.includes("--review") });
  const lead = existing !== "" && !existing.endsWith("\n") ? "\n" : "";
  if (lines.length)
    appendFileSync(ledger, `${lead}${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  console.log(`docs:check: ${lines.length} new-issue line(s) appended to ${ledger}`);
}

process.exitCode = args.includes("--strict") && broken.length ? 1 : 0;
