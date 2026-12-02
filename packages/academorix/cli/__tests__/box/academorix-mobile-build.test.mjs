// academorix-mobile-build with fakes only (ACA-2868): fake `infisical`, `eas`, `pnpm`, `curl` and `java` on a PATH
// that holds no real copy of them, a throwaway hub, fake values with a fake- prefix. Never real EAS or Infisical.
// Proves the threat model in the tool's header: the token reaches the eas child's environment and nothing else
// (no other child, no argument, no output, no log, no file, no core dump); arguments are refused before any
// network call; the poll ends on finished / errored / cancelled / timeout; the artifact path and sha256 are
// recorded; the manifest proof reads a real `bundletool dump manifest` (1.18.3) output correctly; a build and
// --check run the same frozen offline install (the fake pnpm fails like pnpm 12.16.1 offline without
// --config.minimum-release-age=0), and --check then proves EXPO_TOKEN is present and non-empty without printing,
// logging or keeping it (a sentinel value is searched for everywhere). The last test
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
const TOOL = join(HERE, "../../src/core/scripts/box/academorix-mobile-build");
const dir = realpathSync(mkdtempSync(join(tmpdir(), "mobile-build-test-")));
after(() => rmSync(dir, { recursive: true, force: true }));

const SECRETS = {
  identity: "fake-identity-secret-for-mobile-build-tests",
  access: "fake-infisical-access-for-mobile-build-tests",
  expo: "fake-exporobot-value-0123456789abcdef",
};
const BUILD_ID = "0f3c2a5e-1b2d-4c6e-8f90-a1b2c3d4e5f6";
const UPDATE_GROUP = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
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
  // w3: the production EAS Update approval check reads the marker's mode and the approver list.
  "stat",
  "sed",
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
// The real eas fake lives in the installed eas-cli tree (see installEas); an `eas` on PATH is a decoy that the tool
// must never call (T14).
let EAS_BODY = "";
const DECOY_EAS = `note "path-eas-called $0 $*"\nexit 1`;
function makeFakes(binDir, { omit = [] } = {}) {
  mkdirSync(binDir, { recursive: true });
  const all = {
    infisical: `record "infisical-$1" "$@"
note "infisical-env home=$HOME tmp=\${TMPDIR:-} update=\${INFISICAL_DISABLE_UPDATE_CHECK:-} stdin=$(readlink /proc/$$/fd/0)"
case "$1" in
  login)
    [ "\${INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET:-}" = "$(cat "$FAKE_SECRETS/identity")" ] || { echo "invalid client secret" >&2; exit 1; }
    [ "\${FAKE_LOGIN:-ok}" = ok ] || { echo "login refused for $(cat "$FAKE_SECRETS/identity")" >&2; exit 1; }
    mkdir -p "$HOME/.infisical" && cat "$FAKE_SECRETS/access" > "$HOME/.infisical/session"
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
note "eas-self $0"
if [ -n "\${EXPO_TOKEN:-}" ]; then note "eas-token-sha $(printf '%s' "$EXPO_TOKEN" | sha256sum | cut -c1-64)"; fi
note "eas-env ulimit=$(ulimit -c) vcs=\${EAS_NO_VCS:-} root=\${EAS_PROJECT_ROOT:-} pwd=$PWD home=$HOME tmp=\${TMPDIR:-} stdin=$(readlink /proc/$$/fd/0) fd9=$([ -e /proc/$$/fd/9 ] && echo open || echo closed) nodeopts=\${NODE_OPTIONS:-none}"
if grep -rqF -f "$FAKE_SECRETS/expo" "\${EAS_PROJECT_ROOT:-/nonexistent}" 2>/dev/null; then note "eas-tree dirty"; else note "eas-tree clean"; fi
# Like a real CLI, it caches its credential under HOME; the tool must remove that HOME with the run folder.
mkdir -p "$HOME/.expo" && printf '%s' "\${EXPO_TOKEN:-}" > "$HOME/.expo/state.json"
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
  update)
    [ "\${FAKE_UPDATE:-ok}" = ok ] || { echo "update refused \${EXPO_TOKEN:-}" >&2; exit 1; }
    printf '[{"id":"%s","group":"%s","platform":"android","runtimeVersion":"1.1.0","note":"%s"}]\\n' "\${FAKE_BUILD_ID}" "\${FAKE_UPDATE_GROUP}" "\${EXPO_TOKEN:-}" ;;
  build:view)
    n=$(( $(cat "$FAKE_STATE/polls" 2>/dev/null || echo 0) + 1 ))
    echo "$n" > "$FAKE_STATE/polls"
    IFS=, read -ra seq <<< "\${FAKE_POLL:-FINISHED}"
    i=$((n - 1)); [ "$i" -lt "\${#seq[@]}" ] || i=$((\${#seq[@]} - 1))
    st="\${seq[$i]}"
    case "$st" in
      FAIL) echo "network error EXPO_TOKEN=\${EXPO_TOKEN:-}" >&2; echo "\${EXPO_TOKEN:-}"; exit 1 ;;
      GARBAGE) echo "not json \${EXPO_TOKEN:-}"; exit 0 ;;
      ESCERR|ESCURL)
        # JSON with the token written as \\u escapes: a raw-text redaction cannot see it, only the decoded fields can.
        node -e 'const t=process.env.EXPO_TOKEN||"";const e=[...t].map((c)=>"\\\\u"+c.charCodeAt(0).toString(16).padStart(4,"0")).join("");const st=process.argv[1];let o=JSON.stringify({id:process.argv[2],status:st==="ESCERR"?"ERRORED":"FINISHED",appVersion:"1.1.0",appBuildVersion:"42",artifacts:{buildUrl:st==="ESCURL"?"https://expo.dev/artifacts/eas/__ESC__.aab":process.env.FAKE_URL},error:st==="ESCERR"?{errorCode:"EAS_BUILD_FAILED",message:"__PAD__"}:null});o=o.replace("__PAD__","x".repeat(285)+" gradle __ESC__ end").replace("__ESC__",e);console.log(o)' "$st" "$2"
        exit 0 ;;
    esac
    err=null
    [ "$st" = ERRORED ] && err="{\\"errorCode\\":\\"EAS_BUILD_FAILED\\",\\"message\\":\\"gradle failed; value \${EXPO_TOKEN:-}\\"}"
    printf '{"id":"%s","status":"%s","appVersion":"%s","appBuildVersion":"%s","artifacts":{"buildUrl":"%s"},"error":%s,"echo":"%s"}\\n' \\
      "$2" "$st" "\${FAKE_APP_VERSION:-1.1.0}" "\${FAKE_APP_BUILD:-42}" "\${FAKE_URL}" "$err" "\${EXPO_TOKEN:-}" ;;
esac`,
    pnpm: `if [ "$1" = --version ]; then echo "\${FAKE_PNPM_VERSION:-12.16.1}"; exit 0; fi
record pnpm "$@"
note "pnpm-cwd $PWD"
note "pnpm-umask $(umask)"
note "pnpm-home $HOME"
[ "\${FAKE_PNPM:-ok}" = ok ] || { echo "ERR_PNPM_NO_OFFLINE_TARBALL" >&2; exit 1; }
# Like pnpm 12.16.1 (the first real run, 30 Nov): an offline install first checks the lockfile against the
# minimum-release-age policy, which needs registry metadata that a fresh HOME cache does not have offline.
case " $* " in
  *" --config.minimum-release-age=0 "*) ;;
  *" --offline "*) echo " ERR_PNPM_NO_OFFLINE_META  Failed to resolve @aws-cdk/asset-node-proxy-agent-v6 in package mirror" >&2; exit 1 ;;
esac
# Someone turns apport back on while the install runs: the re-check before the token read must catch it.
if [ "\${FAKE_PNPM_PIPE_CORES:-}" = yes ]; then echo '|/usr/share/apport/apport -p%p -- %E' > "$MOBILE_BUILD_CORE_PATTERN_FILE"; fi
mkdir -p node_modules apps/academorix/mobile/node_modules`,
    curl: `record curl "$@"
out=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2 ;; -*) shift ;; *) url="$1"; shift ;; esac; done
[ "\${FAKE_CURL:-ok}" = ok ] || { echo "curl: (22) The requested URL returned error: 404" >&2; exit 22; }
if [ -n "\${FAKE_CURL_TAMPER:-}" ]; then echo tampered >> "$FAKE_CURL_TAMPER"; fi
cp "$FAKE_ARTIFACT" "$out"`,
    java: `if [ "$1" = -version ]; then echo 'openjdk version "17"' >&2; exit 0; fi
record java "$@"
case " $* " in *" dump manifest --bundle="*) ;; *) echo "unexpected bundletool call" >&2; exit 1 ;; esac
cat "$FAKE_MANIFEST"`,
  };
  EAS_BODY = all.eas;
  for (const [name, body] of Object.entries(all))
    if (!omit.includes(name)) fake(binDir, name, name === "eas" ? DECOY_EAS : body);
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
// ---- the eas-cli pin (T14): the REAL package.json and lockfile committed at packages/academorix/cli/src/core/scripts/box/eas-cli ----
// The tests read the committed files (never the npm registry): the lockfile the tool pins is the lockfile the
// fixtures install, so a regenerated lockfile fails the pin test until the tool's EAS_LOCK_SHA256 changes with it.
const EAS_PKG = readFileSync(
  join(HERE, "..", "..", "src", "core", "scripts", "box", "eas-cli", "package.json"),
  "utf8",
);
const EAS_LOCK = readFileSync(
  join(HERE, "..", "..", "src", "core", "scripts", "box", "eas-cli", "package-lock.json"),
  "utf8",
);
const EAS_LOCK_SHA = createHash("sha256")
  .update(
    readFileSync(
      join(HERE, "..", "..", "src", "core", "scripts", "box", "eas-cli", "package-lock.json"),
    ),
  )
  .digest("hex");
const shaOf = (text) => createHash("sha256").update(text).digest("hex");
// A real, transitive package of the committed lockfile (not the root, not eas-cli itself).
const REAL_DEP = Object.keys(JSON.parse(EAS_LOCK).packages).find(
  (k) => k !== "" && k !== "node_modules/eas-cli" && JSON.parse(EAS_LOCK).packages[k].integrity,
);
// lockMutated(change): the committed lockfile with one change, as JSON text.
function lockMutated(change) {
  const l = JSON.parse(EAS_LOCK);
  change(l);
  return `${JSON.stringify(l, null, 2)}\n`;
}
// npm ci writes node_modules/.package-lock.json: the same entries without the root.
function hiddenLockOf(lockText) {
  const l = JSON.parse(lockText);
  const packages = { ...l.packages };
  delete packages[""];
  return `${JSON.stringify({ name: l.name, version: l.version, lockfileVersion: 3, requires: true, packages }, null, 2)}\n`;
}

// makeHub(name, { lock }): one commit made with plumbing only; `lock` is the committed packages/academorix/cli/src/core/scripts/box/eas-cli lockfile
// (null: the commit has none).
function makeHub(name, { lock = EAS_LOCK } = {}) {
  const hubsrc = join(dir, name);
  mkdirSync(join(hubsrc, "apps", "academorix", "mobile"), { recursive: true });
  mkdirSync(
    join(hubsrc, "packages", "academorix", "cli", "src", "core", "scripts", "box", "eas-cli"),
    { recursive: true },
  );
  writeFileSync(
    join(hubsrc, "package.json"),
    JSON.stringify({ name: "fixture", packageManager: "pnpm@12.16.1" }),
  );
  writeFileSync(join(hubsrc, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  writeFileSync(join(hubsrc, ".easignore"), "node_modules/\n");
  writeFileSync(
    join(hubsrc, "apps", "academorix", "mobile", "eas.json"),
    JSON.stringify({
      cli: { version: ">= 16.0.0", appVersionSource: "remote" },
      build: {
        base: { pnpm: "12.16.1" },
        production: {
          extends: "base",
          distribution: "store",
          autoIncrement: true,
          channel: "production",
          environment: "production",
        },
        staging: {
          extends: "base",
          distribution: "store",
          autoIncrement: true,
          channel: "staging",
          environment: "preview",
        },
        preview: { extends: "base", distribution: "internal", android: { buildType: "apk" } },
      },
    }),
  );
  writeFileSync(
    join(hubsrc, "apps", "academorix", "mobile", "app.json"),
    '{"expo":{"name":"fixture","version":"1.1.0"}}',
  );
  writeFileSync(
    join(
      hubsrc,
      "packages",
      "academorix",
      "cli",
      "src",
      "core",
      "scripts",
      "box",
      "eas-cli",
      "package.json",
    ),
    EAS_PKG,
  );
  if (lock !== null)
    writeFileSync(
      join(
        hubsrc,
        "packages",
        "academorix",
        "cli",
        "src",
        "core",
        "scripts",
        "box",
        "eas-cli",
        "package-lock.json",
      ),
      lock,
    );
  git(hubsrc, "init", "-q");
  git(hubsrc, "add", "-A");
  const sha = git(hubsrc, "commit-tree", git(hubsrc, "write-tree"), "-m", "fixture");
  git(hubsrc, "update-ref", "refs/heads/main", sha);
  git(hubsrc, "symbolic-ref", "HEAD", "refs/heads/main");
  // A commit on no reviewed branch (a pushed topic branch): same tree, never on development or main.
  const side = git(hubsrc, "commit-tree", git(hubsrc, "write-tree"), "-p", sha, "-m", "topic");
  git(hubsrc, "update-ref", "refs/heads/topic", side);
  return { hub: join(hubsrc, ".git"), sha, side };
}
const MAIN_HUB = makeHub("hubsrc");
const { sha: SHA, side: SIDE, hub: HUB } = MAIN_HUB;
// Commits whose committed eas-cli lockfile is missing or bad; the box's installed copy (opts.eas.lock) can match it.
const HUB_NOLOCK = makeHub("hubsrc-nolock", { lock: null });
const BAD_PIN_LOCK = lockMutated((l) => {
  l.packages[""].dependencies["eas-cli"] = "27.10.0";
  l.packages["node_modules/eas-cli"].version = "27.10.0";
});
const HUB_BADPIN = makeHub("hubsrc-badpin", { lock: BAD_PIN_LOCK });
const NO_INTEGRITY_LOCK = lockMutated((l) => {
  delete l.packages[REAL_DEP].integrity;
});
// Lockfiles that are not the pinned one: the tests tell the tool to pin them (MOBILE_BUILD_EAS_LOCK_SHA256), so the
// check under test is the one that fires, not the pin.
const PIN_OF = (lock) => ({ MOBILE_BUILD_EAS_LOCK_SHA256: shaOf(lock) });
const HUB_NOINTEGRITY = makeHub("hubsrc-nointegrity", { lock: NO_INTEGRITY_LOCK });
// A valid lockfile (one more trailing newline) that is not the one the tool pins.
const OTHER_LOCK = `${EAS_LOCK}\n`;
const HUB_OTHERLOCK = makeHub("hubsrc-otherlock", { lock: OTHER_LOCK });

// installEas(dir, { lock, version, mutate }): the pinned tree as the owner block leaves it: package.json, the
// lockfile, node_modules/.package-lock.json, node_modules/eas-cli/package.json and the fake eas in .bin.
function installEas(easDir, { lock = EAS_LOCK, version = "27.11.0", mutate } = {}) {
  mkdirSync(join(easDir, "node_modules", "eas-cli"), { recursive: true });
  mkdirSync(join(easDir, "node_modules", ".bin"), { recursive: true });
  writeFileSync(join(easDir, "package.json"), EAS_PKG);
  writeFileSync(join(easDir, "package-lock.json"), lock);
  writeFileSync(join(easDir, "node_modules", ".package-lock.json"), hiddenLockOf(lock));
  writeFileSync(
    join(easDir, "node_modules", "eas-cli", "package.json"),
    JSON.stringify({ name: "eas-cli", version }),
  );
  fake(join(easDir, "node_modules", ".bin"), "eas", EAS_BODY);
  if (mutate) mutate(easDir);
}

// ---- fixtures: manifests as bundletool 1.18.3 prints them ----
// REAL is the exact, byte-for-byte output of `bundletool dump manifest` (1.18.3) on a bundle built from an aapt2
// proto manifest (box 1, 29 Nov 2026): attributes sorted, indented blank lines, flag values such as
// foregroundServiceType printed as hex. The bundle's source manifest is fixtures/bundletool-fixture-source.xml.
const REAL = readFileSync(
  join(
    HERE,
    "..",
    "..",
    "src",
    "core",
    "scripts",
    "box",
    "fixtures",
    "bundletool-1.18.3-dump-manifest.xml",
  ),
  "utf8",
);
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

// The API gate stub (deploy split w2): records its argv and which secret values its environment holds, prints one
// verdict line and exits FAKE_GATE_RC.
const GATE_STUB = `import { appendFileSync, readFileSync } from "node:fs";
const argv = process.argv.slice(2).join(" ");
const env = Object.values(process.env).join("\\n");
let envleak = "";
let argleak = "";
for (const n of ["identity", "access", "expo"]) {
  for (const v of readFileSync(\`\${process.env.FAKE_SECRETS}/\${n}\`, "utf8").split("\\n").filter(Boolean)) {
    if (env.includes(v)) envleak += \`\${n},\`;
    if (argv.includes(v)) argleak += \`\${n},\`;
  }
}
// w3: \`calls\` (the release's call list) prints one, from its --name, --version and --sha.
if (process.argv[2] === "calls") {
  appendFileSync(process.env.FAKE_LOG, \`api-calls\\tenv=\${envleak}\\targv=\${argleak}\\t\${argv}\\n\`);
  if (process.env.FAKE_CALLS_RC) process.exit(Number(process.env.FAKE_CALLS_RC));
  const a = process.argv.slice(3);
  const at = (k) => a[a.indexOf(k) + 1];
  console.log(JSON.stringify({ format: 1, client: at("--name"), version: at("--version"), sha: at("--sha"), calls: [] }));
  process.exit(0);
}
appendFileSync(process.env.FAKE_LOG, \`api-gate\\tenv=\${envleak}\\targv=\${argleak}\\t\${argv}\\n\`);
const rc = Number(process.env.FAKE_GATE_RC ?? "0");
console.log(rc === 0 ? "OK: all 3 API calls of the release are served unchanged" : "REFUSED: 1 of the 3 API calls are missing or changed\\n  POST /people/athletes/archive (people.archiveAthlete): missing: the deployed API has no POST /people/athletes/archive");
process.exit(rc);
`;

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
    join(base, "deploy"),
    work,
    fakeState,
  ]) {
    mkdirSync(d, { recursive: true });
  }
  mkdirSync(join(store, "files", "00"), { recursive: true });
  writeFileSync(join(store, "files", "00", "fake-store-file"), "x");
  const tools = join(base, "tools");
  mkdirSync(tools);
  // The pinned eas-cli tree, unless the test says it is missing (opts.eas === false) or tampered (opts.eas = {...}).
  if (opts.eas !== false) installEas(join(tools, "eas-cli"), opts.eas ?? {});
  // The installed API gate (w2): a stub that records its call and answers FAKE_GATE_RC (0 unless the test says),
  // unless the test says it is missing (opts.gate === false).
  if (opts.gate !== false) writeFileSync(join(tools, "api-compat-gate.mjs"), GATE_STUB);
  const fakeLog = join(base, "fake.log");
  writeFileSync(fakeLog, "");
  // The kernel's core pattern, per run: a plain "core" unless the test asks for a piped one (box 1 has apport).
  const corePattern = join(base, "core_pattern");
  writeFileSync(corePattern, opts.corePattern ?? "core\n");
  if (opts.prepare) opts.prepare({ base, state, work, store });
  const env = {
    PATH: `${opts.fakebin ?? fakebin}:${sysbin}`,
    HOME: base,
    TMPDIR: base,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    DEPLOY_IDENTITY: opts.identity ?? identityFile(),
    MOBILE_BUILD_HUB: opts.hub ?? HUB,
    MOBILE_BUILD_WORK_ROOT: opts.workRoot ?? work,
    MOBILE_BUILD_STATE_DIR: state,
    MOBILE_BUILD_DEPLOY_STATE: join(base, "deploy"),
    MOBILE_BUILD_APPROVALS_DIR: join(base, "approvals"),
    MOBILE_BUILD_APPROVERS: join(base, "approvers"),
    MOBILE_BUILD_STORE: store,
    MOBILE_BUILD_TOOLS_DIR: tools,
    MOBILE_BUILD_BUNDLETOOL_JAR: JAR,
    MOBILE_BUILD_BUNDLETOOL_SHA256: opts.jarSha ?? JAR_SHA,
    MOBILE_BUILD_EAS_LOCK_SHA256: EAS_LOCK_SHA,
    MOBILE_BUILD_POLL_BASE: "0",
    MOBILE_BUILD_POLL_MAX: "1",
    MOBILE_BUILD_MIN_FREE_INODES: "0",
    MOBILE_BUILD_CORE_PATTERN_FILE: corePattern,
    FAKE_LIB: fakelib,
    FAKE_SECRETS: secretsDir,
    FAKE_LOG: fakeLog,
    FAKE_STATE: fakeState,
    FAKE_BUILD_ID: BUILD_ID,
    FAKE_UPDATE_GROUP: UPDATE_GROUP,
    FAKE_URL: URL_AAB,
    FAKE_ARTIFACT: join(dir, "artifact.bin"),
    FAKE_MANIFEST: join(dir, "manifest-CLEAN.xml"),
    BASH_FLAGS: opts.bashFlags ?? "",
    ...opts.env,
  };
  // Raise the soft core limit first, so only the tool's own `ulimit -c 0` can make it 0 in the children.
  const r = spawnSync(
    BASH,
    [
      "-c",
      'ulimit -S -c "$(ulimit -H -c)" 2>/dev/null; exec "$0" $BASH_FLAGS "$@"',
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
// The one install a build and --check both run (T15): frozen, offline, scripts off, the policy check off offline.
const INSTALL_ARGV = (r) =>
  `install --frozen-lockfile --offline --ignore-scripts --config.minimum-release-age=0 --store-dir ${r.base}/store --config.package-import-method=hardlink --filter @academorix/mobile...`;
const POLICY_FLAGS = [
  "--frozen-lockfile",
  "--offline",
  "--ignore-scripts",
  "--config.minimum-release-age=0",
];
// installedWithPolicyFlags(r): exactly one pnpm call, and it carries all four flags.
function installedWithPolicyFlags(r) {
  const pnpm = calls(r, "pnpm");
  if (pnpm.length !== 1) return false;
  const argv = pnpm[0].split("\t")[3].split(" ");
  return POLICY_FLAGS.every((flag) => argv.includes(flag));
}
const tokenReads = (r) => calls(r, "infisical-login").length + calls(r, "infisical-secrets").length;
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
// sentinelHits(r): every place the fake token's value (a sentinel) shows up: stdout, stderr, the tool's log, the
// fakes' log and every file left anywhere under this run's folder (state, work root, store, tools, HOME).
function sentinelHits(r) {
  const hits = [];
  const places = { stdout: r.stdout ?? "", stderr: r.stderr ?? "", log: r.log, fakeLog: r.fake };
  for (const f of filesUnder(r.base)) places[f] = readFileSync(f, "utf8");
  for (const [where, text] of Object.entries(places))
    if (text.includes(SECRETS.expo)) hits.push(where);
  return hits;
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
      env: {
        FAKE_POLL: "IN_QUEUE,IN_PROGRESS,FINISHED",
        NODE_OPTIONS: "--require=/nonexistent/hook.js",
      },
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
    assert.match(l, / stdin=\/dev\/null fd9=closed nodeopts=none$/);
    assert.match(
      l,
      new RegExp(
        `root=${r.work}/${SHA}-android-production pwd=${r.work}/${SHA}-android-production/apps/academorix/mobile `,
      ),
    );
    assert.match(l, new RegExp(`home=${r.work}/${SHA}-android-production\\.run/home`));
  }
  assert.doesNotMatch(r.fake, /eas-tree dirty/);
  // T14: every eas call is the pinned tree's binary, none is the decoy on PATH.
  const easSelf = r.fake.split("\n").filter((l) => l.startsWith("eas-self "));
  assert.equal(easSelf.length, 4);
  for (const l of easSelf)
    assert.equal(l, `eas-self ${r.base}/tools/eas-cli/node_modules/.bin/eas`);
  assert.doesNotMatch(r.fake, /path-eas-called/);
  assert.deepEqual(
    calls(r, "eas").map((l) => l.split("\t")[3]),
    [
      "build --platform android --profile production --non-interactive --no-wait --json",
      `build:view ${BUILD_ID} --json`,
      `build:view ${BUILD_ID} --json`,
      `build:view ${BUILD_ID} --json`,
    ],
  );
  // install: frozen, offline, scripts off, the policy check off offline (T15), the hard-link store, mobile only, in
  // the export.
  const pnpm = calls(r, "pnpm");
  assert.equal(pnpm.length, 1);
  assert.equal(pnpm[0].split("\t")[3], INSTALL_ARGV(r));
  assert.ok(installedWithPolicyFlags(r));
  assert.match(r.fake, new RegExp(`pnpm-cwd ${r.work}/${SHA}-android-production\n`));
  assert.match(r.fake, /pnpm-umask 0002\n/);
  // Infisical: prod, /box/deploy, the identity's project.
  assert.match(
    calls(r, "infisical-secrets")[0],
    /secrets get EXPO_TOKEN --projectId=fake-project --env=prod --path=\/box\/deploy --plain --silent/,
  );
  // both Infisical calls keep their HOME and TMPDIR in the run folder (removed at the end), no stdin.
  const infEnv = r.fake.split("\n").filter((l) => l.startsWith("infisical-env "));
  assert.equal(infEnv.length, 2);
  for (const l of infEnv)
    assert.equal(
      l,
      `infisical-env home=${r.work}/${SHA}-android-production.run/home tmp=${r.work}/${SHA}-android-production.run/tmp update=true stdin=/dev/null`,
    );
  // download: https only, no token.
  const curl = calls(r, "curl");
  assert.equal(curl.length, 1);
  assert.match(curl[0], /--proto =https --proto-redir =https/);
  assert.match(curl[0], /--max-filesize 4294967296/);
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

// --- API-compatibility release gate (deploy split w2, ACA-2928) ---------------------------------------------------

test("API gate: a production build is checked against production first, read from the hub without fetching, then builds", () => {
  const r = run([SHA, "android", "production"]);
  assert.equal(r.status, 0, r.stderr);
  const gate = calls(r, "api-gate");
  assert.equal(gate.length, 1, r.fake);
  assert.match(
    gate[0],
    new RegExp(`\tlive --env production --release ${SHA} --git-dir ${HUB} --fetch no$`),
  );
  assert.match(gate[0], /^api-gate\tenv=\targv=\t/, "no secret near the gate");
  const lines = r.fake.split("\n");
  const first = (p) => lines.findIndex((l) => l.startsWith(p));
  assert.ok(first("api-gate\t") < first("pnpm\t"), "the gate runs before the install");
  assert.ok(
    first("api-gate\t") < first("infisical-login\t"),
    "the gate runs before any token is read",
  );
  assert.match(r.log, new RegExp(`API GATE ok sha=${SHA} profile=production env=production`));
  assert.match(r.stderr, /api gate: OK: all 3 API calls/);
});

test("API gate: an incompatible release (or one the gate cannot decide) is refused with exit 5, nothing built, no token read", () => {
  for (const rc of ["1", "2"]) {
    for (const extra of [[], ["--check"]]) {
      const r = run([SHA, "android", "production", ...extra], { env: { FAKE_GATE_RC: rc } });
      assert.equal(r.status, 5, `${rc} ${extra}: ${r.stderr}`);
      assert.match(
        r.stderr,
        /api gate: {3}POST \/people\/athletes\/archive \(people\.archiveAthlete\): missing/,
      );
      assert.match(
        r.stderr,
        new RegExp(
          `refused by the API gate: the production API lacks or changed a call this app makes, or could not be checked \\(rc=${rc}`,
        ),
      );
      assert.match(
        r.log,
        new RegExp(`API GATE refused sha=${SHA} profile=production env=production rc=${rc}`),
      );
      for (const tool of ["pnpm", "infisical-login", "infisical-secrets", "eas", "curl"])
        assert.equal(calls(r, tool).length, 0, `${tool} ran after a refusal`);
      assert.ok(!existsSync(join(r.work, `${SHA}-android-production`)), "nothing exported");
    }
  }
});

test("API gate: a non-release profile is not gated; a release profile without the installed gate is an owner step", () => {
  const preview = run([SHA, "android", "preview"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(calls(preview, "api-gate").length, 0);
  assert.match(
    preview.log,
    new RegExp(`API GATE skipped sha=${SHA} profile=preview \\(not a release profile\\)`),
  );

  const missing = run([SHA, "android", "production"], { gate: false });
  assert.equal(missing.status, 1, missing.stderr);
  assert.match(
    missing.stderr,
    /the API gate \S+api-compat-gate\.mjs is missing \(a copy of packages\/academorix\/cli\/src\/core\/scripts\/check\/api-compat-gate\.mjs/,
  );
  for (const tool of ["api-gate", "pnpm", "infisical-login", "eas"])
    assert.equal(calls(missing, tool).length, 0, tool);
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
    [SIDE, "android", "production"],
    [SIDE.slice(0, 12), "android", "production"],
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
    run([SIDE, "android", "production"]).stderr,
    /is not on the hub's development or main \(build reviewed commits only\)/,
  );
  assert.match(
    run([SHA, "android", "nope"]).stderr,
    /profile 'nope' is not a build profile in apps\/academorix\/mobile\/eas\.json/,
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

test("a token hidden in JSON escapes is redacted after decoding: never cut into the output, never fetched", () => {
  const prefix = SECRETS.expo.slice(0, 7);
  const errored = run([SHA, "android", "production"], { env: { FAKE_POLL: "ESCERR" } });
  assert.equal(errored.status, 3, errored.stderr);
  // redacted first, then cut to 300 characters: the cut lands inside "[redacted]", never inside the value
  assert.match(errored.stderr, /eas: x{285} gradle \[redact\n/);
  assert.equal(errored.stderr.includes(prefix), false);
  assert.deepEqual(leaks(errored), []);

  const url = run([SHA, "android", "production"], { env: { FAKE_POLL: "ESCURL" } });
  assert.equal(url.status, 1, url.stderr);
  assert.match(url.stderr, /artifact link is not an https:\/\/…expo\.dev/);
  assert.equal(calls(url, "curl").length, 0);
  assert.deepEqual(leaks(url), []);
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
    fakebin: makeFakes(join(dir, "fakebin-bare"), { omit: ["java", "pnpm"] }),
    eas: false,
    env: { MOBILE_BUILD_BUNDLETOOL_JAR: join(dir, "no-such.jar") },
  });
  assert.equal(bare.status, 1);
  assert.match(bare.stderr, /not ready; owner steps:/);
  assert.match(
    bare.stderr,
    /Java 17 is missing: sudo apt-get install -y openjdk-17-jre-headless \(then java -version must show version "17\)/,
  );
  assert.match(
    bare.stderr,
    /bundletool 1\.18\.3: \S+no-such\.jar is missing; run the bundletool steps of apps\/academorix\/docs\/src\/internal\/runbooks\/mobile-release\.md section 4f \(download to \/work\/tmp, sha256sum -c against a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29, copy into the new folder \S+\/bundletool-1\.18\.3, ln -sfn \S+\/bundletool\)/,
  );
  // The decoy eas that fakebin-bare puts on PATH is never used: eas-cli comes only from the pinned folder (T14).
  assert.match(
    bare.stderr,
    /eas-cli 27\.11\.0: run the eas-cli block of apps\/academorix\/docs\/src\/internal\/runbooks\/mobile-release\.md section 4f \(npm ci --ignore-scripts from the committed lockfile into \S+\/eas-cli; nothing from PATH is used\): \S+\/eas-cli\/package\.json is missing/,
  );
  assert.doesNotMatch(bare.fake, /path-eas-called/);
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

const APPORT = "|/usr/share/apport/apport -p%p -s%s -c%c -d%d -P%P -u%u -g%g -F%F -- %E\n";
const CORE_STEP =
  "sudo systemctl disable --now apport.service && sudo sed -i 's/^enabled=1/enabled=0/' /etc/default/apport && cat /proc/sys/kernel/core_pattern (it must print `core`; apport --stop writes that)";

test("core dumps: a piped, socket, empty or unreadable core pattern stops before any network call (T6)", () => {
  for (const args of [
    [SHA, "android", "production"],
    [SHA, "android", "production", "--check"],
  ]) {
    const r = run(args, { corePattern: APPORT });
    assert.equal(r.status, 1, `${args.join(" ")}: ${r.stderr}`);
    assert.match(r.stderr, /not ready; owner steps:/);
    assert.ok(r.stderr.includes(CORE_STEP), r.stderr);
    assert.equal(networkCalls(r), 0);
    for (const tool of ["pnpm", "eas", "curl", "java"])
      assert.equal(calls(r, tool).length, 0, tool);
    assert.deepEqual(leaks(r), []);
    assert.deepEqual(readdirSync(r.work), []);
  }
  for (const [what, opts] of [
    ["socket", { corePattern: "@/run/systemd/coredump\n" }],
    ["empty", { corePattern: "" }],
    ["unreadable", { env: { MOBILE_BUILD_CORE_PATTERN_FILE: join(dir, "no-such-core-pattern") } }],
  ]) {
    const r = run([SHA, "android", "production", "--check"], opts);
    assert.equal(r.status, 1, what);
    assert.ok(r.stderr.includes(CORE_STEP), what);
    assert.equal(networkCalls(r), 0, what);
  }
  // A plain file pattern is fine: `ulimit -c 0` (soft and hard) holds for it.
  const plain = run([SHA, "android", "production", "--check"], {
    corePattern: "/var/tmp/core.%e.%p\n",
  });
  assert.equal(plain.status, 0, plain.stderr);

  // apport switched back on during the install: the re-check stops before Infisical is asked.
  const late = run([SHA, "android", "production"], { env: { FAKE_PNPM_PIPE_CORES: "yes" } });
  assert.equal(late.status, 1, late.stderr);
  assert.equal(calls(late, "pnpm").length, 1);
  assert.match(late.stderr, /EXPO_TOKEN was not read: core dumps go to a crash handler/);
  assert.ok(late.stderr.includes(CORE_STEP), late.stderr);
  assert.equal(networkCalls(late), 0);
  assert.deepEqual(leaks(late), []);
  assert.deepEqual(readdirSync(late.work), [".academorix-mobile-build.lock"]);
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

test("xtrace from the caller is switched off before the token exists", () => {
  const r = run([SHA, "android", "production"], { bashFlags: "-x" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\+ set \+x \+v/);
  assert.deepEqual(leaks(r), []);
  assert.doesNotMatch(r.stderr, /EXPO_TOKEN=/);
});

test("a bundletool jar swapped after the preflight is caught before the proof", () => {
  const jar = join(dir, "bundletool-tamper.jar");
  writeFileSync(jar, "fake-jar-for-mobile-build-tests\n");
  const r = run([SHA, "android", "production"], {
    env: { MOBILE_BUILD_BUNDLETOOL_JAR: jar, FAKE_CURL_TAMPER: jar },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bundletool jar \S+ changed since the preflight/);
  assert.equal(calls(r, "java").length, 0);
  assert.deepEqual(leaks(r), []);
});

const CHECK_READY =
  "academorix-mobile-build: ready: EXPO_TOKEN is present and non-empty in Infisical prod:/box/deploy (held in memory for the check, then dropped; never printed); tools, folders, the store and the install are in place; nothing was built";

test("--check runs the build's own frozen offline install (same flags, its run folder), then proves EXPO_TOKEN is present", () => {
  const ok = run([SHA, "android", "production", "--check"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(ok.stderr.includes(`${CHECK_READY}\n`), ok.stderr);
  // the same install a build runs: one pnpm call, the same argv, in this run's export, HOME in its run folder
  const pnpm = calls(ok, "pnpm");
  assert.equal(pnpm.length, 1);
  assert.equal(pnpm[0].split("\t")[3], INSTALL_ARGV(ok));
  assert.ok(installedWithPolicyFlags(ok));
  assert.match(ok.fake, new RegExp(`pnpm-cwd ${ok.work}/${SHA}-android-production\n`));
  assert.match(ok.fake, new RegExp(`pnpm-home ${ok.work}/${SHA}-android-production\\.run/home\n`));
  assert.match(ok.fake, /pnpm-umask 0002\n/);
  const build = run([SHA, "android", "production"]);
  assert.equal(build.status, 0, build.stderr);
  assert.equal(
    calls(build, "pnpm")[0].split("\t")[3].replace(build.base, "BASE"),
    pnpm[0].split("\t")[3].replace(ok.base, "BASE"),
    "--check and a build run the same install",
  );
  // the token: one login and one read (prod, /box/deploy), only after the install, with HOME and TMPDIR in the run
  // folder; nothing reaches EAS, nothing is downloaded or proved
  assert.equal(calls(ok, "infisical-login").length, 1);
  assert.equal(calls(ok, "infisical-secrets").length, 1);
  assert.match(
    calls(ok, "infisical-secrets")[0],
    /secrets get EXPO_TOKEN --projectId=fake-project --env=prod --path=\/box\/deploy --plain --silent/,
  );
  const lines = ok.fake.split("\n");
  assert.ok(
    lines.findIndex((l) => l.startsWith("pnpm\t")) <
      lines.findIndex((l) => l.startsWith("infisical-login\t")),
    "the token is read only after the install passed",
  );
  for (const l of lines.filter((x) => x.startsWith("infisical-env ")))
    assert.equal(
      l,
      `infisical-env home=${ok.work}/${SHA}-android-production.run/home tmp=${ok.work}/${SHA}-android-production.run/tmp update=true stdin=/dev/null`,
    );
  for (const tool of ["eas", "curl", "java"]) assert.equal(calls(ok, tool).length, 0, tool);
  assert.match(
    ok.log,
    new RegExp(
      `CHECK ready sha=${SHA} platform=android profile=production install=ok eas_cli=27\\.11\\.0 lock_sha256=${EAS_LOCK_SHA} secret=EXPO_TOKEN present`,
    ),
  );
  assert.match(
    ok.stderr,
    new RegExp(
      `eas-cli 27\\.11\\.0: installed tree matches the committed lockfile \\(sha256 ${EAS_LOCK_SHA}\\)`,
    ),
  );
  assert.doesNotMatch(ok.fake, /path-eas-called/);
  // the value itself (a sentinel) is nowhere: not in stdout, stderr, the log, any file left behind, any argument
  assert.deepEqual(sentinelHits(ok), []);
  assert.deepEqual(leaks(ok), []);
  // the export and the run folder (with Infisical's HOME) are removed; nothing is kept
  assert.deepEqual(readdirSync(ok.work), [".academorix-mobile-build.lock"]);
  assert.deepEqual(readdirSync(join(ok.state, "artifacts")), []);

  // A failed install fails --check before any token is read, with the build's own message; nothing is kept.
  const bad = run([SHA, "android", "production", "--check"], { env: { FAKE_PNPM: "fail" } });
  assert.equal(bad.status, 1, bad.stderr);
  assert.match(bad.stderr, /pnpm install \(frozen, offline\) failed; nothing was built/);
  assert.doesNotMatch(bad.stderr, /ready:/);
  assert.doesNotMatch(bad.log, /CHECK ready/);
  assert.equal(calls(bad, "pnpm").length, 1);
  assert.equal(tokenReads(bad), 0);
  assert.equal(networkCalls(bad), 0);
  assert.deepEqual(leaks(bad), []);
  assert.deepEqual(readdirSync(bad.work), [".academorix-mobile-build.lock"]);
  // --check still refuses bad arguments first
  const badArgs = run([SHA, "android", "nope", "--check"]);
  assert.equal(badArgs.status, 2);
  assert.equal(networkCalls(badArgs), 0);
  assert.equal(calls(badArgs, "pnpm").length, 0);
});

test("--check fails closed when EXPO_TOKEN is missing, empty or unreadable, naming the secret only", () => {
  for (const [what, opts, message] of [
    [
      "empty",
      { env: { FAKE_SECRET: "empty" } },
      /EXPO_TOKEN is missing or empty in Infisical prod:\/box\/deploy; nothing was built/,
    ],
    [
      "missing",
      { env: { FAKE_SECRET: "missing" } },
      /EXPO_TOKEN could not be read from Infisical prod:\/box\/deploy; nothing was built/,
    ],
    [
      "spaced",
      { env: { FAKE_SECRET: "spaced" } },
      /EXPO_TOKEN in Infisical prod:\/box\/deploy is not a single token/,
    ],
    [
      "login refused",
      { env: { FAKE_LOGIN: "refused" } },
      /Infisical refused the box identity's login, so EXPO_TOKEN could not be read/,
    ],
    [
      "no identity",
      { identity: join(dir, "nope-check.env") },
      /nope-check\.env missing or unreadable .*EXPO_TOKEN cannot be read/,
    ],
    [
      "apport back on during the install",
      { env: { FAKE_PNPM_PIPE_CORES: "yes" } },
      /EXPO_TOKEN was not read: core dumps go to a crash handler/,
    ],
  ]) {
    const r = run([SHA, "android", "production", "--check"], opts);
    assert.equal(r.status, 1, `${what}: ${r.stderr}`);
    assert.match(r.stderr, message, what);
    assert.doesNotMatch(r.stderr, /ready:/, what);
    assert.doesNotMatch(r.log, /CHECK ready/, what);
    // the install ran first, then the read failed; nothing reached EAS
    assert.equal(calls(r, "pnpm").length, 1, what);
    for (const tool of ["eas", "curl", "java"])
      assert.equal(calls(r, tool).length, 0, `${what}: ${tool}`);
    // "missing" makes the fake Infisical print the value on its stderr: the tool discards it
    assert.deepEqual(sentinelHits(r), [], what);
    assert.deepEqual(leaks(r), [], what);
    assert.deepEqual(readdirSync(r.work), [".academorix-mobile-build.lock"], what);
  }
  // no identity and a piped core pattern stop before Infisical is asked at all
  for (const opts of [
    { identity: join(dir, "nope-check.env") },
    { env: { FAKE_PNPM_PIPE_CORES: "yes" } },
  ])
    assert.equal(tokenReads(run([SHA, "android", "production", "--check"], opts)), 0);
});

test("the offline install passes pnpm's supply-chain policy: without the flag pnpm stops with ERR_PNPM_NO_OFFLINE_META", () => {
  // The fake pnpm behaves like pnpm 12.16.1 offline: the tool's real install line passes...
  const ok = run([SHA, "android", "production", "--check"]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.doesNotMatch(ok.stderr, /ERR_PNPM_NO_OFFLINE_META/);
  // ...and the same line without --config.minimum-release-age=0 fails, for --check and for a build alike.
  const src = readFileSync(TOOL, "utf8");
  const from = "  --config.minimum-release-age=0 --store-dir";
  assert.equal(src.split(from).length, 2, "the install line names the flag exactly once");
  const tool = join(dir, "tool-without-policy-flag");
  writeFileSync(tool, src.replace(from, "  --store-dir"));
  chmodSync(tool, 0o755);
  for (const extra of [["--check"], []]) {
    const r = run([SHA, "android", "production", ...extra], { tool });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /ERR_PNPM_NO_OFFLINE_META/);
    assert.match(r.stderr, /pnpm install \(frozen, offline\) failed; nothing was built/);
    assert.equal(tokenReads(r), 0);
  }
});

test("a symlink planted as the lock file is refused and its target is left untouched", () => {
  const victim = join(dir, "lock-victim.txt");
  writeFileSync(victim, "keep me\n");
  const r = run([SHA, "android", "production"], {
    prepare: ({ work }) => symlinkSync(victim, join(work, ".academorix-mobile-build.lock")),
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lock \S+ is a symlink or not a plain file/);
  assert.equal(readFileSync(victim, "utf8"), "keep me\n");
  assert.equal(networkCalls(r), 0);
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

// ---- T14: the eas-cli pin ----
const EAS_STEP = (tail) =>
  new RegExp(
    `eas-cli 27\\.11\\.0: run the eas-cli block of apps/academorix/docs/src/internal/runbooks/mobile-release\\.md section 4f \\(npm ci --ignore-scripts from the committed lockfile into \\S+/eas-cli; nothing from PATH is used\\): ${tail}`,
  );
const EAS_CASES = [
  {
    name: "the installed lockfile differs from the committed one",
    opts: { eas: { mutate: (d) => writeFileSync(join(d, "package-lock.json"), `${EAS_LOCK} `) } },
    expect: EAS_STEP(
      "\\S+/package-lock\\.json \\(sha256 [0-9a-f]{12}\\) differs from the committed packages/academorix/cli/src/core/scripts/box/eas-cli/package-lock\\.json on the hub's main",
    ),
  },
  {
    name: "the installed package.json differs from the committed one",
    opts: {
      eas: {
        mutate: (d) =>
          writeFileSync(join(d, "package.json"), EAS_PKG.replace("27.11.0", "^27.11.0")),
      },
    },
    expect: EAS_STEP(
      "\\S+/package\\.json \\(sha256 [0-9a-f]{12}\\) differs from the committed packages/academorix/cli/src/core/scripts/box/eas-cli/package\\.json on the hub's main",
    ),
  },
  {
    name: "the lockfile is a symlink",
    opts: {
      eas: {
        mutate: (d) => {
          rmSync(join(d, "package-lock.json"));
          symlinkSync(join(d, "package.json"), join(d, "package-lock.json"));
        },
      },
    },
    expect: EAS_STEP("\\S+/package-lock\\.json is missing"),
  },
  {
    name: "node_modules is missing",
    opts: { eas: { mutate: (d) => rmSync(join(d, "node_modules"), { recursive: true }) } },
    expect: EAS_STEP("\\S+/node_modules is missing"),
  },
  {
    name: "a package in the installed tree is not in the lockfile",
    opts: {
      eas: {
        mutate: (d) => {
          const h = JSON.parse(readFileSync(join(d, "node_modules", ".package-lock.json"), "utf8"));
          h.packages["node_modules/planted"] = {
            version: "6.6.6",
            integrity: `sha512-${Buffer.from("planted").toString("base64")}`,
          };
          writeFileSync(join(d, "node_modules", ".package-lock.json"), JSON.stringify(h));
        },
      },
    },
    expect: EAS_STEP("the installed tree in \\S+/node_modules does not match the lockfile"),
  },
  {
    name: "an installed package has another integrity hash than the lockfile",
    opts: {
      eas: {
        mutate: (d) => {
          const h = JSON.parse(readFileSync(join(d, "node_modules", ".package-lock.json"), "utf8"));
          h.packages[REAL_DEP].integrity = `sha512-${Buffer.from("swapped").toString("base64")}`;
          writeFileSync(join(d, "node_modules", ".package-lock.json"), JSON.stringify(h));
        },
      },
    },
    expect: EAS_STEP("the installed tree in \\S+/node_modules does not match the lockfile"),
  },
  {
    name: "eas-cli's own package.json names another version",
    opts: { eas: { version: "27.10.0" } },
    expect: EAS_STEP("the installed eas-cli is '27\\.10\\.0', not 27\\.11\\.0"),
  },
  {
    name: "the eas binary is missing",
    opts: { eas: { mutate: (d) => rmSync(join(d, "node_modules", ".bin", "eas")) } },
    expect: EAS_STEP("\\S+/node_modules/\\.bin/eas is missing or not executable"),
  },
  {
    name: "the eas binary is not executable",
    opts: { eas: { mutate: (d) => chmodSync(join(d, "node_modules", ".bin", "eas"), 0o644) } },
    expect: EAS_STEP("\\S+/node_modules/\\.bin/eas is missing or not executable"),
  },
  {
    name: "the hub's reviewed branch holds no lockfile",
    opts: { hub: HUB_NOLOCK.hub },
    sha: HUB_NOLOCK.sha,
    expect:
      /the hub's main has no packages\/academorix\/cli\/src\/core\/scripts\/box\/eas-cli\/package-lock\.json; commit the lockfile \(npm install --package-lock-only --ignore-scripts in packages\/academorix\/cli\/src\/core\/scripts\/box\/eas-cli, online, by Lukas\) and land it on development/,
  },
  {
    name: "the committed (and installed) lockfile is not the one the tool pins",
    opts: { hub: HUB_OTHERLOCK.hub, eas: { lock: OTHER_LOCK } },
    sha: HUB_OTHERLOCK.sha,
    expect: new RegExp(
      `packages/academorix/cli/src/core/scripts/box/eas-cli/package-lock\\.json has sha256 ${shaOf(OTHER_LOCK).slice(0, 12)}, this tool pins ${EAS_LOCK_SHA.slice(0, 12)}; the lockfile and the tool's EAS_LOCK_SHA256 change together in one reviewed commit`,
    ),
  },
  {
    name: "the committed (and installed) lockfile pins another eas-cli",
    opts: { hub: HUB_BADPIN.hub, eas: { lock: BAD_PIN_LOCK }, env: PIN_OF(BAD_PIN_LOCK) },
    sha: HUB_BADPIN.sha,
    expect:
      /the committed lockfile does not pin eas-cli 27\.11\.0 with an integrity hash for every package/,
  },
  {
    name: "the committed (and installed) lockfile lacks integrity hashes",
    opts: {
      hub: HUB_NOINTEGRITY.hub,
      eas: { lock: NO_INTEGRITY_LOCK },
      env: PIN_OF(NO_INTEGRITY_LOCK),
    },
    sha: HUB_NOINTEGRITY.sha,
    expect:
      /the committed lockfile does not pin eas-cli 27\.11\.0 with an integrity hash for every package/,
  },
];

test("eas-cli is checked against the committed lockfile: every drift is refused, for a build and for --check, before any network call", () => {
  for (const c of EAS_CASES) {
    for (const extra of [[], ["--check"]]) {
      const r = run([c.sha ?? SHA, "android", "production", ...extra], c.opts);
      assert.equal(r.status, 1, `${c.name} ${extra}: ${r.stderr}`);
      assert.match(r.stderr, /not ready; owner steps:/, c.name);
      assert.match(r.stderr, c.expect, c.name);
      assert.equal(networkCalls(r), 0, c.name);
      assert.doesNotMatch(r.fake, /path-eas-called/, c.name);
      assert.doesNotMatch(r.stderr, /ready: EXPO_TOKEN/, c.name);
      assert.deepEqual(leaks(r), [], c.name);
    }
  }
});

test("eas is never taken from PATH: with no pinned tree a decoy eas on PATH is not called", () => {
  for (const extra of [[], ["--check"]]) {
    const r = run([SHA, "android", "production", ...extra], { eas: false });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, EAS_STEP("\\S+/eas-cli/package\\.json is missing"));
    assert.doesNotMatch(r.fake, /path-eas-called/);
    assert.equal(networkCalls(r), 0);
    assert.equal(readFileSync(join(r.base, "fake.log"), "utf8").includes("eas\t"), false);
  }
  // With the pinned tree in place the decoy stays untouched even though it is first on PATH.
  const ok = run([SHA, "android", "production"], { env: { FAKE_POLL: "FINISHED" } });
  assert.equal(ok.status, 0, ok.stderr);
  assert.doesNotMatch(ok.fake, /path-eas-called/);
  assert.ok(calls(ok, "eas").length >= 2);
});

test("the tool pins the sha256 of the real committed eas-cli lockfile (lockfileVersion 3, eas-cli 27.11.0, integrity everywhere)", () => {
  const lock = JSON.parse(EAS_LOCK);
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(JSON.parse(EAS_PKG).dependencies["eas-cli"], "27.11.0");
  assert.equal(lock.packages[""].dependencies["eas-cli"], "27.11.0");
  assert.equal(lock.packages["node_modules/eas-cli"].version, "27.11.0");
  const entries = Object.entries(lock.packages).filter(([key]) => key !== "");
  assert.ok(entries.length > 100, `only ${entries.length} packages: this is not the real lockfile`);
  for (const [key, entry] of entries) {
    assert.match(entry.integrity ?? "", /^sha(256|384|512)-/, key);
    assert.match(entry.resolved ?? "", /^https:\/\/registry\.npmjs\.org\//, key);
  }
  const pinned = /^readonly EAS_LOCK_SHA256=([0-9a-f]{64})$/m.exec(readFileSync(TOOL, "utf8"))?.[1];
  assert.equal(
    pinned,
    EAS_LOCK_SHA,
    "the tool's EAS_LOCK_SHA256 must change together with the lockfile",
  );
});

test("--check and a build accept the real committed lockfile under the tool's own pin (no override)", () => {
  const check = run([SHA, "android", "production", "--check"], {
    env: { MOBILE_BUILD_EAS_LOCK_SHA256: "" },
  });
  assert.equal(check.status, 0, check.stderr);
  assert.match(
    check.stderr,
    new RegExp(`installed tree matches the committed lockfile \\(sha256 ${EAS_LOCK_SHA}\\)`),
  );
  assert.match(check.log, new RegExp(`lock_sha256=${EAS_LOCK_SHA}`));
  const build = run([SHA, "android", "production"], {
    env: { MOBILE_BUILD_EAS_LOCK_SHA256: "", FAKE_POLL: "FINISHED" },
  });
  assert.equal(build.status, 0, build.stderr);
  assert.ok(calls(build, "eas").length >= 2);
});

// ---- the runbook's owner block (apps/academorix/docs/src/internal/runbooks/mobile-release.md, section 4f step 3): the CTO's rules, checked ----
const RUNBOOK = readFileSync(
  join(
    HERE,
    "..",
    "..",
    "..",
    "..",
    "..",
    "apps",
    "academorix",
    "docs",
    "src",
    "internal",
    "runbooks",
    "mobile-release.md",
  ),
  "utf8",
);
const OWNER_START = RUNBOOK.indexOf("**Owner steps (once).**");
const FIRST_RUN_START = RUNBOOK.indexOf("**First run (after step 11");
const OWNER_BLOCK = RUNBOOK.slice(OWNER_START, FIRST_RUN_START);
const FIRST_RUN = RUNBOOK.slice(
  FIRST_RUN_START,
  RUNBOOK.indexOf("## 5. Problems we hit and fixes"),
);
function blobId(file) {
  const r = spawnSync(join(sysbin, "git"), ["hash-object", "--no-filters", file], {
    env: GITENV,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
// ownerBlocks(): every fenced block of the owner block, as a command the owner pastes ("do", after a "Paste:"
// line) or the CHECK that follows it ("check", after a "CHECK, expect ..." line).
function ownerBlocks() {
  const blocks = [];
  let label = "";
  const lines = OWNER_BLOCK.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith("Paste:")) label = "do";
    else if (line.startsWith("CHECK, expect ")) label = line;
    else if (line.startsWith("```bash")) {
      const body = [];
      i += 1;
      while (!lines[i].startsWith("```")) {
        body.push(lines[i]);
        i += 1;
      }
      blocks.push({ kind: label === "do" ? "do" : "check", label, body });
    }
  }
  return blocks;
}
const OWNER_COMMANDS = ownerBlocks();

test("runbook 4f owner block: short literal commands pasted one at a time, each run followed by its CHECK, nothing deleted", () => {
  const dos = OWNER_COMMANDS.filter((b) => b.kind === "do");
  const checks = OWNER_COMMANDS.filter((b) => b.kind === "check");
  assert.ok(dos.length >= 15, `only ${dos.length} commands`);
  assert.ok(checks.length >= 12, `only ${checks.length} CHECK lines`);
  for (const b of OWNER_COMMANDS) {
    assert.equal(b.body.length, 1, `one command per paste, no script: ${b.body.join(" / ")}`);
    const [cmd] = b.body;
    assert.match(
      cmd,
      /^cd \/[A-Za-z0-9_./-]* && \S/,
      `starts with cd into a literal folder: ${cmd}`,
    );
    assert.ok(cmd.length <= 420, `too long to be one short command: ${cmd}`);
    assert.ok((cmd.match(/&&|\|\|/g) ?? []).length <= 3, `a chain, not a short command: ${cmd}`);
    assert.doesNotMatch(
      cmd,
      /\brm\b|\brmdir\b|\bunlink\b|\bfind\b|\bxargs\b|\beval\b|\bexport\b|<<|bash -c|\bsh -c/,
      `nothing is deleted and no wrapper: ${cmd}`,
    );
    assert.doesNotMatch(cmd, /\$[A-Za-z_{]/, `no variable in a command: ${cmd}`);
    assert.doesNotMatch(cmd, /<[A-Za-z][^>\s]*>|\bTIP\b|\bTODO\b/, `no placeholder: ${cmd}`);
    // A copy goes only to a NEW literal path, behind a `test ! -e` on that very path.
    if (/\bcp\b/.test(cmd))
      assert.match(
        cmd,
        /^cd \/\S+ && test ! -e (\/\S+) && sudo cp -a \/\S+ \1$/,
        `cp only to a new literal path behind a test guard: ${cmd}`,
      );
  }
  // Every run of commands is followed by a CHECK that says what to expect; the last block is the --check run.
  OWNER_COMMANDS.forEach((b, i) => {
    if (b.kind === "check") assert.match(b.label, /^CHECK, expect .*`[^`]+`/, b.label);
    if (b.kind === "do" && OWNER_COMMANDS[i + 1]?.kind !== "do")
      assert.equal(OWNER_COMMANDS[i + 1]?.kind, "check", `no CHECK after: ${b.body[0]}`);
  });
  assert.match(
    OWNER_COMMANDS.at(-1).body[0],
    /academorix-mobile-build fbb0958792 android production --check$/,
  );
  assert.match(OWNER_BLOCK, /If any CHECK fails[^]*stop and send that\s+step's output to the CTO/);
  assert.doesNotMatch(OWNER_BLOCK, /<<'?OWNER|bash -euo pipefail/);
});

test("runbook 4f owner block: versioned folders and symlinks, apport, Java 17, usermod and the folders each checked on their own", () => {
  const all = OWNER_COMMANDS.map((b) => b.body[0]);
  const has = (re) => all.some((c) => re.test(c));
  const L = "/usr/local/lib/academorix-deploy";
  const toolBlob = blobId(TOOL);
  const short = toolBlob.slice(0, 12);
  // the tool, eas-cli and bundletool are installed into new versioned paths and reached through ln -sfn
  assert.ok(has(new RegExp(`tee ${L}/academorix-mobile-build-${short} >/dev/null$`)));
  assert.ok(
    has(
      new RegExp(
        `^cd \\S+ && sudo ln -sfn ${L}/academorix-mobile-build-${short} ${L}/academorix-mobile-build$`,
      ),
    ),
  );
  assert.ok(
    has(
      new RegExp(
        `sudo ln -sfn ${L}/academorix-mobile-build /usr/local/bin/academorix-mobile-build$`,
      ),
    ),
  );
  assert.ok(has(new RegExp(`sudo ln -sfn ${L}/eas-cli-27\\.11\\.0 ${L}/eas-cli$`)));
  assert.ok(has(new RegExp(`sudo ln -sfn ${L}/bundletool-1\\.18\\.3 ${L}/bundletool$`)));
  // sudoers through a file and visudo -c -f, before it is installed
  assert.ok(
    has(
      /sudo visudo -c -f \/work\/tmp\/academorix-mobile-build\.sudoers && sudo install .* \/etc\/sudoers\.d\/academorix-mobile-build$/,
    ),
  );
  // usermod and its own check
  assert.ok(has(/sudo usermod -aG build academorix-deploy$/));
  assert.ok(has(/id -nG academorix-deploy \| tr ' ' '\\n' \| grep -x build$/));
  // the three folders: install at 2750, a separate stat -c %a check naming all three
  assert.ok(
    has(
      /sudo install -d -o academorix-deploy -g build -m 2750 \/work\/tmp\/mobile-build \/work\/state\/idris-box\/artifacts \/work\/state\/idris-box\/logs\/mobile-build$/,
    ),
  );
  assert.ok(
    has(
      /stat -c '%a %U:%G %n' \/work\/tmp\/mobile-build \/work\/state\/idris-box\/artifacts \/work\/state\/idris-box\/logs\/mobile-build$/,
    ),
  );
  assert.match(OWNER_BLOCK, /`2750`|2750 academorix-deploy:build/);
  // eas-cli: npm ci --ignore-scripts, never pnpm; bundletool with sha256sum -c against the tool's pin
  assert.ok(has(/npm ci --ignore-scripts --no-audit --no-fund$/));
  assert.ok(has(/sha256sum -c -$/));
  assert.ok(
    all
      .filter((c) => c.endsWith("sha256sum -c -"))
      .every((c) => c.includes("a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29")),
  );
  // Java 17: installed only if missing, with its own check
  assert.ok(
    has(
      /java -version 2>&1 \| grep -q 'version "17' \|\| sudo apt-get install -y openjdk-17-jre-headless$/,
    ),
  );
  assert.ok(has(/java -version 2>&1 \| grep -q 'version "17' && echo ok java 17$/));
  // apport off, and core_pattern must print core
  assert.ok(has(/sudo systemctl disable --now apport\.service$/));
  assert.ok(has(/cat \/proc\/sys\/kernel\/core_pattern$/));
});

test("runbook 4f owner block: the tool, lockfile and package.json are named by their git blob ids and the lockfile by its sha256", () => {
  const files = {
    "packages/academorix/cli/src/core/scripts/box/academorix-mobile-build": TOOL,
    "packages/academorix/cli/src/core/scripts/box/eas-cli/package-lock.json": join(
      HERE,
      "..",
      "..",
      "src",
      "core",
      "scripts",
      "box",
      "eas-cli",
      "package-lock.json",
    ),
    "packages/academorix/cli/src/core/scripts/box/eas-cli/package.json": join(
      HERE,
      "..",
      "..",
      "src",
      "core",
      "scripts",
      "box",
      "eas-cli",
      "package.json",
    ),
  };
  for (const [path, file] of Object.entries(files)) {
    const id = blobId(file);
    assert.match(
      OWNER_BLOCK,
      new RegExp(
        `test "\\$\\(git rev-parse development:${path.replaceAll(".", "\\.")}\\)" = ${id} && echo ok`,
      ),
      `step 0 must name ${path} by blob ${id}`,
    );
  }
  assert.match(OWNER_BLOCK, new RegExp(`git cat-file blob ${blobId(TOOL)} \\| sudo tee`));
  assert.match(
    OWNER_BLOCK,
    new RegExp(
      `git cat-file blob ${blobId(join(HERE, "..", "..", "src", "core", "scripts", "box", "eas-cli", "package-lock.json"))} > `,
    ),
  );
  assert.match(
    OWNER_BLOCK,
    new RegExp(
      `git cat-file blob ${blobId(join(HERE, "..", "..", "src", "core", "scripts", "box", "eas-cli", "package.json"))} > `,
    ),
  );
  assert.match(OWNER_BLOCK, new RegExp(`${EAS_LOCK_SHA}  package-lock\\.json`));
});

test("runbook 4f step 3: the sudoers CHECK runs from /tmp (build cannot cd into /etc/sudoers.d)", () => {
  const all = OWNER_COMMANDS.map((b) => b.body[0]);
  assert.ok(
    all.includes(
      "cd /tmp && sudo visudo -c -f /etc/sudoers.d/academorix-mobile-build && sudo stat -c 'ok %U:%G %a' /etc/sudoers.d/academorix-mobile-build",
    ),
  );
  for (const cmd of all) assert.doesNotMatch(cmd, /^cd \/etc\/sudoers\.d\b/, cmd);
});

test("runbook 4f step 11: the CHECK names the last three lines --check really prints, the token line last", () => {
  const step11 = OWNER_BLOCK.slice(OWNER_BLOCK.indexOf("**Step 11."));
  const label = step11.split("\n").find((l) => l.startsWith("CHECK, expect "));
  assert.ok(label, "step 11 has a CHECK line");
  const expected = [...label.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  // the lockfile line, the install line and the token line, in that order
  assert.equal(expected.length, 3, label);
  assert.match(expected[0], /^academorix-mobile-build: eas-cli 27\.11\.0: installed tree matches /);
  assert.match(expected[1], /^academorix-mobile-build: install: /);
  assert.equal(expected[2], CHECK_READY);
  const check = run([SHA, "android", "production", "--check"], {
    env: { MOBILE_BUILD_EAS_LOCK_SHA256: "" },
  });
  assert.equal(check.status, 0, check.stderr);
  // the output ends with exactly those lines
  assert.deepEqual(check.stderr.trimEnd().split("\n").slice(-3), expected);
  assert.deepEqual(sentinelHits(check), []);
  assert.match(step11, /reads `EXPO_TOKEN` into memory/);
  assert.doesNotMatch(step11, /reads no token|was not read/);
});

test("runbook 4f first run: the development sha containing fbb0958792, android production, --min-version-code 44", () => {
  assert.ok(
    FIRST_RUN.includes(
      "cd /tmp && sudo -u academorix-deploy /usr/local/bin/academorix-mobile-build fbb0958792 android production --min-version-code 44\n",
    ),
  );
  assert.ok(FIRST_RUN.includes("fbb0958792cfc2ba74446c9607d60d388aba25aa"));
  assert.doesNotMatch(RUNBOOK, /min-version-code 42/);
});

// =================================================================================================================
// Mutation check: each rule, removed, makes its check fail.
// =================================================================================================================
const SOURCE = readFileSync(TOOL, "utf8");
const MUTANTS = [
  {
    rule: "the run folder (eas and Infisical HOME) is removed on exit",
    edits: [['  if [ -n "$run_dir" ]; then remove_target "$run_dir" || true; fi\n', ""]],
    args: [SHA, "android", "production"],
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "decoded poll fields are redacted by value",
    edits: [['    fields="${fields//"$expo_token"/[redacted]}"\n', ""]],
    args: [SHA, "android", "production"],
    env: { FAKE_POLL: "ESCURL" },
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "--check stops after the token check: no eas, no download",
    edits: [
      [
        'tools, folders, the store and the install are in place; nothing was built"\n  exit 0',
        'tools, folders, the store and the install are in place; nothing was built"\n  :',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    bites: (r) => calls(r, "eas").length > 0 || calls(r, "curl").length > 0,
  },
  {
    rule: "--check reads the token: a missing secret fails --check",
    edits: [
      [
        '  read_expo_token\n  expo_token=""\n  unset expo_token\n  log "CHECK ready',
        '  log "CHECK ready',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    env: { FAKE_SECRET: "missing" },
    bites: (r) => r.status === 0,
  },
  {
    rule: "--check does not swallow a failed token read (empty secret)",
    edits: [
      ['  read_expo_token\n  expo_token=""\n', '  (read_expo_token) || :\n  expo_token=""\n'],
    ],
    args: [SHA, "android", "production", "--check"],
    env: { FAKE_SECRET: "empty" },
    bites: (r) => r.status === 0,
  },
  {
    rule: "--check passes when the token is present",
    edits: [['if [ -z "$expo_token" ]; then fail 1', 'if [ -n "$expo_token" ]; then fail 1']],
    args: [SHA, "android", "production", "--check"],
    bites: (r) => r.status !== 0 || !r.stderr.includes(`${CHECK_READY}\n`),
  },
  {
    rule: "--check never prints the token's value (sentinel)",
    edits: [
      [
        '  read_expo_token\n  expo_token=""\n',
        '  read_expo_token\n  say "token: $expo_token"\n  expo_token=""\n',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    bites: (r) => sentinelHits(r).length > 0,
  },
  {
    rule: "--check discards Infisical's error text (sentinel on a failed read)",
    edits: [
      [
        '--path="$INF_PATH" --plain --silent --domain="$id_api" </dev/null 9>&- 2>/dev/null &',
        '--path="$INF_PATH" --plain --silent --domain="$id_api" </dev/null 9>&- &',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    env: { FAKE_SECRET: "missing" },
    bites: (r) => sentinelHits(r).length > 0,
  },
  {
    rule: "--check reads the token only after the install passed",
    edits: [
      [
        "# A build and --check run this same export and install (T15): the folders are the guarded ones above and go at exit.\n",
        '[ -z "$check_only" ] || read_expo_token\n# A build and --check run this same export and install (T15): the folders are the guarded ones above and go at exit.\n',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    env: { FAKE_PNPM: "fail" },
    bites: (r) => tokenReads(r) > 0,
  },
  {
    rule: "--check runs the install before it says ready",
    edits: [
      [
        '# A build and --check run this same export and install (T15): the folders are the guarded ones above and go at exit.\nmkdir -m 0700 -- "$export_dir"',
        '[ -z "$check_only" ] || exit 0\nmkdir -m 0700 -- "$export_dir"',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    bites: (r) => calls(r, "pnpm").length !== 1,
  },
  {
    rule: "--check fails when the install fails",
    edits: [['  fail 1 "pnpm install (frozen, offline) failed; nothing was built"', "  :"]],
    args: [SHA, "android", "production", "--check"],
    env: { FAKE_PNPM: "fail" },
    bites: (r) => r.status === 0,
  },
  {
    rule: "the install passes --config.minimum-release-age=0 (T15)",
    edits: [["  --config.minimum-release-age=0 --store-dir", "  --store-dir"]],
    args: [SHA, "android", "production", "--check"],
    bites: (r) => r.status !== 0 || !installedWithPolicyFlags(r),
  },
  {
    rule: "the install stays frozen, offline and scripts off beside the policy flag",
    edits: [
      [
        '"$pnpm_bin" install --frozen-lockfile --offline --ignore-scripts \\\n',
        '"$pnpm_bin" install \\\n',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    bites: (r) => !installedWithPolicyFlags(r),
  },
  {
    rule: "the lock is never opened through a symlink",
    edits: [['if [ -L "$lock_file" ] ||', "if false &&"]],
    args: [SHA, "android", "production"],
    prepare: ({ work }) => {
      writeFileSync(join(dir, "lock-victim-mutant.txt"), "keep me\n");
      symlinkSync(join(dir, "lock-victim-mutant.txt"), join(work, ".academorix-mobile-build.lock"));
    },
    bites: (r) => !/is a symlink or not a plain file/.test(r.stderr),
  },
  {
    rule: "Infisical runs with HOME in the run folder",
    edits: [
      [
        'INFISICAL_TOKEN="$1" HOME="$run_dir/home" XDG_CONFIG_HOME="$run_dir/home/.config" \\\n    XDG_CACHE_HOME="$run_dir/home/.cache" TMPDIR="$run_dir/tmp" INFISICAL_DISABLE_UPDATE_CHECK=true \\\n',
        'INFISICAL_TOKEN="$1" \\\n',
      ],
    ],
    args: [SHA, "android", "production"],
    bites: (r) =>
      r.fake.split("\n").filter((l) => l.startsWith("infisical-env ") && l.includes(".run/home"))
        .length !== 2,
  },
  {
    rule: "the commit must be on development or main",
    edits: [['[ -n "$reviewed" ] || fail 2', "true || fail 2"]],
    args: [SIDE, "android", "production"],
    bites: (r) => r.status !== 2 || networkCalls(r) > 0,
  },
  {
    rule: "xtrace is switched off",
    edits: [["\nset +x +v\n", "\n:\n"]],
    args: [SHA, "android", "production"],
    bashFlags: "-x",
    bites: (r) => leaks(r).length > 0,
  },
  {
    rule: "eas gets no stdin and no lock descriptor",
    edits: [['"$eas_bin" "$@" </dev/null 9>&- 2>', '"$eas_bin" "$@" 2>']],
    args: [SHA, "android", "production"],
    bites: (r) => !/stdin=\/dev\/null fd9=closed/.test(r.fake),
  },
  {
    rule: "the jar is checked again before the proof",
    edits: [['[ "$jar_now" = "$jar_pin" ] ||', "true ||"]],
    args: [SHA, "android", "production"],
    env: {
      FAKE_CURL_TAMPER: join(dir, "bundletool-tamper-mutant.jar"),
      MOBILE_BUILD_BUNDLETOOL_JAR: join(dir, "bundletool-tamper-mutant.jar"),
    },
    prepare: () =>
      writeFileSync(join(dir, "bundletool-tamper-mutant.jar"), "fake-jar-for-mobile-build-tests\n"),
    bites: (r) => calls(r, "java").length > 0,
  },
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
        '"$eas_bin" "$@" </dev/null 9>&- 2> >(redact_stream >&2) &',
        '"$eas_bin" "$@" "--token=$expo_token" </dev/null 9>&- 2> >(redact_stream >&2) &',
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
        '--path="$INF_PATH" --plain --silent --domain="$id_api" </dev/null 9>&- 2>/dev/null &',
        '--path="$INF_PATH" --plain --silent --domain="$id_api" </dev/null 9>&- &',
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
    rule: "a piped core pattern is refused (T6)",
    edits: [["  case \"$pattern\" in '' | '|'* | '@'*) return 0 ;; esac\n", ""]],
    args: [SHA, "android", "production", "--check"],
    corePattern: APPORT,
    bites: (r) => r.status === 0 || calls(r, "pnpm").length > 0,
  },
  {
    rule: "the core pattern is checked in the preflight, before the install",
    edits: [['if core_dumps_unsafe; then owner_steps+=("$(core_step)"); fi', ":"]],
    args: [SHA, "android", "production"],
    corePattern: APPORT,
    bites: (r) => calls(r, "pnpm").length > 0,
  },
  {
    rule: "the core pattern is checked again just before the token is read",
    edits: [
      ['  if core_dumps_unsafe; then fail 1 "$SECRET_NAME was not read: $(core_step)"; fi\n', ""],
    ],
    args: [SHA, "android", "production"],
    env: { FAKE_PNPM_PIPE_CORES: "yes" },
    bites: (r) => calls(r, "infisical-login").length > 0,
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
  {
    rule: "eas is never taken from PATH (T14)",
    edits: [
      [
        'verify_eas_cli\nif [ "$platform" = android ]; then',
        'verify_eas_cli\n[ -n "$eas_bin" ] || { command -v eas >/dev/null && { eas_bin="$(command -v eas)"; owner_steps=(); }; }\nif [ "$platform" = android ]; then',
      ],
    ],
    args: [SHA, "android", "production"],
    eas: false,
    bites: (r) => /path-eas-called/.test(r.fake),
  },
  {
    rule: "the installed eas-cli files must be byte-identical to the committed ones",
    edits: [
      [
        '    if [ "$have" != "$want" ]; then\n      owner_steps+=("$step: $dir/$f (sha256',
        '    if false; then\n      owner_steps+=("$step: $dir/$f (sha256',
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    eas: { mutate: (d) => writeFileSync(join(d, "package-lock.json"), `${EAS_LOCK} `) },
    env: PIN_OF(`${EAS_LOCK} `),
    bites: (r) => r.status === 0,
  },
  {
    rule: "the installed eas-cli tree must match the lockfile",
    edits: [
      [
        '    owner_steps+=("$step: the installed tree in $dir/node_modules does not match the lockfile")\n    return 0\n',
        "    :\n",
      ],
    ],
    args: [SHA, "android", "production", "--check"],
    eas: {
      mutate: (d) => {
        const h = JSON.parse(readFileSync(join(d, "node_modules", ".package-lock.json"), "utf8"));
        h.packages["node_modules/planted"] = {
          version: "6.6.6",
          integrity: `sha512-${Buffer.from("planted").toString("base64")}`,
        };
        writeFileSync(join(d, "node_modules", ".package-lock.json"), JSON.stringify(h));
      },
    },
    bites: (r) => r.status === 0,
  },
  {
    rule: "the installed eas-cli must be exactly 27.11.0",
    edits: [['  if [ "$have" != "$EAS_CLI_VERSION" ]; then', "  if false; then"]],
    args: [SHA, "android", "production", "--check"],
    eas: { version: "27.10.0" },
    bites: (r) => r.status === 0,
  },
  {
    rule: "the lockfile must give every package an integrity hash",
    edits: [
      [
        '| select((.value.integrity // "") | test("^sha(256|384|512)-") | not)] | length == 0)\'',
        "| select(false)] | length == 0)'",
      ],
    ],
    args: [HUB_NOINTEGRITY.sha, "android", "production", "--check"],
    hub: HUB_NOINTEGRITY.hub,
    eas: { lock: NO_INTEGRITY_LOCK },
    env: PIN_OF(NO_INTEGRITY_LOCK),
    bites: (r) => r.status === 0,
  },
  {
    rule: "the lockfile's sha256 must be the one the tool pins",
    edits: [['  if [ "$eas_lock_sha" != "$lock_pin" ]; then', "  if false; then"]],
    args: [HUB_OTHERLOCK.sha, "android", "production", "--check"],
    hub: HUB_OTHERLOCK.hub,
    eas: { lock: OTHER_LOCK },
    bites: (r) => r.status === 0,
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
      bashFlags: m.bashFlags,
      corePattern: m.corePattern,
      eas: m.eas,
      hub: m.hub,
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
      bashFlags: m.bashFlags,
      corePattern: m.corePattern,
      eas: m.eas,
      hub: m.hub,
    });
    assert.equal(
      m.bites(r),
      false,
      `"${m.rule}" check fails on the real tool: ${r.status} ${r.stderr}`,
    );
  }
});

// --- EAS Update and call lists (deploy split w3, ACA-2928) ---------------------------------------------------------

const isoAgo = (seconds) =>
  new Date(Date.now() - seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
// The owner's approval marker for a production EAS Update of SHA, and the approver list, in this run's folders.
const approved =
  ({ fields = {}, approvers = "# PRODUCTION_APPROVERS\nowner-login\n" } = {}) =>
  ({ base }) => {
    mkdirSync(join(base, "approvals"), { recursive: true });
    const all = {
      environment: "production",
      target: "eas-update",
      sha: SHA,
      issue: "5151",
      approver: "Owner-Login",
      approved_at: isoAgo(300),
      ...fields,
    };
    writeFileSync(
      join(base, "approvals", `${SHA}.eas-update`),
      `${Object.entries(all)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n")}\n`,
    );
    writeFileSync(join(base, "approvers"), approvers);
  };
const callList = (r, env, version = "1.1.0") =>
  join(r.base, "deploy", "client-calls", env, "mobile", version, `${SHA}.json`);
const UPDATE_ARGV = (channel, env) =>
  `update --channel ${channel} --environment ${env} --platform android --message academorix-mobile-build ${SHA.slice(0, 10)} --non-interactive --json`;

test("staging EAS Update with a passing gate: published to the staging channel, no approval needed, call list recorded", () => {
  const r = run([SHA, "android", "staging", "--update"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(leaks(r), []);
  assert.match(calls(r, "api-gate")[0], new RegExp(`\tlive --env staging --release ${SHA} `));
  assert.deepEqual(
    calls(r, "eas").map((l) => l.split("\t")[3]),
    [UPDATE_ARGV("staging", "preview")],
  );
  assert.equal(calls(r, "curl").length, 0, "an update downloads nothing");
  assert.match(
    r.log,
    new RegExp(
      `UPDATE published sha=${SHA} platform=android profile=staging channel=staging group=${UPDATE_GROUP} version=1.1.0`,
    ),
  );
  const list = JSON.parse(readFileSync(callList(r, "staging-aws"), "utf8"));
  assert.deepEqual([list.client, list.version, list.sha], ["mobile", "1.1.0", SHA]);
  assert.match(r.log, /CLIENT CALLS recorded .* env=staging-aws version=1\.1\.0/);
  assert.deepEqual(sentinelHits(r), []);
  assert.deepEqual(readdirSync(r.work), [".academorix-mobile-build.lock"]);
  // The gate refuses: nothing published.
  const refused = run([SHA, "android", "staging", "--update"], { env: { FAKE_GATE_RC: "1" } });
  assert.equal(refused.status, 5, refused.stderr);
  assert.equal(calls(refused, "eas").length, 0);
});

test("production EAS Update without the owner's approval marker: refused (exit 6), nothing exported, no token read", () => {
  for (const prepare of [
    undefined,
    approved({ fields: { target: "edge-maintenance" } }),
    approved({ fields: { sha: "0".repeat(40) } }),
    approved({ fields: { approved_at: isoAgo(7 * 3600) } }),
    approved({ approvers: "someone-else\n" }),
  ]) {
    const r = run([SHA, "android", "production", "--update"], { prepare });
    assert.equal(r.status, 6, r.stderr);
    assert.match(
      r.stderr,
      /refused: (a production EAS Update is a production deploy and needs the owner's GitHub Environment approval marker|approval marker)/,
    );
    assert.equal(calls(r, "api-gate").length, 1, "the gate ran first");
    for (const tool of ["pnpm", "infisical-login", "infisical-secrets", "eas", "api-calls"])
      assert.equal(calls(r, tool).length, 0, `${tool} ran after a refusal`);
    assert.ok(!existsSync(join(r.work, `${SHA}-android-production`)), "nothing exported");
  }
  // A refused gate never uses the approval.
  const gated = run([SHA, "android", "production", "--update"], {
    prepare: approved(),
    env: { FAKE_GATE_RC: "1" },
  });
  assert.equal(gated.status, 5);
  assert.doesNotMatch(gated.log, /APPROVAL consumed/);
});

test("production EAS Update with a valid approval: published to production, the approval used once, call list recorded", () => {
  let logText = "";
  const r = run([SHA, "android", "production", "--update"], { prepare: approved() });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(leaks(r), []);
  assert.deepEqual(
    calls(r, "eas").map((l) => l.split("\t")[3]),
    [UPDATE_ARGV("production", "production")],
  );
  assert.match(
    r.log,
    new RegExp(`EAS-UPDATE APPROVAL consumed issue=#5151 approver=Owner-Login .* sha=${SHA}`),
  );
  assert.ok(existsSync(callList(r, "production-aws")));
  logText = r.log;
  // The same /approve again (its use is in the tool's log, or in the deploy tool's): refused.
  for (const where of ["mobile", "deploy"]) {
    const again = run([SHA, "android", "production", "--update"], {
      prepare: (p) => {
        approved()(p);
        if (where === "mobile")
          writeFileSync(join(p.state, "logs", "mobile-build", "mobile-build.log"), logText);
        else
          writeFileSync(
            join(p.base, "deploy", "staging.log"),
            "2026-11-30T21:00:00Z academorix-deploy FRONTENDS-ONLY APPROVAL consumed issue=#5151 approver=x\n",
          );
      },
    });
    assert.equal(again.status, 6, again.stderr);
    assert.match(again.stderr, /approval issue #5151 was already used; one \/approve deploys once/);
    assert.equal(calls(again, "eas").length, 0);
  }
});

test("--update: only the release profiles, never with --check or version expectations; a store build records its call list", () => {
  for (const args of [
    [SHA, "android", "preview", "--update"],
    [SHA, "android", "staging", "--update", "--check"],
    [SHA, "android", "staging", "--update", "--min-version-code", "4"],
  ]) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
    assert.equal(networkCalls(r), 0);
  }
  const build = run([SHA, "android", "production"]);
  assert.equal(build.status, 0, build.stderr);
  assert.ok(existsSync(callList(build, "production-aws")), build.log);
  assert.match(
    calls(build, "api-calls")[0],
    new RegExp(
      `calls --client \\S+ --inventory \\S+ --name mobile --version 1\\.1\\.0 --sha ${SHA}$`,
    ),
  );
  // A call list that cannot be made is a warning, not a failed release.
  const warn = run([SHA, "android", "production"], { env: { FAKE_CALLS_RC: "2" } });
  assert.equal(warn.status, 0, warn.stderr);
  assert.match(warn.stderr, /WARNING: the call list of mobile 1\.1\.0 at \S+ was not recorded/);
  assert.match(warn.log, /CLIENT CALLS WARNING/);
});
