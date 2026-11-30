import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BEGIN,
  DOC,
  END,
  check,
  infisicalFolder,
  isDeployFile,
  renderTable,
  vaultPaths,
  writeDoc,
} from "../../src/core/scripts/check/check-infisical-folders.script.mjs";

const rows = JSON.parse(
  readFileSync(new URL("../../src/config/check/infisical-folders.json", import.meta.url), "utf8"),
).apps;
const doc = (body = "") =>
  writeDoc(`# Secrets\n\n${body}## Change or add a value\n\n1. Infisical.\n`, rows);

/** A small fake repository: path -> text. */
function repo(extra = {}) {
  const tree = {
    "apps/academorix/landing/package.json": "{}",
    "apps/academorix/ops/package.json": "{}",
    "apps/academorix/cms/package.json": "{}",
    "apps/academorix/mobile/package.json": "{}",
    [DOC]: doc(),
    "runway.yaml":
      "infisical:\n  folders:\n    ci: /ci\n    web: /apps/web\n    infra: /infra\n\ndrivers:\n  x: y\n",
    "packages/academorix/cli/src/config/secrets/manifest.yaml":
      "  - name: A\n    infisical: /apps/operator\n  - { target: worker, env: prod, at: academorix-web, path: /apps/web }\n  - name: M\n    infisical: /apps/academorix/mobile\n",
    "packages/academorix/cli/src/core/scripts/secrets/sync-to-worker.sh":
      '    [[ -n "$vault_path" ]] || vault_path="/apps/web"\n    cd "$root/apps/academorix/landing"\n',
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
    "/apps/academorix/mobile",
    "an app that was not renamed reads its own folder",
  );
});

test("a tree whose deploy files use the old folders passes", () => {
  assert.deepEqual(check(repo()), []);
});

test("a deploy file naming a renamed app's new folder fails, with the folder it must read", () => {
  const problems = check(
    repo({
      ".github/workflows/deploy.yml":
        "      - run: infisical export --path=/apps/academorix/landing --env=prod\n",
    }),
  );
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /deploy\.yml:1: Infisical has no folder \/apps\/landing; apps\/landing reads \/apps\/web/,
  );
});

test("the root runway.yaml folders block is read, and a renamed folder there fails", () => {
  const bad = repo({
    "runway.yaml":
      "infisical:\n  folders:\n    ci: /ci\n    landing: /apps/academorix/landing\n\ndrivers:\n  x: y\n",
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
    check(repo({ "tools/box/sync.sh": 'vault_path="/apps/nowhere"\n' })).join("\n"),
    /\/apps\/nowhere is neither an app folder nor a row/,
  );
  assert.equal(isDeployFile("packages/academorix/cli/__tests__/secrets/manifest.test.mjs"), false);
  assert.deepEqual(
    check(repo({ "tools/scripts/secrets/x.test.mjs": "path: /apps/nowhere\n" })),
    [],
  );
});

test("a row whose rename is not done, or whose app folder is missing, fails", () => {
  assert.match(
    check(repo({ "apps/academorix/landing/package.json": "{}" })).join("\n"),
    /apps\/web still exists beside apps\/landing/,
  );
  const tree = repo();
  const files = tree.files.filter((f) => !f.startsWith("apps/academorix/cms/"));
  assert.match(check({ ...tree, files }).join("\n"), /apps\/cms does not exist/);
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
