import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BEGIN,
  DOC,
  END,
  PLACEMENTS,
  check,
  infisicalFolder,
  isDeployFile,
  placedApps,
  renderTable,
  vaultPaths,
  writeDoc,
} from "../../src/core/scripts/check/check-infisical-folders.script.mjs";

const rows = JSON.parse(
  readFileSync(new URL("../../src/config/check/infisical-folders.json", import.meta.url), "utf8"),
).apps;
const doc = (body = "") =>
  writeDoc(`# Secrets\n\n${body}## Change or add a value\n\n1. Infisical.\n`, rows);
/** The landing's row: its code folder, the Infisical folder it reads and its folder before window B. */
const landing = rows.find((r) => r.folder === "/apps/web");
const placementsText = readFileSync(
  new URL("../../src/config/structure/apps-products.json", import.meta.url),
  "utf8",
);
/** The folder an app had before the products pass, by where it is now. */
const before = (now) => JSON.parse(placementsText).placements.find((p) => p.to === now).from;
const SECRETS = "packages/academorix/cli/src/core/scripts/secrets";
const BOX = "packages/academorix/cli/src/core/scripts/box";

/** A small fake repository: path -> text. The apps sit in their product folders (apps/<product>/<app>). */
function repo(extra = {}) {
  const tree = {
    "apps/academorix/landing/package.json": "{}",
    "apps/academorix/ops/package.json": "{}",
    "apps/academorix/cms/package.json": "{}",
    "apps/academorix/mobile/package.json": "{}",
    "packages/shared/integrations/shopify/package.json": "{}",
    // the repository's own placements: where the products pass put each app (it names the folders before, on purpose)
    [PLACEMENTS]: placementsText,
    [DOC]: doc(),
    "runway.yaml":
      "infisical:\n  folders:\n    ci: /ci\n    web: /apps/web\n    infra: /infra\n\ndrivers:\n  x: y\n",
    "packages/academorix/cli/src/config/secrets/manifest.yaml":
      "  - name: A\n    infisical: /apps/operator\n  - { target: worker, env: prod, at: academorix-web, path: /apps/web }\n  - name: M\n    infisical: /apps/mobile\n",
    [`${SECRETS}/sync-to-worker.sh`]:
      '    [[ -n "$vault_path" ]] || vault_path="/apps/web"\n    cd "$root/apps/academorix/landing"\n',
    [`${SECRETS}/sync-shopify-app.sh`]: 'vault_path="/apps/shopify-app"\n',
    ...extra,
  };
  return { rows, files: Object.keys(tree), read: (f) => tree[f] };
}

test("the data maps every renamed app to the folder Infisical still has", () => {
  assert.equal(infisicalFolder(rows, "apps/academorix/landing"), "/apps/web");
  assert.equal(infisicalFolder(rows, "ops"), "/apps/operator");
  assert.equal(infisicalFolder(rows, "apps/academorix/cms"), "/apps/studio");
  assert.equal(
    infisicalFolder(rows, "apps/academorix/mobile"),
    "/apps/mobile",
    "an app that was not renamed reads the folder of its name: Infisical has no product level",
  );
  assert.equal(infisicalFolder(rows, "console"), "/apps/console");
});

test("the app folders before the products pass are read from the placements; workers are not app folders", () => {
  const apps = placedApps(placementsText);
  for (const now of ["apps/academorix/mobile", "packages/shared/integrations/shopify"])
    assert.ok(apps.includes(before(now)), now);
  assert.ok(
    apps.every((a) => /^apps\/[\w-]+$/.test(a)),
    apps.join(", "),
  );
  assert.ok(!apps.includes(before("workers/academorix/vision-worker")));
  assert.deepEqual(placedApps(""), []);
});

test("a tree whose deploy files use the old folders passes", () => {
  assert.deepEqual(check(repo()), []);
});

test("a deploy file naming a renamed app's new folder fails, with the folder it must read", () => {
  const problems = check(
    repo({
      ".github/workflows/deploy.yml": `      - run: infisical export --path=/apps/${landing.app.split("/").at(-1)} --env=prod\n      - run: infisical export --path=/${landing.app} --env=prod\n`,
    }),
  );
  assert.equal(problems.length, 2, problems.join("\n"));
  assert.match(
    problems[0],
    /deploy\.yml:1: Infisical has no folder \/apps\/landing; apps\/academorix\/landing reads \/apps\/web/,
  );
  assert.match(
    problems[1],
    /deploy\.yml:2: Infisical has no folder \/apps\/academorix\/landing; apps\/academorix\/landing reads \/apps\/web/,
  );
});

