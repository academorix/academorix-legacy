// encore-login with a fake `infisical` on PATH and fake values only: the Encore login reaches the command through
// its environment alone, never an argument; the identity and the token do not; failures say why without a value.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const LOGIN = join(dirname(fileURLToPath(import.meta.url)), "encore-login");
const dir = mkdtempSync(join(tmpdir(), "encore-login-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const FAKE = {
  identitySecret: "fake-identity-secret-for-tests",
  token: "fake-token-for-tests",
  clientId: "fake-client-id-for-tests",
  clientSecret: "fake-client-secret-for-tests",
  authKey: "fake-encore-auth-key-for-tests",
};

// Records every call's arguments; answers like the CLI (value on stdout, error text on stderr).
const fakeInfisical = join(dir, "bin", "infisical");
spawnSync("mkdir", ["-p", join(dir, "bin")]);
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
      ENCORE_CLIENT_ID) printf '%s' "${FAKE.clientId}" ;;
      ENCORE_CLIENT_SECRET) printf '%s' "\${FAKE_SECRET-${FAKE.clientSecret}}" ;;
      ENCORE_AUTH_KEY) printf '%s' "\${FAKE_AUTH_KEY-${FAKE.authKey}}" ;;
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
  'echo "id=$ENCORE_CLIENT_ID secret=$ENCORE_CLIENT_SECRET token=${INFISICAL_TOKEN:-none} uaid=${INFISICAL_UNIVERSAL_AUTH_CLIENT_ID:-none} uasecret=${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:-none}"';

function run(env, { identityPath = identity(), extra = {} } = {}) {
  const args = join(dir, `args-${Math.random().toString(36).slice(2)}.log`);
  writeFileSync(args, "");
  const r = spawnSync("bash", [LOGIN, env, "--", "bash", "-c", SHOW], {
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

test("hands the environment's Encore login to the command, and nothing of the identity or the token", () => {
  const r = run("prod");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout.trim(),
    `id=${FAKE.clientId} secret=${FAKE.clientSecret} token=none uaid=none uasecret=none`,
  );
  assert.match(
    r.args,
    /secrets get ENCORE_CLIENT_ID --projectId=fake-project --env=prod --path=\/box\/deploy/,
  );
});

test("no value ever appears in any program's arguments", () => {
  const r = run("staging");
  assert.equal(r.status, 0, r.stderr);
  for (const v of Object.values(FAKE))
    assert.equal(r.args.includes(v), false, `argument holds ${v}`);
});

test("an identity exported by the caller is not passed on", () => {
  const r = run("staging", {
    extra: { INFISICAL_UNIVERSAL_AUTH_CLIENT_ID: "caller-id", INFISICAL_TOKEN: "caller-token" },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /token=none uaid=none uasecret=none/);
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
    /ENCORE_CLIENT_ID \(Infisical prod:\/box\/deploy\): Folder not found/,
  );

  const empty = run("staging", { extra: { FAKE_SECRET: "" } });
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /ENCORE_CLIENT_SECRET is empty in Infisical staging:\/box\/deploy/);
  for (const r of [refused, wrongEnv, empty]) {
    for (const v of Object.values(FAKE)) assert.equal(r.stderr.includes(v), false);
  }
});

test("refuses without an identity file or with a wrong environment", () => {
  const missing = run("staging", { identityPath: join(dir, "nope.env") });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /nope\.env missing or unreadable/);
  const r = spawnSync("bash", [LOGIN, "production", "--", "true"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: encore-login <staging\|prod>/);
});

// ACA-2851: the migration-order guard's read login. --auth-key hands the command ENCORE_AUTH_KEY only: never the
// rollout's OAuth client (not even one the caller exported), never a value on a command line.
const SHOW_KEY =
  'echo "key=${ENCORE_AUTH_KEY:-none} id=${ENCORE_CLIENT_ID:-none} secret=${ENCORE_CLIENT_SECRET:-none} token=${INFISICAL_TOKEN:-none}"';

function runKey(env, extra = {}) {
  const args = join(dir, `args-${Math.random().toString(36).slice(2)}.log`);
  writeFileSync(args, "");
  const r = spawnSync("bash", [LOGIN, env, "--auth-key", "--", "bash", "-c", SHOW_KEY], {
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      DEPLOY_IDENTITY: identity(),
      FAKE_ARGS: args,
      FAKE_ENV: env,
      ...extra,
    },
  });
  return { ...r, args: readFileSync(args, "utf8") };
}

test("--auth-key hands the Encore auth key only, never the OAuth client", () => {
  const r = runKey("prod", {
    ENCORE_CLIENT_ID: "caller-id",
    ENCORE_CLIENT_SECRET: "caller-secret",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `key=${FAKE.authKey} id=none secret=none token=none`);
  assert.match(
    r.args,
    /secrets get ENCORE_AUTH_KEY --projectId=fake-project --env=prod --path=\/box\/deploy/,
  );
  assert.doesNotMatch(r.args, /ENCORE_CLIENT_ID|ENCORE_CLIENT_SECRET/);
  for (const v of Object.values(FAKE))
    assert.equal(r.args.includes(v), false, `argument holds ${v}`);
});

test("--auth-key with no key in the folder fails with the reason and no value; the rollout login never carries the key", () => {
  const empty = runKey("staging", { FAKE_AUTH_KEY: "" });
  assert.equal(empty.status, 1);
  assert.match(empty.stderr, /ENCORE_AUTH_KEY is empty in Infisical staging:\/box\/deploy/);
  assert.equal(empty.stdout, "");
  const rollout = spawnSync("bash", [LOGIN, "staging", "--", "bash", "-c", SHOW_KEY], {
    encoding: "utf8",
    env: {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      DEPLOY_IDENTITY: identity(),
      FAKE_ARGS: join(dir, "args-rollout.log"),
      FAKE_ENV: "staging",
      ENCORE_AUTH_KEY: "caller-key",
    },
  });
  assert.equal(rollout.status, 0, rollout.stderr);
  assert.match(rollout.stdout, /^key=none id=fake-client-id-for-tests /);
});
