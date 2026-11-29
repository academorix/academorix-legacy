// academorix-mobile-build with fakes only (ACA-2868): fake `infisical`, `eas`, `pnpm`, `curl` and `java` on a PATH
// that holds no real copy of them, a throwaway hub, fake values with a fake- prefix. Never real EAS or Infisical.
// Proves the threat model in the tool's header: the token reaches the eas child's environment and nothing else
// (no other child, no argument, no output, no log, no file, no core dump); arguments are refused before any
// network call; the poll ends on finished / errored / cancelled / timeout; the artifact path and sha256 are
// recorded; the manifest proof reads a real `bundletool dump manifest` (1.18.3) output correctly. The last test
// mutates the tool once per rule and shows the matching check fails, so every rule bites.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = join(HERE, "academorix-mobile-build");
const dir = realpathSync(mkdtempSync(join(tmpdir(), "mobile-build-test-")));
after(() => rmSync(dir, { recursive: true, force: true }));

const SECRETS = {
  identity: "fake-identity-secret-for-mobile-build-tests",
  access: "fake-infisical-access-for-mobile-build-tests",
  expo: "fake-exporobot-value-0123456789abcdef",
};
const BUILD_ID = "0f3c2a5e-1b2d-4c6e-8f90-a1b2c3d4e5f6";
const URL_AAB = `https://expo.dev/artifacts/eas/fake-${BUILD_ID}.aab`;

// ---- a hermetic PATH: the real tools the script needs, and fakes for everything that talks to the network ----
const sysbin = join(dir, "sysbin");
mkdirSync(sysbin);
function which(cmd) {
  for (const d of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(d, cmd);
    try {
      accessSync(p, constants.X_OK);
      if (statSync(p).isFile()) return realpathSync(p);
    } catch {
      // not in this folder
    }
  }
  return "";
}
const SYSTEM_TOOLS = [
  "bash",
  "git",
  "jq",
  "tar",
  "awk",
  "sha256sum",
  "flock",
  "df",
  "readlink",
  "date",
  "id",
  "find",
];
SYSTEM_TOOLS.push(
  "ln",
  "rm",
  "mkdir",
  "sleep",
  "cut",
  "tail",
  "tr",
  "cat",
  "mv",
  "timeout",
  "grep",
  "cp",
  "env",
  "head",
);
for (const cmd of SYSTEM_TOOLS) {
  const p = which(cmd);
  assert.ok(p, `the test needs ${cmd} on PATH`);
  symlinkSync(p, join(sysbin, cmd));
}
symlinkSync(process.execPath, join(sysbin, "node"));
const BASH = join(sysbin, "bash");

const secretsDir = join(dir, "secrets");
mkdirSync(secretsDir);
for (const [k, v] of Object.entries(SECRETS)) writeFileSync(join(secretsDir, k), v);

// Every fake records: its name, which secret values its environment holds, which its arguments hold, its argv.
const fakelib = join(dir, "fakelib.sh");
writeFileSync(
  fakelib,
  `record() {
  local tool="$1" envleak="" argleak="" n
  shift
  for n in identity access expo; do
    if env | grep -qF -f "$FAKE_SECRETS/$n"; then envleak="$envleak$n,"; fi
    if printf '%s\\n' "$*" | grep -qF -f "$FAKE_SECRETS/$n"; then argleak="$argleak$n,"; fi
  done
  printf '%s\\tenv=%s\\targv=%s\\t%s\\n' "$tool" "$envleak" "$argleak" "$*" >> "$FAKE_LOG"
}
note() { printf '%s\\n' "$*" >> "$FAKE_LOG"; }
`,
);

function fake(binDir, name, body) {
  const p = join(binDir, name);
  writeFileSync(p, `#!/usr/bin/env bash\n. "$FAKE_LIB"\n${body}\n`);
  chmodSync(p, 0o755);
}
function makeFakes(binDir, { omit = [] } = {}) {
  mkdirSync(binDir, { recursive: true });
  const all = {
    infisical: `record "infisical-$1" "$@"
case "$1" in
  login)
    [ "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:-}" = "$(cat "$FAKE_SECRETS/identity")" ] || { echo "invalid client secret" >&2; exit 1; }
    [ "\${FAKE_LOGIN:-ok}" = ok ] || { echo "login refused for $(cat "$FAKE_SECRETS/identity")" >&2; exit 1; }
    cat "$FAKE_SECRETS/access" ;;
  secrets)
    [ "\${INFISICAL_TOKEN:-}" = "$(cat "$FAKE_SECRETS/access")" ] || { echo "unauthorised" >&2; exit 1; }
    case " $* " in *" --env=prod "*) ;; *) echo "wrong environment" >&2; exit 1 ;; esac
    case " $* " in *" --path=/box/deploy "*) ;; *) echo "wrong folder" >&2; exit 1 ;; esac
    [ "$3" = EXPO_TOKEN ] || { echo "Secret not found" >&2; exit 1; }
    case "\${FAKE_SECRET:-ok}" in
      ok) cat "$FAKE_SECRETS/expo" ;;
      empty) ;;
      spaced) printf 'two words' ;;
      missing) echo "Secret not found; nearest value $(cat "$FAKE_SECRETS/expo")" >&2; exit 1 ;;
    esac ;;
esac`,
    eas: `record eas "$@"
if [ -n "\${EXPO_TOKEN:-}" ]; then note "eas-token-sha $(printf '%s' "$EXPO_TOKEN" | sha256sum | cut -c1-64)"; fi
note "eas-env ulimit=$(ulimit -c) vcs=\${EAS_NO_VCS:-} root=\${EAS_PROJECT_ROOT:-} pwd=$PWD home=$HOME tmp=\${TMPDIR:-}"
if grep -rqF -f "$FAKE_SECRETS/expo" "\${EAS_PROJECT_ROOT:-/nonexistent}" 2>/dev/null; then note "eas-tree dirty"; else note "eas-tree clean"; fi
# An adversarial eas: it echoes the token in every form it can.
echo "Using EXPO_TOKEN=\${EXPO_TOKEN:-}" >&2
echo "\${EXPO_TOKEN:-}" >&2
echo "Authorization: Bearer \${EXPO_TOKEN:-}" >&2
echo "progress prefix-\${EXPO_TOKEN:-}-suffix" >&2
echo "Compressing project files" >&2
case "$1" in
  build)
    [ "\${FAKE_BUILD:-ok}" = ok ] || { echo "build refused \${EXPO_TOKEN:-}" >&2; echo "\${EXPO_TOKEN:-}"; exit 1; }
    printf '[{"id":"%s","status":"NEW","platform":"ANDROID","note":"%s"}]\\n' "\${FAKE_BUILD_ID}" "\${EXPO_TOKEN:-}" ;;
  build:view)
    n=$(( $(cat "$FAKE_STATE/polls" 2>/dev/null || echo 0) + 1 ))
    echo "$n" > "$FAKE_STATE/polls"
    IFS=, read -ra seq <<< "\${FAKE_POLL:-FINISHED}"
    i=$((n - 1)); [ "$i" -lt "\${#seq[@]}" ] || i=$((\${#seq[@]} - 1))
    st="\${seq[$i]}"
    case "$st" in
      FAIL) echo "network error EXPO_TOKEN=\${EXPO_TOKEN:-}" >&2; echo "\${EXPO_TOKEN:-}"; exit 1 ;;
      GARBAGE) echo "not json \${EXPO_TOKEN:-}"; exit 0 ;;
    esac
    err=null
    [ "$st" = ERRORED ] && err="{\\"errorCode\\":\\"EAS_BUILD_FAILED\\",\\"message\\":\\"gradle failed; value \${EXPO_TOKEN:-}\\"}"
    printf '{"id":"%s","status":"%s","appVersion":"%s","appBuildVersion":"%s","artifacts":{"buildUrl":"%s"},"error":%s,"echo":"%s"}\\n' \\
      "$2" "$st" "\${FAKE_APP_VERSION:-1.1.0}" "\${FAKE_APP_BUILD:-42}" "\${FAKE_URL}" "$err" "\${EXPO_TOKEN:-}" ;;
esac`,
    pnpm: `if [ "$1" = --version ]; then echo "\${FAKE_PNPM_VERSION:-12.16.1}"; exit 0; fi
record pnpm "$@"
note "pnpm-cwd $PWD"
[ "\${FAKE_PNPM:-ok}" = ok ] || { echo "ERR_PNPM_NO_OFFLINE_TARBALL" >&2; exit 1; }
mkdir -p node_modules apps/mobile/node_modules`,
    curl: `record curl "$@"
out=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; -*) shift ;; *) url="$1"; shift ;; esac; done
[ "\${FAKE_CURL:-ok}" = ok ] || { echo "curl: (22) The requested URL returned error: 404" >&2; exit 22; }
cp "$FAKE_ARTIFACT" "$out"`,
    java: `if [ "$1" = -version ]; then echo 'openjdk version "17"' >&2; exit 0; fi
record java "$@"
case " $* " in *" dump manifest --bundle="*) ;; *) echo "unexpected bundletool call" >&2; exit 1 ;; esac
cat "$FAKE_MANIFEST"`,
  };
  for (const [name, body] of Object.entries(all))
    if (!omit.includes(name)) fake(binDir, name, body);
  return binDir;
}
const fakebin = makeFakes(join(dir, "fakebin"));

