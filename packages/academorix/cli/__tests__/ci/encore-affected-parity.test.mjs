// node --test packages/academorix/cli/__tests__/ci/encore-affected-parity.test.mjs
//
// Window B parity of the Encore test selection (ACA-2958, ACA-2950): the same change made on
// development and on Window B selects the same Encore tests, read through the service map.
//
// Development's side is the tree and the selection code (ci/scripts/encore-affected.mjs) of
// DEVELOPMENT_COMMIT, the development Window B carries: ACADEMORIX_PARITY_DEV_TREE names a checkout
// of it, or the test extracts the parts it reads (services/, ci/scripts/ and the workspace
// package.json files) from git. Without either (a shallow clone) the test is skipped and says why.
//
// The table: one row per Encore service (the same `new Service("<name>")` on both sides, so the
// service map is read from the two trees, never typed in), changed at its encore.service.ts, plus
// the data paths the selection reads outside services/ and its foundations, each written out at its
// place on both sides. A development test is the Window B test with the same name in the same
// service (services/lib is services/platform/service-kit).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  SHARED_CODE,
  scanRepo,
  selectEncoreTests,
} from "../../src/core/scripts/ci/encore-affected.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../../..");

/** The development this tree carries (wb3: promo1 #1132; post-WB x1: train/promo2 2d3041f628): the base of this parity. */
export const DEVELOPMENT_COMMIT = "2d3041f6283ae00dd68c25f6ed4cc54b43fb9e01";

/** development's services/lib is Window B's SHARED_CODE: no encore.service.ts on either side. */
const DEV_SHARED_CODE = "lib";

/**
 * Changes outside the services' own folders, written out on both sides: [what, development path,
 * Window B path]. Each is a reader's data (READS), a foundation (the full suite) or nothing.
 */
export const DATA_ROWS = [
  [
    "a locale file",
    "packages/figentra/i18n/locales/en.json",
    "packages/figentra/i18n/assets/lang/en.json",
  ],
  [
    "the AI step call the tool cap test reads",
    "services/platform/ai/step-call.ts",
    "services/platform/ai/src/modules/ai/functions/step-call.function.ts",
  ],
  [
    "a marketing page the public help corpus imports",
    "apps/web/lib/marketing/content/docs/land/ai.ts",
    "apps/academorix/landing/src/constants/marketing/content/docs/land/ai.constant.ts",
  ],
  [
    "the gcp-vision tfvars",
    "infra/gcp-vision/terraform.tfvars",
    "infra/gcp-vision/terraform.tfvars",
  ],
  [
    "the Better Stack retention config",
    "infra/platform/config/betterstack.json",
    "infra/platform/config/betterstack.json",
  ],
  [
    "the domain-connect templates",
    "docs/domain-connect/x.json",
    "apps/academorix/docs/src/internal/domain-connect/x.json",
  ],
  [
    "the shared backend code (full suite)",
    "services/lib/errors.ts",
    `services/${SHARED_CODE}/errors.ts`,
  ],
  [
    "the auth handler (full suite)",
    "services/platform/identity/auth.ts",
    "services/id/identity/src/modules/identity/services/auth.service.ts",
  ],
  ["the Encore app config (full suite)", "services/encore.app", "services/encore.app"],
  ["an app stylesheet (nothing)", "apps/admin/x.css", "apps/admin/x.css"],
];

/**
 * The differences the two trees' code explains, each with its reason; anything else fails. A test
 * selected on one side only for a change under `under` (every change when absent). Each entry must
 * still be seen, so the list can't keep a difference that is gone.
 */
