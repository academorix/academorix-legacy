// gen-client.mjs must show WHY the Encore CLI failed (its stderr, the exit status or signal), not `output: [ null, null, null ]`.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../services/scripts/gen-client.mjs",
);

function runWith(stub) {
  const bin = mkdtempSync(join(tmpdir(), "gen-client-stub-"));
  writeFileSync(join(bin, "encore"), `#!/usr/bin/env bash\n${stub}\n`);
  chmodSync(join(bin, "encore"), 0o755);
  return spawnSync(process.execPath, [script, "--check"], {
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
}

test("a failing CLI call prints the CLI's stderr and the exit status, and exits 1", () => {
  const r = runWith('echo "dialing daemon: context deadline exceeded" >&2; exit 3');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /dialing daemon: context deadline exceeded/);
  assert.match(r.stderr, /gen-client: `encore gen client .*` failed: exit status 3/);
  assert.doesNotMatch(r.stderr, /\[ null, null, null \]/);
});

test("a CLI killed by a signal is named, and silence is said", () => {
  const r = runWith("kill -9 $$");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /killed by signal SIGKILL/);
  assert.match(r.stderr, /the CLI printed nothing on stderr/);
});

test("a CLI that is not installed is named", () => {
  const bin = mkdtempSync(join(tmpdir(), "gen-client-empty-"));
  const r = spawnSync(process.execPath, [script, "--check"], {
    encoding: "utf8",
    env: { ...process.env, PATH: bin },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /could not run it \(ENOENT\)/);
});