// ---- the hub: one commit made with plumbing only (no hooks, no user config) ----
const GITENV = {
  PATH: `${sysbin}`,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  HOME: dir,
};
function git(cwd, ...args) {
  const r = spawnSync(join(sysbin, "git"), args, { cwd, env: GITENV, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
const hubsrc = join(dir, "hubsrc");
mkdirSync(join(hubsrc, "apps", "mobile"), { recursive: true });
writeFileSync(
  join(hubsrc, "package.json"),
  JSON.stringify({ name: "fixture", packageManager: "pnpm@12.16.1" }),
);
writeFileSync(join(hubsrc, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
writeFileSync(join(hubsrc, ".easignore"), "node_modules/\n");
writeFileSync(
  join(hubsrc, "apps", "mobile", "eas.json"),
  JSON.stringify({
    cli: { version: ">= 16.0.0", appVersionSource: "remote" },
    build: {
      base: { pnpm: "12.16.1" },
      production: { extends: "base", distribution: "store", autoIncrement: true },
      preview: { extends: "base", distribution: "internal", android: { buildType: "apk" } },
    },
  }),
);
writeFileSync(join(hubsrc, "apps", "mobile", "app.json"), '{"expo":{"name":"fixture"}}');
git(hubsrc, "init", "-q");
git(hubsrc, "add", "-A");
const SHA = git(hubsrc, "commit-tree", git(hubsrc, "write-tree"), "-m", "fixture");
git(hubsrc, "update-ref", "refs/heads/main", SHA);
git(hubsrc, "symbolic-ref", "HEAD", "refs/heads/main");
const HUB = join(hubsrc, ".git");

// ---- fixtures: manifests as bundletool 1.18.3 prints them ----
// REAL is the exact, byte-for-byte output of `bundletool dump manifest` (1.18.3) on a bundle built from an aapt2
// proto manifest (box 1, 29 Nov 2026): attributes sorted, indented blank lines, flag values such as
// foregroundServiceType printed as hex. The bundle's source manifest is fixtures/bundletool-fixture-source.xml.
const REAL = readFileSync(join(HERE, "fixtures", "bundletool-1.18.3-dump-manifest.xml"), "utf8");
// CLEAN: what ACA-2868 must show for 1.1.0 (same printer layout; no FOREGROUND_SERVICE*, no AD_ID, no mediaPlayback).
const CLEAN = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" android:compileSdkVersion="35" android:versionCode="42" android:versionName="1.1.0" package="com.academorix.app" platformBuildVersionCode="35">

  <uses-permission android:name="android.permission.INTERNET"/>

  <uses-permission android:name="android.permission.CAMERA"/>

  <uses-permission android:name="android.permission.RECORD_AUDIO"/>

  <uses-permission android:name="android.permission.NFC"/>

  <application android:label="Academorix &gt; home">

    <service android:exported="false" android:name="expo.modules.notifications.service.ExpoFirebaseMessagingService">

      <intent-filter>

        <action android:name="com.google.firebase.MESSAGING_EVENT"/>

      </intent-filter>

    </service>

  </application>

</manifest>
`;
// RAW: a printer that keeps raw flag names and wraps attributes over lines; a ">" inside a quoted value.
const RAW = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    android:versionCode="7"
    android:versionName="1.0.9" package="com.academorix.raw">
  <uses-permission
      android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE"/>
  <application android:label="a > b">
    <service android:label="x>y"
        android:foregroundServiceType="dataSync|mediaPlayback"
        android:name="com.example.Raw"/>
    <service android:foregroundServiceType="camera" android:name="com.example.Cam"/>
  </application>
</manifest>
`;
for (const [name, body] of Object.entries({ REAL, CLEAN, RAW }))
  writeFileSync(join(dir, `manifest-${name}.xml`), body);
const ARTIFACT_BYTES = "fake-aab-bytes-for-mobile-build-tests\n";
writeFileSync(join(dir, "artifact.bin"), ARTIFACT_BYTES);
const ARTIFACT_SHA = createHash("sha256").update(ARTIFACT_BYTES).digest("hex");
const JAR = join(dir, "bundletool-fake.jar");
writeFileSync(JAR, "fake-jar-for-mobile-build-tests\n");
const JAR_SHA = createHash("sha256").update(readFileSync(JAR)).digest("hex");
const TOKEN_SHA = createHash("sha256").update(SECRETS.expo).digest("hex");

function identityFile(secret = SECRETS.identity) {
  const p = join(dir, `identity-${Math.random().toString(36).slice(2)}.env`);
  writeFileSync(
    p,
    `# box identity (fake)\nINFISICAL_UNIVERSAL_AUTH_CLIENT_ID=fake-identity-id\nINFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET="${secret}"\nINFISICAL_PROJECT_ID=fake-project\n`,
  );
  return p;
}

let runN = 0;
// run(args, opts): one tool run in a fresh state/work/store; returns status, outputs, the fake log and paths.
function run(args, opts = {}) {
  runN += 1;
  const base = join(dir, `run-${runN}`);
  const state = join(base, "state");
  const work = join(base, "work");
  const fakeState = join(base, "fake");
  const store = join(base, "store");
  for (const d of [
    join(state, "artifacts"),
    join(state, "logs", "mobile-build"),
    work,
    fakeState,
  ]) {
    mkdirSync(d, { recursive: true });
  }
  mkdirSync(join(store, "files", "00"), { recursive: true });
  writeFileSync(join(store, "files", "00", "fake-store-file"), "x");
  const tools = join(base, "tools");
  mkdirSync(tools);
  const fakeLog = join(base, "fake.log");
  writeFileSync(fakeLog, "");
  if (opts.prepare) opts.prepare({ base, state, work, store });
  const env = {
    PATH: `${opts.fakebin ?? fakebin}:${sysbin}`,
    HOME: base,
    TMPDIR: base,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    DEPLOY_IDENTITY: opts.identity ?? identityFile(),
    MOBILE_BUILD_HUB: HUB,
    MOBILE_BUILD_WORK_ROOT: opts.workRoot ?? work,
    MOBILE_BUILD_STATE_DIR: state,
    MOBILE_BUILD_STORE: store,
    MOBILE_BUILD_TOOLS_DIR: tools,
    MOBILE_BUILD_BUNDLETOOL_JAR: JAR,
    MOBILE_BUILD_BUNDLETOOL_SHA256: opts.jarSha ?? JAR_SHA,
    MOBILE_BUILD_POLL_BASE: "0",
    MOBILE_BUILD_POLL_MAX: "1",
    MOBILE_BUILD_MIN_FREE_INODES: "0",
    FAKE_LIB: fakelib,
    FAKE_SECRETS: secretsDir,
    FAKE_LOG: fakeLog,
    FAKE_STATE: fakeState,
    FAKE_BUILD_ID: BUILD_ID,
    FAKE_URL: URL_AAB,
    FAKE_ARTIFACT: join(dir, "artifact.bin"),
    FAKE_MANIFEST: join(dir, "manifest-CLEAN.xml"),
    ...opts.env,
  };
  // Raise the soft core limit first, so only the tool's own `ulimit -c 0` can make it 0 in the children.
  const r = spawnSync(
    BASH,
    [
      "-c",
      'ulimit -S -c "$(ulimit -H -c)" 2>/dev/null; exec "$0" "$@"',
      BASH,
      opts.tool ?? TOOL,
      ...args,
    ],
    { encoding: "utf8", env, timeout: opts.timeout ?? 60_000 },
  );
  const log = existsSync(join(state, "logs", "mobile-build", "mobile-build.log"))
    ? readFileSync(join(state, "logs", "mobile-build", "mobile-build.log"), "utf8")
    : "";
  return { ...r, base, state, work, fake: readFileSync(fakeLog, "utf8"), log };
}
const calls = (r, tool) => r.fake.split("\n").filter((l) => l.startsWith(`${tool}\t`));
const networkCalls = (r) =>
  r.fake.split("\n").filter((l) => /^(infisical-\w+|eas|curl)\t/.test(l)).length;
const artifactPath = (r, ext = "aab", platform = "android", profile = "production") =>
  join(r.state, "artifacts", `${SHA}-${platform}-${profile}-${BUILD_ID}.${ext}`);

function filesUnder(root) {
  const out = [];
  if (!existsSync(root)) return out;
  for (const e of readdirSync(root, { withFileTypes: true })) {
    const p = join(root, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}
// leaks(r): every place a secret value must never be: outputs, log, artifacts, proof, work root, any argument,
// and any fake's environment except eas's EXPO_TOKEN (and Infisical's own inputs).
function leaks(r) {
  const found = [];
  const places = { stdout: r.stdout ?? "", stderr: r.stderr ?? "", log: r.log };
  for (const f of [...filesUnder(r.state), ...filesUnder(r.work)])
    places[f] = readFileSync(f, "utf8");
  for (const [where, text] of Object.entries(places)) {
    for (const [name, v] of Object.entries(SECRETS))
      if (text.includes(v)) found.push(`${name} in ${where}`);
  }
  for (const line of r.fake.split("\n").filter(Boolean)) {
    const m = /^(\S+)\tenv=([^\t]*)\targv=([^\t]*)\t/.exec(line);
    if (!m) continue;
    const [, tool, env, argv] = m;
    if (argv) found.push(`${argv} in the arguments of ${tool}`);
    const allowed =
      tool === "eas"
        ? "expo,"
        : tool === "infisical-login"
          ? "identity,"
          : tool === "infisical-secrets"
            ? "access,"
            : "";
    if (env && env !== allowed) found.push(`${env} in the environment of ${tool}`);
  }
  return found;
}
const proofOf = (r, ext = "aab", platform = "android", profile = "production") =>
  JSON.parse(readFileSync(`${artifactPath(r, ext, platform, profile)}.proof.json`, "utf8"));

// =================================================================================================================

test("a clean build: token only in eas's environment, artifact + sha256 recorded, proof passes, export removed", () => {
  const r = run(
    [
      SHA.slice(0, 10),
      "android",
      "production",
      "--expect-version-name",
      "1.1.0",
      "--min-version-code",
      "42",
    ],
    {
      env: { FAKE_POLL: "IN_QUEUE,IN_PROGRESS,FINISHED" },
    },
  );
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(leaks(r), []);
  // eas got exactly the token, from the environment, in a clean export with core dumps off.
  assert.match(r.fake, new RegExp(`eas-token-sha ${TOKEN_SHA}`));
  const easEnv = r.fake.split("\n").filter((l) => l.startsWith("eas-env "));
  assert.equal(easEnv.length, 4); // build + 3 polls
  for (const l of easEnv) {
    assert.match(l, /ulimit=0 vcs=1 /);
    assert.match(
      l,
      new RegExp(
        `root=${r.work}/${SHA}-android-production pwd=${r.work}/${SHA}-android-production/apps/mobile `,
      ),
    );
    assert.match(l, new RegExp(`home=${r.work}/${SHA}-android-production\\.run/home`));
  }
  assert.doesNotMatch(r.fake, /eas-tree dirty/);
  assert.deepEqual(
    calls(r, "eas").map((l) => l.split("\t")[3]),
    [
      "build --platform android --profile production --non-interactive --no-wait --json",
      `build:view ${BUILD_ID} --json`,
      `build:view ${BUILD_ID} --json`,
      `build:view ${BUILD_ID} --json`,
    ],
  );
  // install: frozen, offline, scripts off, the hard-link store, mobile only, in the export.
  const pnpm = calls(r, "pnpm");
  assert.equal(pnpm.length, 1);
  assert.equal(
    pnpm[0].split("\t")[3],
    `install --frozen-lockfile --offline --ignore-scripts --store-dir ${r.base}/store --config.package-import-method=hardlink --filter @academorix/mobile...`,
  );
  assert.match(r.fake, new RegExp(`pnpm-cwd ${r.work}/${SHA}-android-production\n`));
  // Infisical: prod, /box/deploy, the identity's project.
  assert.match(
    calls(r, "infisical-secrets")[0],
    /secrets get EXPO_TOKEN --projectId=fake-project --env=prod --path=\/box\/deploy --plain --silent/,
  );
  // download: https only, no token.
  const curl = calls(r, "curl");
  assert.equal(curl.length, 1);
  assert.match(curl[0], /--proto =https --proto-redir =https/);
  assert.ok(curl[0].endsWith(URL_AAB));
  // artifact, sha256, proof, log.
  const artifact = artifactPath(r);
  assert.equal(readFileSync(artifact, "utf8"), ARTIFACT_BYTES);
  const proof = proofOf(r);
  assert.equal(proof.sha256, ARTIFACT_SHA);
  assert.equal(proof.sha, SHA);
  assert.equal(proof.buildId, BUILD_ID);
  assert.equal(proof.manifest.package, "com.academorix.app");
  assert.equal(proof.manifest.versionName, "1.1.0");
  assert.equal(proof.manifest.versionCode, "42");
  assert.deepEqual(proof.manifest.usesPermissions, [
    "android.permission.CAMERA",
    "android.permission.INTERNET",
    "android.permission.NFC",
    "android.permission.RECORD_AUDIO",
  ]);
  assert.equal(proof.manifest.adId, "no");
  assert.ok(Object.values(proof.manifest.foregroundServicePermissions).every((v) => v === "no"));
  assert.ok(Object.keys(proof.manifest.foregroundServicePermissions).length >= 14);
  assert.deepEqual(proof.manifest.mediaPlaybackServices, []);
  assert.equal(proof.acceptance.pass, true);
  assert.deepEqual(proof.acceptance.versionName, { expected: "1.1.0", actual: "1.1.0", ok: true });
  assert.deepEqual(proof.acceptance.versionCode, { min: 42, actual: "42", ok: true });
  const text = readFileSync(`${artifact}.proof.txt`, "utf8");
  assert.match(text, /AD_ID {8}no/);
  assert.match(text, /FOREGROUND_SERVICE_MEDIA_PLAYBACK {2}no/);
  assert.match(text, /RESULT {7}PASS/);
  assert.match(r.stdout, /RESULT {7}PASS/);
  assert.match(
    r.log,
    new RegExp(
      `RESULT sha=${SHA} platform=android profile=production build=${BUILD_ID} status=finished artifact=${artifact} sha256=${ARTIFACT_SHA} proof=PASS`,
    ),
  );
  // eas's echoes were filtered: the redacted progress line survives, credential lines do not.
  assert.match(r.stderr, /eas: progress prefix-\[redacted\]-suffix/);
  assert.match(r.stderr, /eas: Compressing project files/);
  assert.doesNotMatch(r.stderr, /EXPO_TOKEN=|Bearer/);
  // the export and the run folder are gone; the work root keeps only the lock.
  assert.deepEqual(readdirSync(r.work), [".academorix-mobile-build.lock"]);
});

test("a missing, empty or unreadable token fails closed before eas, naming the secret only", () => {
  for (const [envs, message] of [
    [
      { FAKE_SECRET: "empty" },
      /EXPO_TOKEN is missing or empty in Infisical prod:\/box\/deploy; nothing was built/,
    ],
    [
      { FAKE_SECRET: "missing" },
      /EXPO_TOKEN could not be read from Infisical prod:\/box\/deploy; nothing was built/,
    ],
    [{ FAKE_SECRET: "spaced" }, /EXPO_TOKEN in Infisical prod:\/box\/deploy is not a single token/],
    [
      { FAKE_LOGIN: "refused" },
      /Infisical refused the box identity's login, so EXPO_TOKEN could not be read/,
    ],
  ]) {
    const r = run([SHA, "android", "production"], { env: envs });
    assert.equal(r.status, 1, JSON.stringify(envs));
    assert.match(r.stderr, message);
    assert.equal(calls(r, "eas").length, 0);
    assert.deepEqual(leaks(r), []);
    assert.deepEqual(readdirSync(r.work), [".academorix-mobile-build.lock"]);
  }
  const noIdentity = run([SHA, "android", "production"], { identity: join(dir, "nope.env") });
  assert.equal(noIdentity.status, 1);
  assert.match(noIdentity.stderr, /nope\.env missing or unreadable .*EXPO_TOKEN cannot be read/);
  assert.equal(networkCalls(noIdentity), 0);
  const wrongIdentity = run([SHA, "android", "production"], {
    identity: identityFile("fake-wrong-secret"),
  });
  assert.equal(wrongIdentity.status, 1);
  assert.equal(calls(wrongIdentity, "eas").length, 0);
  assert.deepEqual(leaks(wrongIdentity), []);
});

test("bad sha, platform, profile or flags are refused before any network call or install", () => {
  const cases = [
    ["xyz", "android", "production"],
    ["ABCDEF1", "android", "production"],
    ["123456", "android", "production"],
    ["a".repeat(41), "android", "production"],
    ["deadbee", "android", "production"],
    [`${SHA.slice(0, 8)};id`, "android", "production"],
    [SHA, "web", "production"],
    [SHA, "android;id", "production"],
    [SHA, "android", "nope"],
    [SHA, "android", "../production"],
    [SHA, "android", "-rf"],
    [SHA, "android", "production$(id)"],
    [SHA, "android", "production", "--timeout-min", "0"],
    [SHA, "android", "production", "--timeout-min", "601"],
    [SHA, "android", "production", "--expect-version-name", "1.1"],
    [SHA, "android", "production", "--min-version-code", "-1"],
    [SHA, "android", "production", "--surprise"],
    [SHA, "android"],
  ];
  for (const args of cases) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
    assert.equal(networkCalls(r), 0, args.join(" "));
    assert.equal(calls(r, "pnpm").length, 0, args.join(" "));
    assert.deepEqual(readdirSync(r.work), [], args.join(" "));
  }
  // raw arguments never reach the log
  const r = run([SHA, "web\nINJECTED", "production"]);
  assert.equal(r.status, 2);
  assert.doesNotMatch(r.log, /INJECTED/);
  assert.match(
    run([SHA, "android", "nope"]).stderr,
    /profile 'nope' is not a build profile in apps\/mobile\/eas\.json/,
  );
});

test("the poll ends on errored, cancelled, timeout and repeated failures, and survives a transient failure", () => {
  const errored = run([SHA, "android", "production"], {
    env: { FAKE_POLL: "IN_PROGRESS,ERRORED" },
  });
  assert.equal(errored.status, 3);
  assert.match(errored.stderr, /EAS build .* errored \(EAS_BUILD_FAILED\)/);
  assert.match(errored.log, /BUILD errored sha=\S+ build=\S+ code=EAS_BUILD_FAILED/);
  assert.equal(calls(errored, "curl").length, 0);

  const cancelled = run([SHA, "android", "production"], {
    env: { FAKE_POLL: "IN_QUEUE,CANCELED" },
  });
  assert.equal(cancelled.status, 3);
  assert.match(cancelled.stderr, /was cancelled/);
  assert.match(cancelled.log, /BUILD cancelled/);

  const timeout = run([SHA, "android", "production"], {
    env: { FAKE_POLL: "IN_PROGRESS", MOBILE_BUILD_TIMEOUT_SECONDS: "2" },
  });
  assert.equal(timeout.status, 3);
  assert.match(timeout.stderr, /not finished after 2s \(last status IN_PROGRESS\)/);
  assert.match(timeout.log, /BUILD timeout .* last=IN_PROGRESS/);

  const failing = run([SHA, "android", "production"], { env: { FAKE_POLL: "FAIL" } });
  assert.equal(failing.status, 1);
  assert.match(failing.stderr, /polling failed 5 times in a row; build \S+ may still be running/);
  assert.equal(calls(failing, "eas").length, 6);

  const garbage = run([SHA, "android", "production"], { env: { FAKE_POLL: "GARBAGE" } });
  assert.equal(garbage.status, 1);

  const transient = run([SHA, "android", "production"], {
    env: { FAKE_POLL: "FAIL,GARBAGE,NEWSTATE,FINISHED" },
  });
  assert.equal(transient.status, 0, transient.stderr);
  assert.match(transient.stderr, /EAS status NEWSTATE \(not known here; still waiting\)/);

  for (const r of [errored, cancelled, timeout, failing, garbage, transient]) {
    assert.deepEqual(leaks(r), []);
    assert.deepEqual(readdirSync(r.work), [".academorix-mobile-build.lock"]);
  }
});

test("an eas build that fails to start, an install failure and a download failure stop with no token anywhere", () => {
  const start = run([SHA, "android", "production"], { env: { FAKE_BUILD: "fail" } });
  assert.equal(start.status, 1);
  assert.match(start.stderr, /eas build failed to start/);
  assert.deepEqual(leaks(start), []);

  const install = run([SHA, "android", "production"], { env: { FAKE_PNPM: "fail" } });
  assert.equal(install.status, 1);
  assert.match(install.stderr, /pnpm install \(frozen, offline\) failed/);
  assert.equal(networkCalls(install), 0); // the token is read only after the install

  const download = run([SHA, "android", "production"], { env: { FAKE_CURL: "fail" } });
  assert.equal(download.status, 1);
  assert.match(download.stderr, /download of build \S+ failed/);
  assert.equal(existsSync(artifactPath(download)), false);
  assert.equal(existsSync(`${artifactPath(download)}.part`), false);

  for (const r of [start, install, download]) assert.deepEqual(leaks(r), []);
});

test("the proof reads real bundletool output: FOREGROUND_SERVICE*, AD_ID and hex mediaPlayback are each reported", () => {
  const r = run([SHA, "android", "production"], {
    env: { FAKE_MANIFEST: join(dir, "manifest-REAL.xml") },
  });
  assert.equal(r.status, 4, r.stderr);
  assert.match(r.stderr, /manifest proof FAILED .* do not upload it/);
  const p = proofOf(r);
  assert.equal(p.sha256, ARTIFACT_SHA);
  assert.equal(p.manifest.package, "com.academorix.fixture");
  assert.equal(p.manifest.versionName, "1.1.0");
  assert.equal(p.manifest.versionCode, "42");
  assert.deepEqual(p.manifest.usesPermissions, [
    "android.permission.CAMERA",
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.INTERNET",
    "android.permission.WRITE_EXTERNAL_STORAGE",
    "com.google.android.gms.permission.AD_ID",
  ]);
  const fgs = p.manifest.foregroundServicePermissions;
  assert.equal(fgs["android.permission.FOREGROUND_SERVICE"], "yes");
  assert.equal(fgs["android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"], "yes");
  assert.equal(fgs["android.permission.FOREGROUND_SERVICE_DATA_SYNC"], "yes");
  assert.equal(fgs["android.permission.FOREGROUND_SERVICE_CAMERA"], "no");
  assert.equal(fgs["android.permission.FOREGROUND_SERVICE_MICROPHONE"], "no");
  assert.equal(p.manifest.adId, "yes");
  assert.deepEqual(
    p.manifest.mediaPlaybackServices.map((s) => [s.name, s.foregroundServiceType, s.types]),
    [
      [
        "expo.modules.video.playbackService.ExpoVideoPlaybackService",
        "0x00000002",
        ["mediaPlayback"],
      ],
      ["com.example.SyncService", "0x00000003", ["dataSync", "mediaPlayback"]],
    ],
  );
  assert.deepEqual(
    p.manifest.services.find((s) => s.name === "com.example.PlainService")?.mediaPlayback,
    false,
  );
  assert.deepEqual(
    [
      p.acceptance.noForegroundServicePermission,
      p.acceptance.noAdId,
      p.acceptance.noMediaPlaybackService,
      p.acceptance.pass,
    ],
    [false, false, false, false],
  );
  const text = readFileSync(`${artifactPath(r)}.proof.txt`, "utf8");
  assert.match(text, /AD_ID {8}yes/);
  assert.match(text, /FOREGROUND_SERVICE_MEDIA_PLAYBACK {2}yes/);
  assert.match(
    text,
    /mediaPlayback services {2}expo\.modules\.video\.playbackService\.ExpoVideoPlaybackService, com\.example\.SyncService/,
  );
  assert.match(text, /RESULT {7}FAIL/);
  assert.match(r.log, /proof=FAIL/);
  assert.deepEqual(leaks(r), []);
});

test("the proof copes with raw flag names, wrapped attributes and quoted '>'; version expectations bite", () => {
  const r = run(
    [SHA, "android", "production", "--expect-version-name", "1.1.0", "--min-version-code", "42"],
    {
      env: { FAKE_MANIFEST: join(dir, "manifest-RAW.xml") },
    },
  );
  assert.equal(r.status, 4);
  const p = proofOf(r);
  assert.equal(p.manifest.package, "com.academorix.raw");
  assert.equal(p.manifest.versionName, "1.0.9");
  assert.deepEqual(p.manifest.usesPermissions, [
    "android.permission.FOREGROUND_SERVICE_MICROPHONE",
  ]);
  assert.equal(
    p.manifest.foregroundServicePermissions["android.permission.FOREGROUND_SERVICE_MICROPHONE"],
    "yes",
  );
  assert.equal(p.manifest.adId, "no");
  assert.deepEqual(
    p.manifest.mediaPlaybackServices.map((s) => [s.name, s.types]),
    [["com.example.Raw", ["dataSync", "mediaPlayback"]]],
  );
  assert.deepEqual(p.acceptance.versionName, { expected: "1.1.0", actual: "1.0.9", ok: false });
  assert.deepEqual(p.acceptance.versionCode, { min: 42, actual: "7", ok: false });

  // a clean manifest still fails when only the version is wrong
  const version = run([SHA, "android", "production", "--expect-version-name", "1.2.0"]);
  assert.equal(version.status, 4);
  assert.equal(proofOf(version).acceptance.noForegroundServicePermission, true);
  assert.equal(proofOf(version).acceptance.pass, false);
  const code = run([SHA, "android", "production", "--min-version-code", "43"]);
  assert.equal(code.status, 4);
  assert.equal(proofOf(code).acceptance.versionCode.ok, false);
});

test("an iOS build downloads the .ipa with no manifest step; an APK profile gets an .apk", () => {
  const ios = run(
    [SHA, "ios", "production", "--expect-version-name", "1.1.0", "--min-version-code", "42"],
    {
      env: { FAKE_URL: `https://expo.dev/artifacts/eas/fake-${BUILD_ID}.ipa` },
      fakebin: makeFakes(join(dir, "fakebin-nojava"), { omit: ["java"] }),
    },
  );
  assert.equal(ios.status, 0, ios.stderr);
  const p = proofOf(ios, "ipa", "ios");
  assert.match(p.manifest.source, /not applicable/);
  assert.equal(p.manifest.versionSource, "eas build:view");
  assert.equal(p.acceptance.pass, true);
  assert.equal(p.sha256, ARTIFACT_SHA);
  assert.match(calls(ios, "eas")[0], /build --platform ios --profile production/);

  const apk = run([SHA, "android", "preview"], {
    env: { FAKE_URL: `https://expo.dev/artifacts/eas/fake-${BUILD_ID}.apk` },
  });
  assert.equal(apk.status, 0, apk.stderr);
  assert.equal(calls(apk, "java").length, 0);
  assert.equal(proofOf(apk, "apk", "android", "preview").manifest.versionCode, "42");

  const mismatch = run([SHA, "ios", "production"], { env: { FAKE_URL: URL_AAB } });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /a \.aab artifact does not fit platform ios/);
  for (const r of [ios, apk, mismatch]) assert.deepEqual(leaks(r), []);
});

test("an artifact link outside https://*.expo.dev is never fetched", () => {
  for (const url of [
    "http://expo.dev/artifacts/eas/x.aab",
    "https://expo.dev.evil.example/x.aab",
    "https://evil.example/expo.dev/x.aab",
    "https://expo.dev/artifacts/eas/x.aab?u=1",
    "https://expo.dev/artifacts/eas/x.zip",
    "",
  ]) {
    const r = run([SHA, "android", "production"], { env: { FAKE_URL: url } });
    assert.equal(r.status, 1, url);
    assert.match(r.stderr, /artifact link is not an https:\/\/…expo\.dev/);
    assert.equal(calls(r, "curl").length, 0, url);
  }
});

test("preflight: a wrong bundletool jar or missing tools stop before any network call, with exact owner steps", () => {
  const pin = run([SHA, "android", "production"], { jarSha: "0".repeat(64) });
  assert.equal(pin.status, 1);
  assert.match(
    pin.stderr,
    /bundletool jar .* has sha256 [0-9a-f]{64}, not the pinned 0{64} \(bundletool 1\.18\.3\)/,
  );
  assert.equal(networkCalls(pin), 0);

  const bare = run([SHA, "android", "production"], {
    fakebin: makeFakes(join(dir, "fakebin-bare"), { omit: ["java", "eas", "pnpm"] }),
    env: { MOBILE_BUILD_BUNDLETOOL_JAR: join(dir, "no-such.jar") },
  });
  assert.equal(bare.status, 1);
  assert.match(bare.stderr, /not ready; owner steps:/);
  assert.match(bare.stderr, /Java 17: sudo apt-get install -y openjdk-17-jre-headless/);
  assert.match(
    bare.stderr,
    /bundletool 1\.18\.3: sudo curl -fsSL -o \S+no-such\.jar https:\/\/github\.com\/google\/bundletool\/releases\/download\/1\.18\.3\/bundletool-all-1\.18\.3\.jar && echo 'a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29 {2}\S+' \| sha256sum -c -/,
  );
  assert.match(
    bare.stderr,
    /eas-cli 27\.11\.0: sudo mkdir -p \S+\/eas-cli && sudo env HOME=\/work\/tmp\/eas-cli-install XDG_CACHE_HOME=\/work\/tmp\/eas-cli-install\/cache \S+\/bin\/pnpm --dir \S+\/eas-cli add eas-cli@27\.11\.0 --store-dir \/work\/tmp\/eas-cli-install\/store --config\.package-import-method=copy && sudo rm -rf \/work\/tmp\/eas-cli-install/,
  );
  assert.match(bare.stderr, /pnpm 12\.16\.1 at \S+\/bin\/pnpm is missing/);
  assert.equal(networkCalls(bare), 0);

  const oldPnpm = run([SHA, "android", "production"], { env: { FAKE_PNPM_VERSION: "10.0.0" } });
  assert.equal(oldPnpm.status, 1);
  assert.match(oldPnpm.stderr, /is '10\.0\.0', the commit needs 12\.16\.1/);

  let lockedStore = "";
  const noFolders = run([SHA, "android", "production"], {
    prepare: ({ state, store }) => {
      rmSync(join(state, "artifacts"), { recursive: true });
      lockedStore = store;
      chmodSync(store, 0o555);
    },
  });
  chmodSync(lockedStore, 0o755);
  assert.equal(noFolders.status, 1);
  assert.match(
    noFolders.stderr,
    /artifacts missing or not writable: sudo install -d -o academorix-deploy -g build -m 2750/,
  );
  assert.match(
    noFolders.stderr,
    /the pnpm store \S+ is not writable by \S+ \(installs update its index and hard-link its files\): sudo usermod -aG build academorix-deploy/,
  );

  const inodes = run([SHA, "android", "production"], {
    env: { MOBILE_BUILD_MIN_FREE_INODES: "999999999999" },
  });
  assert.equal(inodes.status, 1);
  assert.match(inodes.stderr, /free inodes on .* \(needs 999999999999\); nothing was built/);
  for (const r of [pin, bare, oldPnpm, noFolders, inodes]) assert.equal(networkCalls(r), 0);
});

test("copy guard: unsafe work roots and a planted symlink are refused; a crashed run's leftovers are replaced", () => {
  for (const root of ["/", "relative/path", `${dir}/a/../work`, `${dir}/trailing/`]) {
    const r = run([SHA, "android", "production"], { workRoot: root });
    assert.ok(r.status === 2, `${root}: ${r.status} ${r.stderr}`);
    assert.equal(networkCalls(r), 0);
  }
  const target = join(dir, "victim");
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, "keep.txt"), "keep");
  const linkRoot = join(dir, "work-link");
  symlinkSync(target, linkRoot);
  const viaLink = run([SHA, "android", "production"], { workRoot: linkRoot });
  assert.equal(viaLink.status, 1);
  assert.match(viaLink.stderr, /work root .* is missing or a symlink/);

  const planted = run([SHA, "android", "production"], {
    prepare: ({ work }) => symlinkSync(target, join(work, `${SHA}-android-production`)),
  });
  assert.equal(planted.status, 1);
  assert.match(planted.stderr, /copy guard: .* is a symlink/);
  assert.equal(readFileSync(join(target, "keep.txt"), "utf8"), "keep");
  assert.equal(networkCalls(planted), 0);

  const leftover = run([SHA, "android", "production"], {
    prepare: ({ work }) => {
      mkdirSync(join(work, `${SHA}-android-production`, "stale"), { recursive: true });
      mkdirSync(join(work, `${SHA}-android-production.run`), { recursive: true });
    },
  });
  assert.equal(leftover.status, 0, leftover.stderr);
  assert.match(leftover.log, /LEFTOVER removed/);
  assert.deepEqual(readdirSync(leftover.work), [".academorix-mobile-build.lock"]);
});

test("one build at a time: a held lock refuses a second run", () => {
  let lockedWork = "";
  const r = run([SHA, "android", "production"], {
    prepare: ({ work }) => {
      lockedWork = work;
      // A holder that keeps the lock for 5 s and then lets go by itself.
      spawn(
        join(sysbin, "flock"),
        ["-o", join(work, ".academorix-mobile-build.lock"), join(sysbin, "sleep"), "5"],
        {
          stdio: "ignore",
        },
      ).unref();
      // wait until the holder has the lock
      for (let i = 0; i < 50; i += 1) {
        const probe = spawnSync(join(sysbin, "flock"), [
          "-n",
          join(work, ".academorix-mobile-build.lock"),
          "true",
        ]);
        if (probe.status !== 0) break;
        spawnSync(join(sysbin, "sleep"), ["0.1"]);
      }
    },
  });
  assert.ok(lockedWork);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /another academorix-mobile-build is running/);
  assert.equal(networkCalls(r), 0);
});

// =================================================================================================================
// Mutation check: each rule, removed, makes its check fail.
// =================================================================================================================
const SOURCE = readFileSync(TOOL, "utf8");
const MUTANTS = [
  {
    rule: "sha must be 7-40 lowercase hex",
    edits: [['[[ "$sha_in" =~ ^[0-9a-f]{7,40}$ ]] ||', '[[ "$sha_in" =~ ^.+$ ]] ||']],
    args: ["HEAD", "android", "production"],
    bites: (r) => r.status !== 2 || networkCalls(r) > 0,
  },
  {
    rule: "platform must be android or ios",
    edits: [['case "$platform_in" in android | ios)', 'case "$platform_in" in *)']],
    args: [SHA, "web", "production"],
    bites: (r) => !/refused: the platform must be android or ios/.test(r.stderr),
  },
  {
    rule: "profile must be a key of eas.json build",
    edits: [['type == "object" and has($p)', 'type == "object" and true']],
    args: [SHA, "android", "nope"],
    bites: (r) => r.status !== 2 || networkCalls(r) > 0,
  },
  {
    rule: "the token is never exported",
    edits: [
      [
        'read_expo_token\nlog "TOKEN read',
        'read_expo_token\nexport EXPO_TOKEN="$expo_token"\nlog "TOKEN read',
      ],
    ],
    args: [SHA, "android", "production"],
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "the token is never an argument",
    edits: [
      [
        '"$eas_bin" "$@" 2> >(redact_stream >&2) &',
        '"$eas_bin" "$@" "--token=$expo_token" 2> >(redact_stream >&2) &',
      ],
    ],
    args: [SHA, "android", "production"],
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "an empty token fails closed",
    edits: [
      ['if [ -z "$expo_token" ]; then fail 1', "if false; then fail 1"],
      ['if ! [[ "$expo_token" =~ ^[[:graph:]]{8,}$ ]]; then', "if false; then"],
    ],
    args: [SHA, "android", "production"],
    env: { FAKE_SECRET: "empty" },
    bites: (r) => calls(r, "eas").length > 0,
  },
  {
    rule: "eas output is redacted by value",
    edits: [
      ['if [ -n "${expo_token:-}" ]; then line="${line//"$expo_token"/[redacted]}"; fi', ":"],
    ],
    args: [SHA, "android", "production"],
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "credential and environment lines are dropped",
    edits: [
      [
        'case "$lower" in *token* | *secret* | *password* | *authorization* | *bearer* | *cookie*) continue ;; esac',
        ":",
      ],
    ],
    args: [SHA, "android", "production"],
    bites: (r) => /EXPO_TOKEN=|Bearer/.test(r.stderr),
  },
  {
    rule: "Infisical's error text is discarded",
    edits: [
      [
        '--path="$INF_PATH" --plain --silent --domain="$id_api" 2>/dev/null &',
        '--path="$INF_PATH" --plain --silent --domain="$id_api" &',
      ],
    ],
    args: [SHA, "android", "production"],
    env: { FAKE_SECRET: "missing" },
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "ERRORED ends the poll",
    edits: [["      ERRORED)\n", "      ERRORED_NOT)\n"]],
    args: [SHA, "android", "production"],
    env: { FAKE_POLL: "ERRORED", MOBILE_BUILD_TIMEOUT_SECONDS: "2" },
    bites: (r) => !/errored \(EAS_BUILD_FAILED\)/.test(r.stderr),
  },
  {
    rule: "CANCELED ends the poll",
    edits: [["      CANCELED | CANCELLED)\n", "      CANCELED_NOT)\n"]],
    args: [SHA, "android", "production"],
    env: { FAKE_POLL: "CANCELED", MOBILE_BUILD_TIMEOUT_SECONDS: "2" },
    bites: (r) => !/was cancelled/.test(r.stderr),
  },
  {
    rule: "the poll times out",
    edits: [['if [ "$SECONDS" -ge "$deadline" ]; then', "if false; then"]],
    args: [SHA, "android", "production"],
    env: { FAKE_POLL: "IN_PROGRESS", MOBILE_BUILD_TIMEOUT_SECONDS: "1" },
    timeout: 8_000,
    bites: (r) => r.status !== 3,
  },
  {
    rule: "core dumps are off",
    edits: [["\nulimit -c 0\n", "\n:\n"]],
    args: [SHA, "android", "production"],
    bites: (r) => /eas-env ulimit=(?!0 )/.test(r.fake),
  },
  {
    rule: "FOREGROUND_SERVICE* permissions are detected",
    edits: [["yn(. as $p | $perms | index([$p]) != null)", "yn(false)"]],
    args: [SHA, "android", "production"],
    env: { FAKE_MANIFEST: join(dir, "manifest-REAL.xml") },
    bites: (r) =>
      proofOf(r).manifest.foregroundServicePermissions["android.permission.FOREGROUND_SERVICE"] !==
      "yes",
  },
  {
    rule: "AD_ID is detected",
    edits: [
      [
        '($perms | index(["com.google.android.gms.permission.AD_ID"]) != null) as $adId',
        "false as $adId",
      ],
    ],
    args: [SHA, "android", "production"],
    env: { FAKE_MANIFEST: join(dir, "manifest-REAL.xml") },
    bites: (r) => proofOf(r).manifest.adId !== "yes",
  },
  {
    rule: "hex foregroundServiceType is decoded",
    edits: [["if (t ~ /^0[xX][0-9a-fA-F]+$/) v = hexval(t)", "if (0) v = hexval(t)"]],
    args: [SHA, "android", "production"],
    env: { FAKE_MANIFEST: join(dir, "manifest-REAL.xml") },
    bites: (r) => proofOf(r).manifest.mediaPlaybackServices.length !== 2,
  },
  {
    rule: "a failed version check fails the proof",
    edits: [["(if .versionName == null then null else .versionName.ok end)", "null"]],
    args: [SHA, "android", "production", "--expect-version-name", "1.2.0"],
    bites: (r) => r.status !== 4,
  },
  {
    rule: "the bundletool jar is pinned",
    edits: [['[ "$jar_have" = "$jar_pin" ] ||', "true ||"]],
    args: [SHA, "android", "production"],
    jarSha: "0".repeat(64),
    bites: (r) => r.status !== 1 || networkCalls(r) > 0,
  },
  {
    rule: "the copy guard refuses a symlink",
    edits: [
      ['if [ -L "$p" ]; then fail 1 "copy guard: \'$p\' is a symlink"; fi', ":"],
      [
        'if [ -e "$p" ] && [ "$(readlink -f -- "$p")" != "$p" ]; then fail 1 "copy guard: \'$p\' resolves elsewhere"; fi',
        ":",
      ],
    ],
    args: [SHA, "android", "production"],
    prepare: ({ work }) => {
      const victim = join(work, "..", "victim");
      mkdirSync(victim);
      symlinkSync(victim, join(work, `${SHA}-android-production`));
    },
    bites: (r) => !/copy guard/.test(r.stderr),
  },
  {
    rule: "unsafe work roots are refused",
    edits: [["fail 2 \"work root '$work_root' is not allowed\"", ":"]],
    args: [SHA, "android", "production"],
    workRoot: `${dir}/a/../work`,
    bites: (r) => !/is not allowed/.test(r.stderr),
  },
  {
    rule: "the artifact link must be https://*.expo.dev",
    edits: [
      [
        "^https://([a-z0-9-]+\\.)*expo\\.dev/[A-Za-z0-9._~/%-]+\\.(aab|apk|ipa)$",
        "^(https?://.*)\\.(aab|apk|ipa)$",
      ],
    ],
    args: [SHA, "android", "production"],
    env: { FAKE_URL: "http://evil.example/x.aab" },
    bites: (r) => calls(r, "curl").length > 0,
  },
];

test("mutation check: every rule bites", () => {
  let n = 0;
  for (const m of MUTANTS) {
    let src = SOURCE;
    for (const [from, to] of m.edits) {
      assert.equal(
        src.split(from).length,
        2,
        `${m.rule}: the code to mutate is no longer exactly once in the tool`,
      );
      src = src.replace(from, to);
    }
    n += 1;
    const tool = join(dir, `mutant-${n}`);
    writeFileSync(tool, src);
    chmodSync(tool, 0o755);
    const r = run(m.args, {
      tool,
      env: m.env,
      jarSha: m.jarSha,
      prepare: m.prepare,
      workRoot: m.workRoot,
      timeout: m.timeout,
    });
    assert.equal(m.bites(r), true, `mutant "${m.rule}" survived: ${r.status} ${r.stderr}`);
  }
});

test("the unmutated tool passes every mutant's check", () => {
  for (const m of MUTANTS) {
    const r = run(m.args, {
      env: m.env,
      jarSha: m.jarSha,
      prepare: m.prepare,
      workRoot: m.workRoot,
      timeout: 30_000,
    });
    assert.equal(
      m.bites(r),
      false,
      `"${m.rule}" check fails on the real tool: ${r.status} ${r.stderr}`,
    );
  }
});
