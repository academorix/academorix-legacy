// The copy scripts' exit codes, with fake `infisical`, `gh`, `pnpm` (wrangler) and `eas` on PATH and fake values
// only: a name that could not be read, is empty, is too short or could not be written fails the run; an optional
// name left empty does not; no value is ever printed; sync.sh refuses SECRETS_SYNC_CONFIRM in CI before it asks
// anything.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { HERE, repoRoot } from "../../src/core/scripts/secrets/manifest.script.mjs";

const FAKE = "fake-value-for-tests-only-0123456789abcdef";
const SHORT = "fake-short";
const dir = mkdtempSync(join(tmpdir(), "sync-scripts-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const bin = join(dir, "bin");
mkdirSync(bin);

function fake(name, body) {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}
// infisical secrets get NAME …: *GOOD* a long value, SHORT* a short one, EMPTY* nothing, anything else not found.
fake(
  "infisical",
  `printf '%s\\n' "$*" >> "$FAKE_LOG"
case "$3" in
  *GOOD*) printf '%s' "${FAKE}" ;;
  SHORT*) printf '%s' "${SHORT}" ;;
  EMPTY*) ;;
  *) echo "Secret not found" >&2; exit 1 ;;
esac`,
);
// The writers read the value on stdin (gh, wrangler) or --value= (eas) and record its length only; a name
// starting FAILWRITE is refused.
const writer = (
  nameArg,
) => `case "${nameArg}" in FAILWRITE*) echo "refused by the fake" >&2; exit 1 ;; esac
v="$(cat)"; printf '%s %s\\n' "${nameArg}" "\${#v}" >> "$FAKE_WRITES"`;
fake("gh", writer("$3"));
fake("pnpm", writer("$5"));
fake(
  "eas",
  `for a in "$@"; do case "$a" in --value=*) v="\${a#--value=}" ;; esac; done
case "$4" in FAILWRITE*) exit 1 ;; esac
printf '%s %s\\n' "$4" "\${#v}" >> "$FAKE_WRITES"`,
);

function run(script, args, extra = {}) {
  const log = join(dir, `log-${Math.random().toString(36).slice(2)}`);
  const writes = join(dir, `writes-${Math.random().toString(36).slice(2)}`);
  writeFileSync(log, "");
  writeFileSync(writes, "");
  const r = spawnSync("bash", [join(HERE, script), ...args], {
    cwd: repoRoot(),
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: dir,
      INFISICAL_PROJECT_ID: "fake-project",
      FAKE_LOG: log,
      FAKE_WRITES: writes,
      EAS_PROJECT_DIR: dir,
      ...extra,
    },
  });
  const out = `${r.stdout}${r.stderr}`;
  for (const v of [FAKE, SHORT]) assert.equal(out.includes(v), false, `${script} printed a value`);
  return { ...r, out, log: readFileSync(log, "utf8"), writes: readFileSync(writes, "utf8") };
}

test("GitHub: every name written exits 0, the value on stdin; a missing, empty or refused name exits 1", () => {
  const ok = run("sync-to-github.sh", ["staging", "env:staging", "GOOD_A", "GOOD_B"]);
  assert.equal(ok.status, 0, ok.out);
  assert.equal(ok.writes, `GOOD_A ${FAKE.length}\nGOOD_B ${FAKE.length}\n`);
  assert.match(ok.log, /secrets get GOOD_A --projectId=fake-project --env=staging --path=\/ci/);

  for (const name of ["NOPE", "EMPTY_A", "FAILWRITE_GOOD"]) {
    const r = run("sync-to-github.sh", ["staging", "repo", "GOOD_A", name]);
    assert.equal(r.status, 1, `${name}: ${r.out}`);
    assert.match(r.writes, /^GOOD_A /, "the other names are still written");
  }
  assert.match(run("sync-to-github.sh", ["staging", "repo", "NOPE"]).out, /Secret not found/);
});

test("an optional name left empty is left as it is and does not fail the run", () => {
  const r = run("sync-to-github.sh", ["prod", "repo", "GOOD_A", "EMPTY_GA"], {
    OPTIONAL_NAMES: "EMPTY_GA OTHER",
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /optional EMPTY_GA .*left as it is/);
  const eas = run("sync-to-eas.sh", ["EMPTY_GA"], {
    OPTIONAL_NAMES: "EMPTY_GA",
    EAS_ENV_MAP: "preview:staging",
  });
  assert.equal(eas.status, 0, eas.out);
  assert.equal(run("sync-to-eas.sh", ["EMPTY_GA"], { EAS_ENV_MAP: "preview:staging" }).status, 1);
});

test("Worker: a short value is refused, MIN_LENGTH must be a plain whole number, a failed write exits 1", () => {
  const args = ["staging", "--worker", "academorix-web-staging", "--path", "/services/backend"];
  const ok = run("sync-to-worker.sh", [...args, "GOOD_EDGE:EDGE_BINDING"], { MIN_LENGTH: "32" });
  assert.equal(ok.status, 0, ok.out);
  assert.equal(ok.writes, `EDGE_BINDING ${FAKE.length}\n`);

  const short = run("sync-to-worker.sh", [...args, "SHORT_EDGE"], { MIN_LENGTH: "32" });
  assert.equal(short.status, 1, short.out);
  assert.match(short.out, /refused +SHORT_EDGE/);
  assert.equal(short.writes, "");

  for (const bad of ["08", "1+1", "a[$(id)]"])
    assert.equal(run("sync-to-worker.sh", [...args, "GOOD_A"], { MIN_LENGTH: bad }).status, 2, bad);
  assert.equal(run("sync-to-worker.sh", [...args, "FAILWRITE_GOOD"]).status, 1);
});

test("Worker: the operator form reads /apps/operator into the Ops Worker; its four names by default", () => {
  const ok = run("sync-to-worker.sh", ["staging", "staging", "operator", "GOOD_A"]);
  assert.equal(ok.status, 0, ok.out);
  assert.equal(ok.writes, `GOOD_A ${FAKE.length}\n`);
  assert.match(
    ok.log,
    /secrets get GOOD_A --projectId=fake-project --env=staging --path=\/apps\/operator/,
  );
  assert.match(ok.out, /worker academorix-operator staging/);

  const all = run("sync-to-worker.sh", ["prod", "", "operator"]);
  assert.equal(all.status, 1, all.out);
  for (const n of [
    "CF_ACCESS_AUD_OPS",
    "CF_ACCESS_TEAM_DOMAIN",
    "CF_ACCESS_AUD_OPS_ONLINE",
    "OPS_CLAIM_SECRET",
  ])
    assert.match(all.log, new RegExp(`secrets get ${n} .*--path=/apps/operator`));
  // The landing form is unchanged: /apps/web by default.
  assert.match(
    run("sync-to-worker.sh", ["staging", "staging", "GOOD_A"]).log,
    /--path=\/apps\/web/,
  );
});

test("sync.sh refuses SECRETS_SYNC_CONFIRM in CI before it asks Infisical anything", () => {
  for (const ci of [{ CI: "1" }, { GITHUB_ACTIONS: "true" }]) {
    const r = run("sync.sh", ["staging", "--apply"], { SECRETS_SYNC_CONFIRM: "staging", ...ci });
    assert.equal(r.status, 1, r.out);
    assert.match(r.stderr, /SECRETS_SYNC_CONFIRM is refused in CI: nothing written/);
    assert.equal(r.log, "");
  }
});
