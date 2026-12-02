// Academorix file contract:
// Purpose: proves the structure rewriters never rewrite a migration file (`**/migrations/*.sql`, ACA-2958 C4: Window B re-pointed paths in the comments of 34 applied migrations, so the deploy roll ledger recorded new SHA-256s for files production already applied): the helper matches a migration file in both layouts and nothing else; the transplant (`structure replay --onto`) carries a migration development added or changed as development's bytes, its old-layout comment paths untouched, and lists a both-changed one; the services path-string pass and the apps / docs string passes skip it; the standalone move script never reads a .sql file; and every other rewriter module asks isFrozenRecordPath (no rewriter asks the legal-record helper alone).
// Boundary: builds throwaway git repositories and folders under the OS temp directory; never touches the real repository (its sources are only read).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md (structure commands)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  frozenRecordKind,
  isFrozenRecordPath,
  isMigrationFilePath,
} from "../../src/core/structure/functions/migration-record.function.mjs";
import { transplant } from "../../src/core/structure/functions/replay-onto.function.mjs";
import { rewritePathStrings } from "../../src/core/structure/functions/services-apply.function.mjs";
import { skipFile as appsSkipFile } from "../../src/core/structure/codemods/rules/functions/apps.function.mjs";
import { skipFile as docsSkipFile } from "../../src/core/structure/codemods/rules/functions/docs.function.mjs";

const cliRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const root = mkdtempSync(join(tmpdir(), "migration-record-"));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;

const git = (repo, ...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

const write = (repo, files) => {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), t);
  }
  git(repo, "add", "-A");
};

const OLD_MIG = "services/platform/config/migrations";
const NEW_MIG = "services/platform/config/src/database/migrations";

test("a migration file is recognised in both layouts, and only a .sql file inside a migrations folder", () => {
  assert.equal(isMigrationFilePath(`${OLD_MIG}/4_deploy_roll_ledger.up.sql`), true);
  assert.equal(isMigrationFilePath(`${NEW_MIG}/4_deploy_roll_ledger.up.sql`), true);
  assert.equal(isMigrationFilePath("./migrations/1_init.up.sql"), true);
  assert.equal(isMigrationFilePath("migrations/1_init.up.sql"), true);
  assert.equal(isMigrationFilePath(`${NEW_MIG}/legacy/1_init.up.sql`), true, "at any depth below");
  assert.equal(isMigrationFilePath("services/platform/config/src/database/database.ts"), false);
  assert.equal(isMigrationFilePath(`${NEW_MIG}/README.md`), false, "only the SQL is history");
  assert.equal(isMigrationFilePath("docs/migrations.md"), false);
  assert.equal(
    isMigrationFilePath("services/x/seed/seed.sql"),
    false,
    "a .sql file outside migrations/",
  );
  assert.equal(isMigrationFilePath("services/x/my-migrations/1.sql"), false);
  assert.equal(isMigrationFilePath(undefined), false);
  // the umbrella every rewriter asks: migrations and legal record folders, nothing else
  assert.equal(isFrozenRecordPath(`${NEW_MIG}/5_deploy_roll_retires.up.sql`), true);
  assert.equal(isFrozenRecordPath("docs/legal/v1.0.2/CHANGES.md"), true);
  assert.equal(isFrozenRecordPath("services/platform/config/src/modules/deploy/rolls.ts"), false);
  assert.equal(frozenRecordKind(`${NEW_MIG}/4_x.up.sql`), "applied migration");
  assert.equal(frozenRecordKind("docs/legal/v2.2/README.md"), "legal record");
  assert.equal(frozenRecordKind("app/src/x.ts"), null);
});

