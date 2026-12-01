import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assess,
  compareSecrets,
  folderKey,
  foldersOf,
  formatLine,
  listFolders,
  parseSecretList,
} from "../../src/core/scripts/secrets/doctor.script.mjs";
import { plan, readManifest } from "../../src/core/scripts/secrets/manifest.script.mjs";

const listing = `
Secret Key          Production  Development  Local  Preview  Specific Envs
BetterAuthSecret    ✓           ✓            ✓      ✗
GoogleClientSecret  ✗           ✗            ✗      ✗        staging
OldSecret           ✓           ✗            ✗      ✗
`;

test("parses set marks per type and env-specific overrides", () => {
  const s = parseSecretList(listing);
  assert.deepEqual([...s.get("BetterAuthSecret").types], ["production", "development", "local"]);
  assert.deepEqual([...s.get("GoogleClientSecret").types], []);
  assert.deepEqual([...s.get("GoogleClientSecret").envs], ["staging"]);
});

test("refuses output it does not recognise", () => {
  assert.throws(() => parseSecretList("something else"));
});

test("reports declared-but-unset and stored-but-undeclared names", () => {
  const stored = parseSecretList(listing);
  const declared = new Set(["BetterAuthSecret", "GoogleClientSecret", "AppleTeamId"]);
  assert.deepEqual(compareSecrets(declared, stored, { type: "development" }), {
    missing: ["AppleTeamId", "GoogleClientSecret"],
    undeclared: ["OldSecret"],
  });
  // The staging override counts for the staging environment.
  assert.deepEqual(
    compareSecrets(declared, stored, { type: "development", env: "staging" }).missing,
    ["AppleTeamId"],
  );
});

// ---- the box deploy identity's /box/deploy folder is in its own Infisical project (ACA-2851 r6) ----

const BOX_PROJECT = "academorix-box-deploy";

test("the doctor lists /box/deploy from the project academorix-box-deploy and everything else from the default project", async () => {
  const m = await readManifest();
  const folders = foldersOf(plan(m, { env: "staging" }));
  assert.ok(folders.some((f) => f.project === BOX_PROJECT && f.path === "/box/deploy"));
  assert.ok(folders.some((f) => f.project === "" && f.path === "/ci"));
  assert.equal(
    folders.filter((f) => f.path === "/box/deploy" && f.project !== BOX_PROJECT).length,
    0,
  );

  const asked = [];
  const list = async (q) => {
    asked.push(q);
    return { ok: true, names: new Map() };
  };
  const env = { INFISICAL_PROJECT_ID: "fake-default-project", INFISICAL_TOKEN: "fake-token" };
  const found = await listFolders(m, "staging", folders, "/nonexistent", { list, env });
  const box = asked.find((q) => q.path === "/box/deploy");
  const ci = asked.find((q) => q.path === "/ci");
  // By slug: the default project's id never stands in for it.
  assert.deepEqual(box.project, { workspaceSlug: BOX_PROJECT });
  assert.deepEqual(ci.project, { workspaceId: "fake-default-project" });
  assert.equal(box.env, "staging");
  assert.ok(found.has(folderKey(BOX_PROJECT, "/box/deploy")));
  assert.ok(found.has("/ci"));
  assert.equal(found.has("/box/deploy"), false);
  assert.equal(asked.filter((q) => q.path === "/box/deploy").length, 1);
});

test("the doctor asks the production folder of the box deploy project with the prod Infisical environment, and takes its id from the variable when set", async () => {
  const m = await readManifest();
  const asked = [];
  const list = async (q) => {
    asked.push(q);
    return { ok: true, names: new Map() };
  };
  const env = {
    INFISICAL_PROJECT_SLUG: "fake-default-slug",
    INFISICAL_PROJECT_ID_ACADEMORIX_BOX_DEPLOY: "fake-box-project-id",
  };
  await listFolders(
    m,
    "prod",
    [{ project: BOX_PROJECT, path: "/box/deploy" }, "/ci"],
    "/nonexistent",
    {
      list,
      env,
    },
  );
  assert.deepEqual(
    asked.map((q) => [q.path, q.env, q.project]),
    [
      ["/box/deploy", "prod", { workspaceId: "fake-box-project-id" }],
      ["/ci", "prod", { workspaceSlug: "fake-default-slug" }],
    ],
  );
});

test("a name missing from the box deploy project is a gap even when the default project has a /box/deploy folder with it", () => {
  const d = (name, env) => ({
    name,
    target: "runtime",
    at: "box1-deploy",
    as: name,
    region: "",
    path: "/box/deploy",
    project: BOX_PROJECT,
    infisicalEnv: env,
    minLength: 0,
    optional: false,
  });
  const infisical = new Map([
    ["/box/deploy", { ok: true, names: new Map([["DEPLOY_GUARD_TOKEN", null]]) }],
    [
      folderKey(BOX_PROJECT, "/box/deploy"),
      { ok: true, names: new Map([["ENCORE_CLIENT_ID", null]]) },
    ],
  ]);
  const results = assess([d("ENCORE_CLIENT_ID", "staging"), d("DEPLOY_GUARD_TOKEN", "staging")], {
    infisical,
    listings: new Map(),
  });
  assert.deepEqual(
    results.map((r) => [r.name, r.kind, r.gap]),
    [
      ["ENCORE_CLIENT_ID", "runtime", false],
      ["DEPLOY_GUARD_TOKEN", "missing-infisical", true],
    ],
  );
  assert.match(formatLine(results[0]), /\[Infisical academorix-box-deploy staging:\/box\/deploy\]/);
  // An unreadable project is an error that names the project's folder, not the default project's.
  const unreadable = assess([d("ENCORE_CLIENT_ID", "prod")], {
    infisical: new Map([["/box/deploy", { ok: true, names: new Map() }]]),
    listings: new Map(),
  });
  assert.deepEqual([unreadable[0].kind, unreadable[0].gap], ["infisical-error", true]);
  assert.match(unreadable[0].detail, /academorix-box-deploy:\/box\/deploy/);
});