test("a product folder written as a vault path fails: Infisical keeps one folder per app", () => {
  const problems = check(
    repo({
      "packages/academorix/cli/src/config/secrets/manifest.yaml":
        "  - name: M\n    infisical: /apps/academorix/mobile\n",
    }),
  );
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(
    problems[0],
    /manifest\.yaml:2: Infisical has no folder \/apps\/academorix\/mobile: it keeps one folder per app/,
  );
});

test("the root runway.yaml folders block is read, and a renamed folder there fails", () => {
  const bad = repo({
    "runway.yaml":
      "infisical:\n  folders:\n    ci: /ci\n    landing: /apps/landing\n\ndrivers:\n  x: y\n",
  });
  assert.match(check(bad).join("\n"), /runway\.yaml:4: Infisical has no folder \/apps\/landing/);
  assert.deepEqual(
    vaultPaths("runway.yaml", "drivers:\n    web: /apps/web\n"),
    [],
    "only inside infisical.folders",
  );
});

test("an unknown Infisical app folder fails; a test fixture is not a deploy file", () => {
  assert.match(
    check(repo({ [`${BOX}/sync.sh`]: 'vault_path="/apps/nowhere"\n' })).join("\n"),
    /\/apps\/nowhere is neither an app folder nor a row/,
  );
  assert.equal(isDeployFile("packages/academorix/cli/__tests__/secrets/manifest.test.mjs"), false);
  assert.equal(isDeployFile(`${BOX}/fixtures/deploy.sh`), false);
  assert.deepEqual(check(repo({ [`${SECRETS}/x.test.mjs`]: "path: /apps/nowhere\n" })), []);
});

test("the secret sync scripts, their manifest, the box scripts and the deploy scripts are deploy files", () => {
  for (const f of [
    `${SECRETS}/sync.sh`,
    "packages/academorix/cli/src/config/secrets/manifest.yaml",
    `${BOX}/academorix-deploy`,
    "packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh",
    "packages/academorix/cli/src/core/scripts/deploy/rollback-frontends.sh",
    ".github/workflows/secrets-doctor.yml",
    "apps/academorix/landing/runway.yaml",
  ])
    assert.equal(isDeployFile(f), true, f);
  for (const f of [
    "packages/academorix/cli/src/core/scripts/deploy/seed-env.sh",
    "packages/academorix/cli/src/core/scripts/check/check-infisical-folders.script.mjs",
  ])
    assert.equal(isDeployFile(f), false, f);
});

test("a row whose rename is not done, or whose app folder is missing, fails", () => {
  assert.match(
    check(repo({ [`${landing.was}/package.json`]: "{}" })).join("\n"),
    /apps\/web still exists beside apps\/academorix\/landing/,
  );
  const tree = repo();
  const files = tree.files.filter((f) => !f.startsWith("apps/academorix/cms/"));
  assert.match(check({ ...tree, files }).join("\n"), /apps\/academorix\/cms does not exist/);
});

test("a row takes an app in its product folder; a two-level Infisical folder is malformed", () => {
  assert.deepEqual(check(repo()), [], "apps/<product>/<app> rows are well formed");
  const bad = [{ ...landing, folder: "/apps/academorix/web" }];
  assert.match(check({ ...repo(), rows: bad }).join("\n"), /malformed row/);
});

test("the runbook table is written between its markers, kept current, and checked", () => {
  const text = doc("Intro.\n\n");
  assert.ok(text.indexOf(BEGIN) < text.indexOf("## Change or add a value"));
  assert.equal(writeDoc(text, rows), text, "writing again changes nothing");
  assert.ok(text.includes(renderTable(rows)));
  const stale = text.replace("`/apps/studio`", "`/apps/academorix/cms`");
  assert.match(check(repo({ [DOC]: stale })).join("\n"), /the folder table differs/);
  assert.match(check(repo({ [DOC]: "# Secrets\n" })).join("\n"), /the folder table is missing/);
  assert.ok(writeDoc(stale, rows).includes(`${renderTable(rows)}\n${END}`));
});