test("transplant: a migration is carried as development's bytes, its comment paths never re-pointed", () => {
  const repo = join(root, `r${(n += 1)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "migration test");
  git(repo, "config", "user.email", "migration-test@example.invalid");
  const FOUR = `-- the roll ledger: deploy paths (tools/box/academorix-deploy, tools/scripts/deploy-backend.sh) append one record\nCREATE TABLE deploy_rolls (id BIGINT PRIMARY KEY);\n`;
  write(repo, {
    "tools/box/academorix-deploy": "#!/bin/sh\necho deploy\n",
    "tools/scripts/deploy-backend.sh": "#!/bin/sh\necho backend\n",
    [`${OLD_MIG}/3_config.up.sql`]: "-- config rows\nCREATE TABLE config (k TEXT);\n",
    [`${OLD_MIG}/4_deploy_roll_ledger.up.sql`]: FOUR,
    "services/platform/config/rolls.ts":
      'export const script = "tools/scripts/deploy-backend.sh";\n',
  });
  git(repo, "commit", "-q", "-m", "base");
  const base = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "dev");
  // development adds a migration whose comment names the old paths, and (a slip, but it happens) edits an old one
  const FIVE = `-- retires (tools/scripts/deploy-backend.sh writes them; see ${OLD_MIG}/4_deploy_roll_ledger.up.sql)\nCREATE TABLE deploy_retires (id BIGINT PRIMARY KEY);\n`;
  const FOUR_DEV = `${FOUR}-- note: tools/box/academorix-deploy also retires\n`;
  write(repo, {
    [`${OLD_MIG}/5_deploy_roll_retires.up.sql`]: FIVE,
    [`${OLD_MIG}/4_deploy_roll_ledger.up.sql`]: FOUR_DEV,
  });
  git(repo, "commit", "-q", "-m", "development");
  const to = git(repo, "rev-parse", "HEAD");
  // the restructure moves the tools and the migrations, and (the Window B defect) re-points a comment in migration 4
  git(repo, "checkout", "-q", "-b", "restructured", base);
  mkdirSync(join(repo, "services/platform/config/src/database"), { recursive: true });
  git(repo, "mv", OLD_MIG, NEW_MIG);
  mkdirSync(join(repo, "cli/scripts/box"), { recursive: true });
  mkdirSync(join(repo, "cli/scripts/deploy"), { recursive: true });
  git(repo, "mv", "tools/box/academorix-deploy", "cli/scripts/box/academorix-deploy");
  git(repo, "mv", "tools/scripts/deploy-backend.sh", "cli/scripts/deploy/deploy-backend.sh");
  write(repo, {
    [`${NEW_MIG}/4_deploy_roll_ledger.up.sql`]: FOUR.replace(
      "tools/box/academorix-deploy, tools/scripts/deploy-backend.sh",
      "cli/scripts/box/academorix-deploy, cli/scripts/deploy/deploy-backend.sh",
    ),
    "services/platform/config/rolls.ts":
      'export const script = "cli/scripts/deploy/deploy-backend.sh";\n',
  });
  git(repo, "commit", "-q", "-m", "restructure");
  const onto = git(repo, "rev-parse", "HEAD");
  const r = transplant({ repoRoot: repo, onto, from: base, to });
  const at = (p) => r.files.find((f) => f.path === p);
  assert.equal(
    at(`${OLD_MIG}/5_deploy_roll_retires.up.sql`).dest,
    `${NEW_MIG}/5_deploy_roll_retires.up.sql`,
    "a new migration is placed beside its folder's files",
  );
  assert.equal(
    readFileSync(join(repo, NEW_MIG, "5_deploy_roll_retires.up.sql"), "utf8"),
    FIVE,
    "a new migration is development's bytes: no path in its comments re-pointed",
  );
  assert.equal(
    readFileSync(join(repo, NEW_MIG, "4_deploy_roll_ledger.up.sql"), "utf8"),
    FOUR_DEV,
    "both sides changed a migration: development's bytes win whole, the restructure's re-pointing is gone",
  );
  assert.ok(
    r.spots.some(
      (s) => s.file === `${NEW_MIG}/4_deploy_roll_ledger.up.sql` && s.kind === "applied migration",
    ),
    "the both-changed migration is listed",
  );
  assert.equal(
    r.rewrites.some((w) => isMigrationFilePath(w.file)),
    false,
    "no rewrite lands in a migration file",
  );
});

test("the services path-string pass leaves a migration file as written", () => {
  const repo = join(root, `s${(n += 1)}`);
  const TEXT = "-- reads platform/config/rolls.ts\nSELECT 1;\n";
  const files = {
    "packages/kit/migrations/1_init.up.sql": TEXT,
    "packages/kit/notes.md": "see platform/config/rolls.ts\n",
  };
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), t);
  }
  const changed = rewritePathStrings(repo, [
    {
      old: "services/platform/config/rolls.ts",
      next: "services/platform/config/src/rolls.ts",
    },
  ]);
  assert.deepEqual(changed, ["packages/kit/notes.md"], "the control file is rewritten");
  assert.equal(readFileSync(join(repo, "packages/kit/migrations/1_init.up.sql"), "utf8"), TEXT);
});

test("the apps and docs string passes skip a migration file", () => {
  assert.equal(appsSkipFile(`${NEW_MIG}/4_deploy_roll_ledger.up.sql`), true);
  assert.equal(docsSkipFile(`${NEW_MIG}/4_deploy_roll_ledger.up.sql`), true);
  assert.equal(appsSkipFile("apps/academorix/console/src/app.tsx"), false);
});

/** Every rewriter module of the structure tool (the ones that rewrite text in files they did not write themselves). */
const REWRITERS = [
  "src/core/structure/functions/replay-onto.function.mjs",
  "src/core/structure/functions/docs-apply.function.mjs",
  "src/core/structure/functions/packages-apply.function.mjs",
  "src/core/structure/functions/services-products.function.mjs",
  "src/core/structure/functions/services-apply.function.mjs",
  "src/core/structure/functions/tools-apply.function.mjs",
  "src/core/structure/codemods/rules/functions/apps.function.mjs",
  "src/core/structure/codemods/rules/functions/docs.function.mjs",
  "src/core/scripts/structure/codemods/recut.script.mjs",
  "src/core/scripts/structure/product-move.script.mjs",
];

test("the move script (standalone: tests copy it alone into a fixture repository) never reads a .sql file", () => {
  const text = readFileSync(
    join(cliRoot, "src/core/scripts/structure/codemods/move.script.mjs"),
    "utf8",
  );
  assert.match(
    text,
    /if \(!CODE\.test\(oldFile\) && !MD\.test\(oldFile\) && !DATA\.test\(oldFile\)\) continue;/,
    "it rewrites code, data and Markdown files only",
  );
  for (const name of ["CODE", "MD", "DATA"]) {
    const literal = new RegExp(`^const ${name} = /(.+)/([a-z]*);$`, "m").exec(text);
    assert.ok(literal, `${name} is a regular expression literal`);
    const re = new RegExp(literal[1], literal[2]);
    assert.equal(
      re.test(`${NEW_MIG}/4_deploy_roll_ledger.up.sql`),
      false,
      `${name} never matches a migration`,
    );
  }
});

test("every structure rewriter asks isFrozenRecordPath, and none asks the legal-record helper alone", () => {
  for (const rel of REWRITERS) {
    const text = readFileSync(join(cliRoot, rel), "utf8");
    assert.match(
      text,
      /from "[./]+(?:structure\/)?functions\/migration-record\.function\.mjs"|from "\.\/migration-record\.function\.mjs"/,
      `${rel} imports the migration-record helper`,
    );
    assert.match(text, /\b(?:isFrozenRecordPath|frozenRecordKind)\(/, `${rel} asks it`);
  }
  // a later rewriter that skips legal records only would rewrite migrations again: the legal helper is asked only
  // through isFrozenRecordPath
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
    );
  const own = new Set([
    "src/core/structure/functions/legal-record.function.mjs",
    "src/core/structure/functions/migration-record.function.mjs",
  ]);
  const legalOnly = [
    ...walk(join(cliRoot, "src/core/structure")),
    ...walk(join(cliRoot, "src/core/scripts/structure")),
  ]
    .filter((f) => f.endsWith(".mjs"))
    .map((f) => relative(cliRoot, f))
    .filter((f) => !own.has(f))
    .filter((f) => /\bisLegalRecordPath\b/.test(readFileSync(join(cliRoot, f), "utf8")));
  assert.deepEqual(legalOnly, []);
});
