// Academorix file contract:
// Purpose: proves migrate.sh logs in as the admin user it is given (DB_ADMIN_USER: compose POSTGRES_USER, or the RDS master secret's username academorix_admin), never a hard-coded "postgres", refuses to start without one, and keeps every password off the command line (ACA-3137 go-live blocker C3).
// Boundary: no database: a stub `psql` first on PATH records its arguments and answers the runner's queries; nothing leaves the temp folder.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §4 step 4, infra/selfhost/RUNBOOK.md "Provision"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const MIGRATE = fileURLToPath(new URL("../../migrate.sh", import.meta.url));

/** Throwaway values, made per run: never a real credential. */
const ADMIN_PW = `admin-pw-${process.pid}-${Date.now()}`;
const APP_PW = `app-pw-${process.pid}-${Date.now()}`;

/**
 * Runs migrate.sh against a stub psql with a one-file plan.
 * @param env - the variables the caller sets (merged over a minimal PATH).
 * @returns exit status, stderr and the stub's call log (one line per psql call: `user=<-U> argv=<args>`).
 */
function runMigrate(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-migrate-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const log = join(dir, "psql.log");
  // The stub answers what the runner asks: the RLS check "f", every other -tAc query "0".
  writeFileSync(
    join(bin, "psql"),
    [
      "#!/bin/sh",
      'user=""; prev=""; q=""',
      'for a in "$@"; do',
      '  [ "$prev" = "-U" ] && user="$a"',
      '  [ "$prev" = "-tAc" ] && q="$a"',
      '  prev="$a"',
      "done",
      `printf 'user=%s argv=%s\\n' "$user" "$(printf '%s' "$*" | tr '\\n' ' ')" >> '${log}'`,
      "cat >/dev/null 2>&1 || true",
      'case "$q" in',
      "  *rolbypassrls*) echo f ;;",
      '  "") ;;',
      "  *) echo 0 ;;",
      "esac",
      "exit 0",
    ].join("\n"),
  );
  chmodSync(join(bin, "psql"), 0o755);
  const root = join(dir, "services");
  mkdirSync(join(root, "demo/migrations"), { recursive: true });
  writeFileSync(join(root, "demo/migrations/1_init.up.sql"), "SELECT 1;\n");
  const plan = join(dir, "migrations.tsv");
  writeFileSync(plan, "demo\t1\tdemo/migrations/1_init.up.sql\n");
  const r = spawnSync("sh", [MIGRATE], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: `${bin}:/usr/bin:/bin`,
      PGHOST: "db.invalid",
      MIGRATE_PLAN: plan,
      MIGRATE_ROOT: root,
      ...env,
    },
  });
  let calls = "";
  try {
    calls = readFileSync(log, "utf8");
  } catch {
    calls = "";
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls };
}

describe("migrate.sh admin login (C3: the RDS master user is not postgres)", () => {
  it("logs in as DB_ADMIN_USER for every admin call, never as postgres", () => {
    const r = runMigrate({
      DB_ADMIN_USER: "academorix_admin",
      DB_ADMIN_PASSWORD: ADMIN_PW,
      DB_APP_PASSWORD: APP_PW,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /migrate: admin academorix_admin, role academorix_app/);
    assert.match(r.stdout, /migrate: done, 1 applied, 1 databases/);
    const users = r.calls
      .trim()
      .split("\n")
      .map((l) => /^user=(\S*)/.exec(l)?.[1] ?? "");
    assert.ok(users.length > 5, "the stub saw the runner's calls");
    assert.ok(users.includes("academorix_admin"), "admin calls use DB_ADMIN_USER");
    assert.ok(users.includes("academorix_app"), "migrations run as the app role");
    assert.deepEqual(
      [...new Set(users)].sort(),
      ["academorix_admin", "academorix_app"],
      "no other login, postgres included",
    );
  });

  it("takes whatever admin name it is given (compose POSTGRES_USER)", () => {
    const r = runMigrate({
      DB_ADMIN_USER: "staging_admin",
      DB_ADMIN_PASSWORD: ADMIN_PW,
      DB_APP_PASSWORD: APP_PW,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.calls.includes("user=staging_admin "));
    assert.ok(!r.calls.includes("user=postgres "));
  });

  it("refuses to start without DB_ADMIN_USER, before any connection", () => {
    const r = runMigrate({ DB_ADMIN_PASSWORD: ADMIN_PW, DB_APP_PASSWORD: APP_PW });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /DB_ADMIN_USER is required/);
    assert.equal(r.calls, "", "no psql call without an admin user");
  });

  it("refuses without the admin password, and an admin name that is not [a-z0-9_]+ or the app role", () => {
    assert.equal(
      runMigrate({ DB_ADMIN_USER: "academorix_admin", DB_APP_PASSWORD: APP_PW }).status,
      2,
    );
    for (const bad of ["Admin-1", "x;drop", "academorix_app"]) {
      const r = runMigrate({
        DB_ADMIN_USER: bad,
        DB_ADMIN_PASSWORD: ADMIN_PW,
        DB_APP_PASSWORD: APP_PW,
      });
      assert.equal(r.status, 2, `${bad}: ${r.stderr}`);
      assert.equal(r.calls, "");
    }
  });

  it("never puts a password on a command line", () => {
    const r = runMigrate({
      DB_ADMIN_USER: "academorix_admin",
      DB_ADMIN_PASSWORD: ADMIN_PW,
      DB_APP_PASSWORD: APP_PW,
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.calls.includes(ADMIN_PW) && !r.calls.includes(APP_PW));
    assert.ok(!`${r.stdout}${r.stderr}`.includes(ADMIN_PW));
  });
});
