// Academorix file contract:
// Purpose: proves the frozen-records gate (ACA-2958 C4 m2): the checked-in manifest pins every migration and legal record file of the repository, migration 4 of platform/config at the SHA-256 deploy-retire.test.ts pins; on a planted tree, one changed byte of an old migration (even in a comment), a removed or renamed one, an unpinned file below the pinned set, a changed legal record and a pin edited away against the base all fail, while a new numbered migration and a new legal version pass; --write pins new files only and never re-pins a changed one.
// Boundary: builds throwaway trees and git repositories under the OS temp directory; never writes to the real repository (its files are only read).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  MANIFEST_PATH,
  compareManifests,
  compareRecords,
  manifestOf,
  parseManifest,
  renderManifest,
  runFrozenRecords,
  treeRecords,
} from "../../src/core/scripts/check/check-frozen-records.script.mjs";

const repo = fileURLToPath(new URL("../../../../..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "frozen-records-"));
after(() => rmSync(scratch, { recursive: true, force: true }));
let n = 0;

const CONFIG = "services/platform/config/src/database/migrations";
const LEGAL = "apps/academorix/docs/src/internal/policies/legal";
/** A throwaway repository's git: no global or system config (no hooks, no signing), a fixed author. */
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
/** No git in a planted tree: the base is never resolved there unless a test makes it a repository. */
const noGit = () => ({ status: 1, stdout: "" });

const write = (root, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
};

/** A planted tree: two applied config migrations (1 and 3, number 2 never existed), one legal version, pinned. */
const planted = () => {
  const root = join(scratch, `tree-${++n}`);
  write(root, {
    [`${CONFIG}/1_config.up.sql`]:
      "-- services/platform/config: the first table\nCREATE TABLE a (id int);\n",
    [`${CONFIG}/3_ledger.up.sql`]: "CREATE TABLE b (id int);\n",
    [`${CONFIG}/3_ledger.down.sql`]: "DROP TABLE b;\n",
    "services/id/identity/src/database/migrations/1_users.up.sql": "CREATE TABLE users (id int);\n",
    [`${LEGAL}/v1.0/terms.en.md`]: "# Terms\n",
    [`${LEGAL}/v1.0/SHA256SUMS`]: "00  terms.en.md\n",
    [`${LEGAL}/drafts/next.md`]: "a draft is not a record\n",
  });
  const r = runFrozenRecords({ root, write: true, git: noGit });
  assert.equal(r.code, 0, r.lines.join("\n"));
  return root;
};
const check = (root, o = {}) => runFrozenRecords({ root, git: noGit, ...o });

test("the repository: the checked-in manifest pins every migration and legal record file, and the tree matches it", () => {
  const manifest = parseManifest(readFileSync(join(repo, MANIFEST_PATH), "utf8"));
  const tree = treeRecords(repo);
  assert.deepEqual(tree.problems, []);
  const { problems, added } = compareRecords({ manifest, tree });
  assert.deepEqual(problems, []);
  assert.deepEqual(added, [], "every migration and legal record file is pinned");
  const now = manifestOf(tree);
  assert.deepEqual(manifest.migrations, now.migrations);
  assert.deepEqual(manifest.legal, now.legal);
  assert.ok(Object.keys(manifest.migrations).length >= 47, "every database's migrations");
  assert.deepEqual(Object.keys(manifest.legal).sort(), [
    "v1.0",
    "v1.0.1",
    "v1.0.2",
    "v1.0.3",
    "v1.0.4",
    "v1.0.5",
    "v1.0.6",
    "v2.2",
    "v2.2.1",
  ]);
  // A service keeps development's key across the Window B move (migration-order-lib serviceOf).
  assert.ok(manifest.migrations["platform/identity"], "id/identity is pinned as platform/identity");
});

test("the repository: migration 4 of platform/config is pinned at the SHA-256 deploy-retire.test.ts pins (production's ledger)", () => {
  const retire = readFileSync(
    join(repo, "services/platform/config/src/__tests__/deploy-retire.test.ts"),
    "utf8",
  );
  const four = /const FOUR_SHA256 = "([0-9a-f]{64})"/.exec(retire)?.[1];
  assert.ok(four, "deploy-retire.test.ts pins migration 4");
  const manifest = parseManifest(readFileSync(join(repo, MANIFEST_PATH), "utf8"));
  assert.equal(manifest.migrations["platform/config"]["4_deploy_roll_ledger.up.sql"], four);
});

test("planted: the untouched tree passes", () => {
  const r = check(planted());
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.match(
    r.lines[0],
    /ok \(4 migration file\(s\) in 2 service\(s\), 2 legal record file\(s\) in 1 version\(s\); 0 new/,
  );
});

test("planted: one changed byte of an old migration fails, even in a comment", () => {
  const root = planted();
  const p = join(root, CONFIG, "1_config.up.sql");
  writeFileSync(
    p,
    readFileSync(p, "utf8").replace("services/platform/config", "services/platform/konfig"),
  );
  const r = check(root);
  assert.equal(r.code, 1);
  assert.match(r.lines.join("\n"), /1_config\.up\.sql: the bytes of an applied migration changed/);
});

test("planted: a trailing newline added to an old migration fails", () => {
  const root = planted();
  const p = join(root, CONFIG, "3_ledger.up.sql");
  writeFileSync(p, `${readFileSync(p, "utf8")}\n`);
  assert.equal(check(root).code, 1);
});

test("planted: a new numbered migration above the pinned set passes (and is listed as not pinned yet)", () => {
  const root = planted();
  write(root, { [`${CONFIG}/4_new.up.sql`]: "CREATE TABLE c (id int);\n" });
  const r = check(root);
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.match(r.lines.join("\n"), /1 new, not pinned yet/);
  assert.match(r.lines.join("\n"), /4_new\.up\.sql/);
});

test("planted: a new service's migrations pass", () => {
  const root = planted();
  write(root, { "services/new/thing/src/database/migrations/1_init.up.sql": "SELECT 1;\n" });
  assert.equal(check(root).code, 0);
});

test("planted: an unpinned migration numbered at or below the pinned set fails", () => {
  const root = planted();
  write(root, { [`${CONFIG}/2_inserted.up.sql`]: "CREATE TABLE z (id int);\n" });
  const r = check(root);
  assert.equal(r.code, 1);
  assert.match(
    r.lines.join("\n"),
    /2_inserted\.up\.sql: not pinned, but numbered at or below platform\/config's pinned migrations \(highest 3\)/,
  );
});

test("planted: a removed or renamed old migration fails", () => {
  const root = planted();
  rmSync(join(root, CONFIG, "3_ledger.down.sql"));
  const r = check(root);
  assert.equal(r.code, 1);
  assert.match(
    r.lines.join("\n"),
    /platform\/config\/3_ledger\.down\.sql: a pinned migration is missing/,
  );
});

test("planted: a moved migrations folder keeps its pins (keys are service keys, not paths)", () => {
  const root = planted();
  // id/identity in Window B's layout and platform/identity in development's are one service.
  const from = join(root, "services/id/identity/src/database/migrations/1_users.up.sql");
  const text = readFileSync(from, "utf8");
  rmSync(join(root, "services/id"), { recursive: true });
  write(root, { "services/platform/identity/migrations/1_users.up.sql": text });
  const r = check(root);
  assert.equal(r.code, 0, r.lines.join("\n"));
});

test("planted: a changed legal record file fails; a new legal version and a draft pass", () => {
  const root = planted();
  write(root, {
    [`${LEGAL}/v1.1/terms.en.md`]: "# Terms 1.1\n",
    [`${LEGAL}/drafts/next.md`]: "a draft changes freely\n",
  });
  assert.equal(check(root).code, 0);
  write(root, { [`${LEGAL}/v1.0/terms.en.md`]: "# Terms!\n" });
  const r = check(root);
  assert.equal(r.code, 1);
  assert.match(
    r.lines.join("\n"),
    /v1\.0\/terms\.en\.md: the bytes of a published legal record changed/,
  );
});

test("planted: --write pins new files only and refuses to re-pin a changed one", () => {
  const root = planted();
  write(root, { [`${CONFIG}/4_new.up.sql`]: "CREATE TABLE c (id int);\n" });
  const w = runFrozenRecords({ root, write: true, git: noGit });
  assert.equal(w.code, 0, w.lines.join("\n"));
  const manifest = parseManifest(readFileSync(join(root, MANIFEST_PATH), "utf8"));
  assert.ok(manifest.migrations["platform/config"]["4_new.up.sql"]);
  const before = readFileSync(join(root, MANIFEST_PATH), "utf8");
  write(root, { [`${CONFIG}/1_config.up.sql`]: "-- rewritten\nCREATE TABLE a (id int);\n" });
  const refused = runFrozenRecords({ root, write: true, git: noGit });
  assert.equal(refused.code, 1);
  assert.match(refused.lines.join("\n"), /--write refused/);
  assert.equal(
    readFileSync(join(root, MANIFEST_PATH), "utf8"),
    before,
    "the manifest is unchanged",
  );
});

test("planted: a missing manifest fails", () => {
  const root = planted();
  rmSync(join(root, MANIFEST_PATH));
  assert.equal(check(root).code, 1);
});

test("planted git repository: a pin edited away by hand with the file fails against the base; an added pin passes", () => {
  const root = planted();
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", env: GIT_ENV }).trim();
  git("init", "-q", "-b", "development");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  // A new migration pinned with --write: the base's pins survive.
  write(root, { [`${CONFIG}/4_new.up.sql`]: "CREATE TABLE c (id int);\n" });
  assert.equal(runFrozenRecords({ root, write: true }).code, 0);
  const ok = runFrozenRecords({ root, base: "development" });
  assert.equal(ok.code, 0, ok.lines.join("\n"));
  assert.match(ok.lines.join("\n"), /every pin of development [0-9a-f]{10} kept/);
  // The file and its pin changed together: the tree matches the manifest, the base still refuses it.
  const p = join(root, CONFIG, "1_config.up.sql");
  writeFileSync(p, "-- moved\nCREATE TABLE a (id int);\n");
  const file = join(root, MANIFEST_PATH);
  const manifest = parseManifest(readFileSync(file, "utf8"));
  manifest.migrations["platform/config"]["1_config.up.sql"] = manifestOf(
    treeRecords(root),
  ).migrations["platform/config"]["1_config.up.sql"];
  writeFileSync(file, renderManifest(manifest));
  const r = runFrozenRecords({ root, base: "development" });
  assert.equal(r.code, 1);
  assert.match(r.lines.join("\n"), /the pin of platform\/config\/1_config\.up\.sql was changed/);
  // An explicit base that does not resolve fails; never a silent pass.
  assert.equal(runFrozenRecords({ root, base: "no-such-branch" }).code, 1);
});

test("the manifest is sha256sum-shaped text: one pin per line, hash first; a malformed line fails the gate", () => {
  const root = planted();
  const text = readFileSync(join(root, MANIFEST_PATH), "utf8");
  assert.match(text, /^[0-9a-f]{64} {2}migrations\/platform\/config\/1_config\.up\.sql$/m);
  assert.match(text, /^[0-9a-f]{64} {2}legal\/v1\.0\/terms\.en\.md$/m);
  assert.deepEqual(parseManifest(renderManifest(parseManifest(text))), parseManifest(text));
  writeFileSync(join(root, MANIFEST_PATH), `${text}not a pin\n`);
  const r = check(root);
  assert.equal(r.code, 1);
  assert.match(r.lines.join("\n"), /is not `<sha256> {2}<migrations\|legal>\/<group>\/<file>`/);
  assert.throws(
    () => parseManifest(`${"a".repeat(64)}  legal/v1/x\n${"b".repeat(64)}  legal/v1/x\n`),
    /pinned twice/,
  );
});

test("compareManifests: a dropped pin and a changed pin are both problems", () => {
  const base = {
    migrations: { "a/b": { "1_x.up.sql": "1".repeat(64) } },
    legal: { "v1.0": { "t.md": "2".repeat(64) } },
  };
  assert.deepEqual(compareManifests(base, base), []);
  assert.equal(compareManifests(base, { migrations: {}, legal: base.legal }).length, 1);
  assert.equal(
    compareManifests(base, {
      migrations: base.migrations,
      legal: { "v1.0": { "t.md": "3".repeat(64) } },
    }).length,
    1,
  );
});
