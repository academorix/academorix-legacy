// deploy-guard-env (ACA-2851) with a fake `infisical` on PATH and fake values only: the guard's token reaches the
// command through its environment alone, never an argument; the identity, the Infisical token and the rollout's
// Encore login do not; failures say why without a value.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const TOOL = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/box/deploy-guard-env",
);
const dir = mkdtempSync(join(tmpdir(), "deploy-guard-env-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const FAKE = {
  identitySecret: "fake-identity-secret-for-tests",
  token: "fake-infisical-token-for-tests",
  guardToken: "fake-deploy-guard-token-for-tests-0123456789",
};

// Records every call's arguments; answers like the CLI (value on stdout, error text on stderr).
const fakeInfisical = join(dir, "bin", "infisical");
mkdirSync(join(dir, "bin"), { recursive: true });
writeFileSync(
  fakeInfisical,
  `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_ARGS"
case "$1" in
  login)
    [ "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:-}" = "${FAKE.identitySecret}" ] || { echo "invalid client secret" >&2; exit 1; }
    printf '%s' "${FAKE.token}" ;;
  secrets)
    [ "\${INFISICAL_TOKEN:-}" = "${FAKE.token}" ] || { echo "unauthorised" >&2; exit 1; }
    case " $* " in *" --env=\${FAKE_ENV:-staging} "*) ;; *) echo "Folder not found in that environment" >&2; exit 1 ;; esac
    case "$3" in
      DEPLOY_GUARD_TOKEN) printf '%s' "\${FAKE_GUARD-${FAKE.guardToken}}" ;;
      *) echo "Secret not found" >&2; exit 1 ;;
    esac ;;
esac
`,
);
chmodSync(fakeInfisical, 0o755);

function identity(secret = FAKE.identitySecret) {
  const path = join(dir, `identity-${Math.random().toString(36).slice(2)}.env`);
  writeFileSync(
    path,
    `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID=fake-identity-id\nINFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET=${secret}\nINFISICAL_PROJECT_ID=fake-project\n`,
  );
  return path;
}

const SHOW =
  'echo "guard=$DEPLOY_GUARD_TOKEN token=${INFISICAL_TOKEN:-none} uaid=${INFISICAL_UNIVERSAL_AUTH_CLIENT_ID:-none} uasecret=${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:-none} cid=${ENCORE_CLIENT_ID:-none} csecret=${ENCORE_CLIENT_SECRET:-none}"';

function run(env, { identityPath = identity(), extra = {} } = {}) {
  const args = join(dir, `args-${Math.random().toString(36).slice(2)}.log`);
  writeFileSync(args, "");
  const r = spawnSync("bash", [TOOL, env, "--", "bash", "-c", SHOW], {
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      DEPLOY_IDENTITY: identityPath,
      FAKE_ARGS: args,
      FAKE_ENV: env,
      ...extra,
    },
  });
  return { ...r, args: readFileSync(args, "utf8") };
}

test("hands the environment's DEPLOY_GUARD_TOKEN to the command, and nothing of the identity or the token", () => {
  const r = run("prod");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout.trim(),
    `guard=${FAKE.guardToken} token=none uaid=none uasecret=none cid=none csecret=none`,
  );
  assert.match(
    r.args,
    /secrets get DEPLOY_GUARD_TOKEN --projectId=fake-project --env=prod --path=\/box\/deploy/,
  );
});

test("no value ever appears in any program's arguments", () => {
  const r = run("staging");
  assert.equal(r.status, 0, r.stderr);
  for (const v of Object.values(FAKE))
    assert.equal(r.args.includes(v), false, `argument holds ${v}`);
});

