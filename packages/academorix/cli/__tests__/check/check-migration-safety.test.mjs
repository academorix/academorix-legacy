import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  analyse,
  analyseFiles,
  changedMigrations,
  report,
  statements,
} from "../../src/core/scripts/check/check-migration-safety.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../../../..");
const fx = (n) => join(here, "../fixtures/check/migration-safety-fixtures", n);
const read = (f) => readFileSync(f, "utf8");
const rules = (f) => analyse(read(fx(f)), f).map((x) => x.rule);
const cli = (...args) =>
  spawnSync(
    process.execPath,
    [join(here, "../../src/core/scripts/check/check-migration-safety.script.mjs"), ...args],
    {
      encoding: "utf8",
    },
  );

test("every advisory kind is reported, with its line, and none of them blocks", () => {
  const found = analyse(read(fx("warn-only.up.sql")), "warn-only.up.sql");
  assert.deepEqual(
    found.map((f) => [f.rule, f.line]),
    [
      ["alter-column-type", 3],
      ["add-column-not-null", 4],
      ["update", 6],
      ["delete", 7],
      ["add-constraint", 8],
      ["add-constraint", 9],
      ["create-index", 10],
      ["drop-not-null", 12],
      ["drop-policy", 13],
      ["create-trigger", 14],
      ["insert-select", 15],
    ],
  );
  assert.ok(found.every((f) => f.level === "WARN"));
  // The note says when the file sets app.bypass_rls, and when a constraint is NOT VALID.
  assert.match(found[2].note, /app\.bypass_rls/);
  assert.match(found[5].note, /NOT VALID/);
  // CREATE INDEX CONCURRENTLY and ADD COLUMN ... DEFAULT are not reported.
  const r = cli("--files", fx("warn-only.up.sql"));
  assert.equal(r.status, 0);
  assert.match(r.stdout, /11 risky statement\(s\), 0 blocked/);
});

test("DROP TABLE, DROP COLUMN, RENAME, TRUNCATE and DROP SCHEMA block (exit 1) without an allow comment", () => {
  const found = analyse(read(fx("block.up.sql")), "block.up.sql");
  assert.deepEqual(
    found.map((f) => [f.rule, f.level]),
    [
      ["drop-table", "BLOCK"],
      ["drop-column", "BLOCK"],
      ["rename", "BLOCK"],
      ["rename", "BLOCK"],
      ["truncate", "BLOCK"],
      ["drop-schema", "BLOCK"],
    ],
  );
  const r = cli("--files", fx("block.up.sql"));
  assert.equal(r.status, 1);
  assert.equal((r.stdout.match(/^BLOCK /gm) ?? []).length, 6);
});

test("an allow comment on the line above, with a reason, lets that statement through (exit 0)", () => {
  const r = cli("--files", fx("allowed.up.sql"));
  assert.equal(r.status, 0);
  assert.equal((r.stdout.match(/^ALLOWED /gm) ?? []).length, 3);
  assert.match(r.stdout, /allowed: the table was replaced/);
});

test("an allow comment that is not directly above the statement does not count", () => {
  assert.equal(cli("--files", fx("allow-not-adjacent.up.sql")).status, 1);
  const noReason = analyse("-- migration-safety: allow\nDROP TABLE x;", "x.sql");
  assert.equal(report(noReason).code, 1);
});

test("comments and string literals are ignored; a DO block is read; a table made by the file is new", () => {
  assert.deepEqual(rules("noise.up.sql"), ["drop-column"]);
});

test("a table made by an earlier file of the same folder is new; other tables are existing", () => {
  const files = [fx("chain/1_create.up.sql"), fx("chain/2_change.up.sql")];
  const both = analyseFiles(files, read).map((f) => [f.rule, f.line]);
  assert.deepEqual(both, [["update", 3]]); // only old_reports
  const alone = analyseFiles([files[1]], read).map((f) => [f.rule, f.line]);
  assert.deepEqual(alone, [
    ["update", 1],
    ["create-index", 2],
    ["update", 3],
  ]);
});

test("statements() reads comments, quotes and dollar quotes", () => {
  const s = statements("-- c\nSELECT 1; /* x; */ SELECT ';' ;\nDO $$ BEGIN PERFORM 1; END $$;");
  assert.equal(s.length, 3);
  assert.equal(s[2].line, 3);
});

test("the real 87 migrations between main (9d938ae1c) and the base: flagged, none blocked", () => {
  try {
    execFileSync("git", ["cat-file", "-e", "9d938ae1c^{commit}"], { cwd: repo, stdio: "ignore" });
    execFileSync("git", ["cat-file", "-e", "9d9d846a9^{commit}"], { cwd: repo, stdio: "ignore" });
  } catch {
    return; // a shallow clone without that history: the fixtures above carry the test
  }
  const files = execFileSync(
    "git",
    [
      "diff",
      "--name-only",
      "--diff-filter=A",
      "9d938ae1c",
      "9d9d846a9",
      "--",
      "*/migrations/*.sql",
    ],
    { cwd: repo, encoding: "utf8" },
  )
    .split("\n")
    .filter(Boolean);
  assert.equal(files.length, 87);
  const show = (f) =>
    execFileSync("git", ["show", `9d9d846a9:${f}`], { cwd: repo, encoding: "utf8" });
  const findings = analyseFiles(files, show);
  assert.equal(report(findings).code, 0);
  assert.ok(findings.every((f) => f.level === "WARN"));
  const hit = new Set(
    findings.map((f) =>
      f.file
        .replace(/^services\//, "")
        .replace(/\/migrations\//, "/")
        .replace(/\.up\.sql$/, ""),
    ),
  );
  // The flagged groups of handover/reports/main-merge-consequences-2026-11-17.md, section 4.
  for (const f of [
    "platform/tenancy/43_tenant_region_ids",
    "platform/support/7_operator_capabilities_trail",
    "platform/ai/4_ai_credits",
    "platform/ai/8_ai_bedrock_region",
    "platform/ai/9_ai_usage_side_task_step",
    "academy/people/17_athlete_facts_seq",
    "academy/people/18_athlete_facts_published",
    "money/commerce/43_billing_day1_charge_safety",
    "money/commerce/45_payment_pending_deferred_mark",
    "platform/identity/28_realm_sessions",
    "care/safety/5_case_without_athlete",
    "care/safety/8_emergency_notified",
    "platform/notifications/17_background_job_resume",
    "platform/files/8_file_reuse",
  ])
    assert.ok(hit.has(f), `${f} is flagged`);
  // changedMigrations reads the same range with git diff.
  assert.ok(Array.isArray(changedMigrations("HEAD", repo)));
});