export const EXPLAINED = [
  {
    only: "development",
    test: "platform/tenancy/src/modules/tenancy/__tests__/isolation.test.ts",
    reason:
      "development's tenancy jobs.ts declared the cron jobs and imported demo-ops (recoverDemoSeed), " +
      "so tenancy.workflowRuns, which the test calls, reached demo-run's calls into every seeded " +
      "service; Window B declares the crons in src/infra/cron.ts and jobs.action.ts imports neither. " +
      "The test still runs on every tenancy change (its own service) and in the full suite.",
  },
  ...[
    "id/identity/src/__tests__/trusted-origins.test.ts",
    "platform/config/src/__tests__/catalog-coverage.test.ts",
    `${SHARED_CODE}/__tests__/mail-sender-guard.test.ts`,
  ].map((file) => ({
    only: "window-b",
    test: file,
    under: "apps/academorix/docs/",
    reason:
      "the test reads the whole apps/ tree (READS), and Window B moved development's docs/ under " +
      "apps/academorix/docs: it now reads them too, so a docs change runs it (more, never fewer).",
  })),
];

/** Development's tree, or null with the reason it can't be had. */
function developmentTree() {
  const given = process.env.ACADEMORIX_PARITY_DEV_TREE;
  if (given) {
    const head = execFileSync("git", ["-C", given, "rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
    assert.equal(
      head,
      DEVELOPMENT_COMMIT,
      "ACADEMORIX_PARITY_DEV_TREE is not at DEVELOPMENT_COMMIT",
    );
    return { dir: given };
  }
  try {
    execFileSync("git", ["-C", root, "cat-file", "-e", `${DEVELOPMENT_COMMIT}^{commit}`], {
      stdio: "ignore",
    });
  } catch {
    return { skip: `development ${DEVELOPMENT_COMMIT.slice(0, 10)} is not in this clone` };
  }
  const dir = mkdtempSync(join(tmpdir(), "encore-parity-dev-"));
  const manifests = execFileSync(
    "git",
    [
      "-C",
      root,
      "ls-tree",
      "-r",
      "--name-only",
      DEVELOPMENT_COMMIT,
      "--",
      "packages",
      "apps",
      "tests",
    ],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  )
    .split("\n")
    .filter((p) =>
      /^(packages\/figentra|packages\/academorix|apps|tests)\/[^/]+\/package\.json$/.test(p),
    );
  const archive = execFileSync(
    "git",
    ["-C", root, "archive", DEVELOPMENT_COMMIT, "--", "services", "ci/scripts", ...manifests],
    { maxBuffer: 1024 * 1024 * 1024 },
  );
  execFileSync("tar", ["-x", "-C", dir], { input: archive });
  return { dir, extracted: true };
}

/** service name -> its folder (relative to services/), from a scan. */
const foldersByName = (repo) => new Map([...repo.nameOfService].map(([dir, name]) => [name, dir]));

/** Development tests Window B renamed with their module (development path -> Window B stem). */
const RENAMED = {
  "platform/forms/domain.test.ts": "forms-domain",
  "platform/verification/domain.test.ts": "verification-domain",
  "platform/verification/kyb.test.ts": "business-verification",
  "platform/verification/retention.test.ts": "evidence-retention",
  "platform/verification/review.test.ts": "review-console",
};

/**
 * A test's name without the folder and the kind Window B's layout adds to a moved file's name
 * (absence-streak.function.test.ts is development's absence-streak.test.ts).
 */
const stem = (file) =>
  posix
    .basename(file)
    .replace(/\.test\.ts$/, "")
    .replace(/\.(action|function|service|driver|model|rule|policy|helper|constant|type|util)$/, "");

/**
 * Development's test files mapped to Window B's: the same name (stem) in the same service (or the
 * shared code), the one whose folders also name the development sub-folder when two share a name.
 * Returns the map and the development tests with no Window B counterpart.
 */
function testMap(dev, wb) {
  const wbDirOf = new Map([[DEV_SHARED_CODE, SHARED_CODE]]);
  const wbByName = foldersByName(wb);
  for (const [dir, name] of dev.nameOfService)
    if (wbByName.has(name)) wbDirOf.set(dir, wbByName.get(name));
  const map = new Map();
  const unmapped = [];
  for (const t of dev.tests) {
    const devDir = dev.serviceOf(t) ?? t.split("/")[0];
    // a folder that is no service on either side (scripts) keeps its name
    const wbDir = wbDirOf.get(devDir) ?? (dev.serviceOf(t) ? undefined : devDir);
    const rest = t.slice(devDir.length + 1);
    const base = RENAMED[t] ?? stem(t);
    let c = wbDir ? wb.tests.filter((w) => w.startsWith(`${wbDir}/`) && stem(w) === base) : [];
    if (c.length > 1) {
      const sub = posix
        .dirname(rest)
        .split("/")
        .filter((s) => s !== ".");
      c = c.filter((w) => sub.every((s) => w.split("/").includes(s)));
    }
    // still two (oauth/sso-step-up beside sso-step-up): the one with no folder development lacks
    if (c.length > 1) {
      const depth = Math.min(...c.map((w) => w.split("/").length));
      c = c.filter((w) => w.split("/").length === depth);
    }
    if (c.length === 1) map.set(t, c[0]);
    else unmapped.push(t);
  }
  return { map, unmapped };
}

/** What one change selects on each side, development's in Window B's names. */
function compare(change, devSelect, dev, wb, map) {
  const d = devSelect([change.dev], dev);
  const w = selectEncoreTests([change.wb], wb);
  const devFiles = d.files.map((f) => map.get(f) ?? `(development only) ${f}`).sort();
  const onlyDev = devFiles.filter((f) => !w.files.includes(f));
  const onlyWb = w.files.filter((f) => !devFiles.includes(f));
  return { modes: [d.mode, w.mode], onlyDev, onlyWb };
}

test("the same change selects the same Encore tests on development and on Window B (service map)", async (t) => {
  const tree = developmentTree();
  if (tree.skip) return t.skip(tree.skip);
  if (tree.extracted) t.after(() => rmSync(tree.dir, { recursive: true, force: true }));
  const { selectEncoreTests: devSelect, scanRepo: devScan } = await import(
    pathToFileURL(join(tree.dir, "ci/scripts/encore-affected.mjs")).href
  );
  const dev = devScan(tree.dir);
  const wb = scanRepo(root);

  // The service map itself: every Encore service on both sides, by name.
  const devNames = [...dev.nameOfService.values()].sort();
  const wbNames = [...wb.nameOfService.values()].sort();
  assert.deepEqual(wbNames, devNames, "the Encore services by name");

  // Every development test has its Window B counterpart.
  const { map, unmapped } = testMap(dev, wb);
  assert.deepEqual(unmapped, [], "development tests with no Window B counterpart");

  const devFolders = foldersByName(dev);
  const wbFolders = foldersByName(wb);
  const rows = [
    ...devNames.map((name) => ({
      what: `service ${name}`,
      dev: `services/${devFolders.get(name)}/encore.service.ts`,
      wb: `services/${wbFolders.get(name)}/encore.service.ts`,
    })),
    ...DATA_ROWS.map(([what, d, w]) => ({ what, dev: d, wb: w })),
  ];
  const differ = [];
  const seen = new Set();
  const explained = (only, file, change) => {
    const e = EXPLAINED.find(
      (x) => x.only === only && x.test === file && (!x.under || change.startsWith(x.under)),
    );
    if (e) seen.add(e);
    return Boolean(e);
  };
  for (const row of rows) {
    const r = compare(row, devSelect, dev, wb, map);
    const onlyDev = r.onlyDev.filter((f) => !explained("development", f, row.wb));
    const onlyWb = r.onlyWb.filter((f) => !explained("window-b", f, row.wb));
    if (r.modes[0] !== r.modes[1] || onlyDev.length || onlyWb.length)
      differ.push(
        `${row.what}: ${r.modes.join(" / ")}; only development: ${onlyDev.join(", ") || "-"}; only Window B: ${onlyWb.join(", ") || "-"}`,
      );
  }
  assert.deepEqual(differ, [], "changes that select differently on development and Window B");
  assert.deepEqual(
    EXPLAINED.filter((e) => !seen.has(e)).map((e) => e.test),
    [],
    "an explained difference no change shows any more: remove it",
  );
});