test("an identity, an Infisical token or an Encore login exported by the caller is not passed on", () => {
  const r = run("staging", {
    extra: {
      INFISICAL_UNIVERSAL_AUTH_CLIENT_ID: "caller-id",
      INFISICAL_TOKEN: "caller-token",
      ENCORE_CLIENT_ID: "caller-client",
      ENCORE_CLIENT_SECRET: "caller-client-secret",
    },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /token=none uaid=none uasecret=none cid=none csecret=none/);
});

test("a refused login, a missing folder and an empty value fail with the reason and no value", () => {
  const refused = run("staging", { identityPath: identity("wrong") });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Infisical login refused: invalid client secret/);
  assert.equal(refused.stdout, "");

  const wrongEnv = run("prod", { extra: { FAKE_ENV: "staging" } });
  assert.equal(wrongEnv.status, 1);
  assert.match(
    wrongEnv.stderr,
    /DEPLOY_GUARD_TOKEN \(Infisical prod:\/box\/deploy\): Folder not found/,
  );

  const empty = run("staging", { extra: { FAKE_GUARD: "" } });
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /DEPLOY_GUARD_TOKEN is empty in Infisical staging:\/box\/deploy/);
  for (const r of [refused, wrongEnv, empty]) {
    assert.equal(r.stdout, "", "the command never runs on a failure");
    for (const v of Object.values(FAKE)) assert.equal(r.stderr.includes(v), false);
  }
});

test("refuses without an identity file or with a wrong environment", () => {
  const missing = run("staging", { identityPath: join(dir, "nope.env") });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /nope\.env missing or unreadable/);
  const r = spawnSync("bash", [TOOL, "production", "--", "true"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: deploy-guard-env <staging\|prod>/);
});

test("the identity file is read, never sourced: export, quotes and comments work; nothing in it runs or leaks", () => {
  const marker = join(dir, `ran-${Math.random().toString(36).slice(2)}`);
  const path = join(dir, `identity-shell-${Math.random().toString(36).slice(2)}.env`);
  writeFileSync(
    path,
    [
      "# box deploy identity (fake)",
      "",
      "export INFISICAL_UNIVERSAL_AUTH_CLIENT_ID='fake-identity-id'",
      `  INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET="${FAKE.identitySecret}"  `,
      "INFISICAL_PROJECT_ID=fake-project\r",
      `touch ${marker}`,
      `$(touch ${marker})`,
      "ENCORE_CLIENT_ID=from-identity-file",
      "PATH=/nowhere",
    ].join("\n"),
  );
  const r = run("staging", { identityPath: path });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout.trim(),
    `guard=${FAKE.guardToken} token=none uaid=none uasecret=none cid=none csecret=none`,
  );
  assert.match(r.args, /--projectId=fake-project --env=staging/);
  assert.equal(existsSync(marker), false, "a line of the identity file ran");
});

test("an identity file without one of the three names refuses with the name and no value", () => {
  const path = join(dir, `identity-partial-${Math.random().toString(36).slice(2)}.env`);
  writeFileSync(
    path,
    `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET=${FAKE.identitySecret}\nINFISICAL_PROJECT_ID=fake-project\n`,
  );
  const r = run("staging", { identityPath: path });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /has no INFISICAL_UNIVERSAL_AUTH_CLIENT_ID/);
  assert.equal(r.stdout, "");
  assert.equal(r.args, "", "Infisical is never called");
  assert.equal(r.stderr.includes(FAKE.identitySecret), false);
});

test("reads one name only and never a database credential", () => {
  const src = readFileSync(TOOL, "utf8");
  assert.doesNotMatch(src, /^\s*(\.|source)\s/m, "the identity file is never sourced");
  assert.doesNotMatch(src, /shellcheck disable/, "no lint directive");
  const gets = [...src.matchAll(/secrets get (\S+)/g)].map((m) => m[1]);
  assert.deepEqual(gets, ["DEPLOY_GUARD_TOKEN"]);
  for (const banned of ["ENCORE_AUTH_KEY", "conn-uri", "psql", "PGPASSWORD"])
    assert.equal(src.includes(banned), false, banned);
});
