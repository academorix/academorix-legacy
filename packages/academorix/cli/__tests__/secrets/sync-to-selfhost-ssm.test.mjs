// sync-to-selfhost-ssm.sh (ACA-3137) with fake `infisical` and `aws` on PATH and fake values only: a value reaches
// `aws ssm put-parameter` on stdin and never in any argv, environment or output; an empty or absent value is skipped
// and reported missing; --check calls describe-parameters only (no GetParameter, no Infisical); --dry-run calls
// nothing; a wrong stage, a foreign AWS profile / region, xtrace and an undeclared name are refused before any read;
// --region me-central-1 keeps every call there and a non-GCC --region is refused (ACA-3137, owner FIG-88 3 Dec);
// --region eu-south-1, the interim EU region, works only together with --interim-eu, warns on stderr naming the
// region, and --interim-eu with any other region is refused; every region of the unsigned-region gate
// infra/selfhost/unsigned-regions.txt (eu-west-3, me-south-1) is refused with or without it, and a missing gate
// refuses every region (ACA-3982 waves r6, r7).
// --region eu-north-1 (the staging box's region, CTO 3 Dec) works only as --stage staging with --interim-eu (test
// data only) and is refused for production in every combination of flags and modes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/core/scripts/secrets/sync-to-selfhost-ssm.sh",
);
const ROOT = spawnSync("git", ["rev-parse", "--show-toplevel"], {
  cwd: dirname(SCRIPT),
  encoding: "utf8",
}).stdout.trim();

// Real declared names (the script reads them from services/ at this commit); the fakes decide what each holds.
const A = "StripeSecretKey";
const B = "TwilioAuthToken";
const EMPTY = "ResendApiKey";
const ABSENT = "SesSecretAccessKey";
const FAILS = "WhatsAppAppSecret";
const VALUES = {
  [A]: "fake-value-A-for-tests-only-0123456789abcdef",
  [B]: "fake-value-B-for-tests-only-line1\nline2-0123456789",
  [FAILS]: "fake-value-F-for-tests-only-0123456789abcdef",
};
const ALL_VALUES = Object.values(VALUES);

const dir = mkdtempSync(join(tmpdir(), "sync-to-selfhost-ssm-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const bin = join(dir, "bin");
mkdirSync(bin);
const fake = (name, body) => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};

// Each fake logs its argv (one call per line, args joined by |) and its whole environment.
// infisical: `secrets … -o json` lists FAKE_PRESENT; `secrets get NAME …` prints the value from FAKE_VALUES_DIR/NAME.
fake(
  "infisical",
  `printf 'infisical|%s\\n' "$(IFS='|'; echo "$*")" >> "$FAKE_ARGV"
env >> "$FAKE_ENV"
if [[ "$2" == get ]]; then
  [[ -f "$FAKE_VALUES_DIR/$3" ]] || { echo "Secret not found" >&2; exit 1; }
  cat "$FAKE_VALUES_DIR/$3"
  exit 0
fi
printf '['; sep=""; for n in $FAKE_PRESENT; do printf '%s{"secretKey":"%s"}' "$sep" "$n"; sep=","; done; printf ']'`,
);
// aws: put-parameter keeps what came on stdin in FAKE_STDIN_DIR/<last path part>; a name in FAKE_AWS_FAIL is refused;
// describe-parameters prints FAKE_SSM_NAMES tab-separated (as --output text does).
fake(
  "aws",
  `printf 'aws|%s\\n' "$(IFS='|'; echo "$*")" >> "$FAKE_ARGV"
env >> "$FAKE_ENV"
case "$2" in
  put-parameter)
    name=""; prev=""
    for a in "$@"; do [[ "$prev" == --name ]] && name="$a"; prev="$a"; done
    base="\${name##*/}"
    if [[ " $FAKE_AWS_FAIL " == *" $base "* ]]; then
      cat >/dev/null
      echo "An error occurred (AccessDeniedException) when calling the PutParameter operation" >&2
      exit 254
    fi
    cat > "$FAKE_STDIN_DIR/$base"
    echo '{"Version": 1, "Tier": "Standard"}'
    ;;
  describe-parameters)
    printf '%s' "$FAKE_SSM_NAMES" | tr ' ' '\\t'; echo ;;
  *) echo "unexpected aws call" >&2; exit 99 ;;
esac`,
);

function run(
  args,
  { values = {}, present = [], awsFail = [], ssm = [], env = {}, bash = [] } = {},
) {
  const runDir = mkdtempSync(join(dir, "run-"));
  const valuesDir = join(runDir, "values");
  const stdinDir = join(runDir, "stdin");
  mkdirSync(valuesDir);
  mkdirSync(stdinDir);
  for (const [name, value] of Object.entries(values)) writeFileSync(join(valuesDir, name), value);
  const argvLog = join(runDir, "argv");
  const envLog = join(runDir, "env");
  writeFileSync(argvLog, "");
  writeFileSync(envLog, "");
  const r = spawnSync("bash", [...bash, SCRIPT, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: runDir,
      INFISICAL_PROJECT_ID: "fake-project",
      FAKE_ARGV: argvLog,
      FAKE_ENV: envLog,
      FAKE_VALUES_DIR: valuesDir,
      FAKE_STDIN_DIR: stdinDir,
      FAKE_PRESENT: present.join(" "),
      FAKE_AWS_FAIL: awsFail.join(" "),
      FAKE_SSM_NAMES: ssm.join(" "),
      ...env,
    },
  });
  const out = `${r.stdout}${r.stderr}`;
  const argv = readFileSync(argvLog, "utf8");
  const childEnv = readFileSync(envLog, "utf8");
  for (const v of ALL_VALUES) {
    for (const piece of v.split("\n")) {
      assert.equal(out.includes(piece), false, "a value was printed");
      assert.equal(argv.includes(piece), false, "a value was on a command line");
      assert.equal(childEnv.includes(piece), false, "a value was in a child's environment");
    }
  }
  const stdin = Object.fromEntries(
    readdirSync(stdinDir).map((f) => [f, readFileSync(join(stdinDir, f), "utf8")]),
  );
  return { ...r, out, argv, calls: argv.split("\n").filter(Boolean), stdin };
}

test("the script exists and parses (bash -n)", () => {
  assert.ok(existsSync(SCRIPT));
  const r = spawnSync("bash", ["-n", SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("a missing or wrong stage is refused before anything is called", () => {
  for (const args of [
    [],
    ["--stage"],
    ["--stage", "prod"],
    ["--stage", "dev"],
    ["--stage", "Production"],
    ["--stage=stage"],
  ]) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.equal(r.argv, "", "no infisical or aws call");
  }
  assert.match(
    run(["--stage", "prod"]).stderr,
    /refused: stage 'prod' is not staging or production/,
  );
});

test("a foreign AWS profile or region, xtrace, allexport, an unknown option or an undeclared name is refused", () => {
  const values = { [A]: VALUES[A] };
  const present = [A];
  for (const env of [
    { AWS_PROFILE: "default" },
    { AWS_DEFAULT_PROFILE: "other" },
    { AWS_REGION: "eu-central-1" },
    { AWS_DEFAULT_REGION: "us-east-1" },
  ]) {
    const r = run(["--stage", "staging", A], { values, present, env });
    assert.equal(r.status, 2, `${JSON.stringify(env)}: ${r.out}`);
    assert.equal(r.argv, "");
  }
  // The right profile / region in the environment is fine.
  const ok = run(["--stage", "staging", A], {
    values,
    present,
    env: { AWS_PROFILE: "ks-admin", AWS_REGION: "me-central-1" },
  });
  assert.equal(ok.status, 0, ok.out);

  for (const bash of [["-x"], ["-a"]]) {
    const r = run(["--stage", "staging", A], { values, present, bash });
    assert.equal(r.status, 2, `${bash}: ${r.out}`);
    assert.equal(r.argv, "");
  }
  const so = run(["--stage", "staging", A], { values, present, env: { SHELLOPTS: "xtrace" } });
  assert.equal(so.status, 2, so.out);
  assert.equal(so.argv, "");

  for (const args of [
    ["--stage", "staging", "--force"],
    ["--stage", "staging", "NotARealSecretName"],
    ["--stage", "staging", "bad-name"],
    ["--stage", "staging", "--check", "--dry-run"],
  ]) {
    const r = run(args, { values, present });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.equal(r.argv, "");
  }
});

test("staging: values reach put-parameter on stdin only; empty and absent are missing; a refused write fails the run", () => {
  const r = run(["--stage", "staging", A, B, EMPTY, ABSENT, FAILS], {
    values: { ...VALUES, [EMPTY]: "" },
    present: [A, B, EMPTY, FAILS],
    awsFail: [FAILS],
  });
  assert.equal(r.status, 1, r.out);
  assert.deepEqual(
    r.stdin,
    { [A]: VALUES[A], [B]: VALUES[B] },
    "exactly the value, no newline added",
  );

  const puts = r.calls.filter((c) => c.startsWith("aws|ssm|put-parameter|"));
  assert.equal(puts.length, 3, "A, B and the refused one; never the empty or absent names");
  for (const c of puts) {
    const a = c.split("|");
    const at = (flag) => a[a.indexOf(flag) + 1];
    assert.equal(at("--profile"), "ks-admin");
    assert.equal(at("--region"), "me-central-1");
    assert.equal(at("--type"), "SecureString");
    assert.equal(at("--value"), "file:///dev/stdin");
    assert.equal(at("--tier"), "Intelligent-Tiering");
    assert.ok(a.includes("--overwrite"));
    assert.equal(a.includes("--key-id"), false, "staging uses the default SSM key");
    assert.match(at("--name"), /^\/academorix\/selfhost\/staging\/secrets\/[A-Za-z0-9_]+$/);
  }
  assert.ok(r.calls.some((c) => c.includes(`--name|/academorix/selfhost/staging/secrets/${A}|`)));
  assert.equal(
    r.calls.filter((c) => c.startsWith("aws|") && !c.startsWith("aws|ssm|put-parameter|")).length,
    0,
  );
  // Infisical: staging env, /services/backend, the listing then one get per present name.
  assert.ok(
    r.calls.some(
      (c) =>
        c ===
        `infisical|secrets|get|${A}|--projectId=fake-project|--env=staging|--path=/services/backend|--plain|--silent`,
    ),
  );
  assert.equal(
    r.calls.some((c) => c.startsWith(`infisical|secrets|get|${ABSENT}|`)),
    false,
  );

  assert.match(
    r.stdout,
    /done: 2 set, 2 missing in Infisical staging:\/services\/backend, 1 failed/,
  );
  assert.match(r.stdout, new RegExp(`^  set      ${A}$`, "m"));
  assert.match(r.stdout, new RegExp(`^  set      ${B}$`, "m"));
  assert.match(r.stdout, new RegExp(`^  missing  ${EMPTY}$`, "m"));
  assert.match(r.stdout, new RegExp(`^  missing  ${ABSENT}$`, "m"));
  assert.match(r.stdout, new RegExp(`^  failed   ${FAILS}$`, "m"));
  assert.match(r.stdout, new RegExp(`fail ${FAILS}  \\(access denied;`));
});

test("production reads Infisical prod and encrypts with the data key; a clean run exits 0", () => {
  const r = run(["--stage", "production", A, B, EMPTY], {
    values: { ...VALUES, [EMPTY]: "" },
    present: [A, B, EMPTY],
  });
  assert.equal(r.status, 0, "missing names alone do not fail the run");
  assert.deepEqual(r.stdin, { [A]: VALUES[A], [B]: VALUES[B] });
  for (const c of r.calls.filter((call) => call.startsWith("aws|"))) {
    assert.match(c, /\|--key-id\|alias\/academorix-shp-data\|/);
    assert.match(c, /\|--name\|\/academorix\/selfhost\/production\/secrets\//);
  }
  assert.ok(
    r.calls.some((c) => c.startsWith(`infisical|secrets|get|${A}|`) && c.includes("|--env=prod|")),
  );
  assert.match(r.stdout, /done: 2 set, 1 missing in Infisical prod:\/services\/backend, 0 failed/);
});

test("a failed AWS sign-in stops at the first name and fails the rest", () => {
  fake(
    "aws-expired",
    `cat >/dev/null; echo "Error loading SSO Token: Token for ks-admin does not exist" >&2; exit 255`,
  );
  const shim = join(dir, "bin-expired");
  mkdirSync(shim, { recursive: true });
  writeFileSync(
    join(shim, "aws"),
    `#!/usr/bin/env bash\nexec "${join(bin, "aws-expired")}" "$@"\n`,
  );
  chmodSync(join(shim, "aws"), 0o755);
  const r = run(["--stage", "staging", A, B], {
    values: VALUES,
    present: [A, B],
    env: { PATH: `${shim}:${bin}:${process.env.PATH}` },
  });
  assert.equal(r.status, 1, r.out);
  assert.match(r.stdout, /done: 0 set, 0 missing .*, 2 failed/);
  assert.match(r.stderr, /aws sso login --profile ks-admin/);
  assert.equal(
    r.calls.filter((c) => c.startsWith(`infisical|secrets|get|${B}|`)).length,
    0,
    "stopped",
  );
});

test("--check uses describe-parameters only and lists the names not yet in SSM", () => {
  const prefix = "/academorix/selfhost/production/secrets/";
  const some = run(["--stage", "production", "--check", A, B, EMPTY], { ssm: [`${prefix}${A}`] });
  assert.equal(some.status, 1, some.out);
  assert.equal(some.calls.length, 1, some.argv);
  assert.equal(
    some.calls[0],
    `aws|ssm|describe-parameters|--profile|ks-admin|--region|me-central-1|--parameter-filters|Key=Name,Option=BeginsWith,Values=${prefix}|--query|Parameters[].Name|--output|text`,
  );
  assert.match(some.stdout, /check: 1 present, 2 missing/);
  assert.match(some.stdout, new RegExp(`^  missing  ${B}$`, "m"));
  assert.match(some.stdout, new RegExp(`^  missing  ${EMPTY}$`, "m"));
  assert.doesNotMatch(some.stdout, new RegExp(`missing  ${A}$`, "m"));

  const all = run(["--check", "--stage", "staging", A], {
    ssm: [`/academorix/selfhost/staging/secrets/${A}`],
  });
  assert.equal(all.status, 0, all.out);
  assert.equal(
    all.calls.every((c) => c.startsWith("aws|ssm|describe-parameters|")),
    true,
  );
  assert.match(all.stdout, /check: 1 present, 0 missing/);
});

test("--dry-run names what would be set and calls nothing", () => {
  const one = run(["--stage", "staging", "--dry-run", A]);
  assert.equal(one.status, 0, one.out);
  assert.equal(one.argv, "");
  assert.match(
    one.stdout,
    new RegExp(`would set  ${A}  ->  ssm /academorix/selfhost/staging/secrets/${A}`),
  );
  assert.match(one.stdout, /dry run: 1 names; nothing read, nothing written/);

  const every = run(["--stage", "production", "--dry-run"]);
  assert.equal(every.status, 0, every.out);
  assert.equal(every.argv, "");
  const n = Number(/dry run: (\d+) names/.exec(every.stdout)?.[1]);
  assert.ok(n > 50, `every declared secret is listed (${n})`);
  assert.match(every.stdout, /from Infisical prod:\/services\/backend/);
});

test("--region me-central-1 writes and checks there; a non-GCC or empty region is refused before any call", () => {
  const values = { [A]: VALUES[A] };
  const present = [A];
  for (const args of [
    ["--stage", "production", "--region", "me-central-1", A],
    ["--stage", "production", "--region=me-central-1", A],
  ]) {
    const r = run(args, { values, present, env: { AWS_REGION: "me-central-1" } });
    assert.equal(r.status, 0, r.out);
    const puts = r.calls.filter((c) => c.startsWith("aws|ssm|put-parameter|"));
    assert.equal(puts.length, 1, r.argv);
    const a = puts[0].split("|");
    assert.equal(a[a.indexOf("--region") + 1], "me-central-1");
    assert.equal(a[a.indexOf("--profile") + 1], "ks-admin");
    assert.equal(
      /me-south-1|eu-(south|west)-\d/.test(r.argv),
      false,
      "no call names another region",
    );
    assert.match(r.stdout, /\(ssm \/academorix\/selfhost\/production\/secrets\/, me-central-1\)/);
  }

  const check = run(["--stage", "production", "--check", "--region", "me-central-1", A], {
    ssm: [`/academorix/selfhost/production/secrets/${A}`],
  });
  assert.equal(check.status, 0, check.out);
  assert.match(
    check.calls[0],
    /^aws\|ssm\|describe-parameters\|--profile\|ks-admin\|--region\|me-central-1\|/,
  );
  assert.match(check.stdout, /check: 1 present, 0 missing in ssm .* \(me-central-1\)/);

  const dry = run(["--stage", "production", "--dry-run", "--region", "me-central-1", A]);
  assert.equal(dry.status, 0, dry.out);
  assert.equal(dry.argv, "");
  assert.match(dry.stdout, /profile ks-admin, region me-central-1/);

  // The default stays me-central-1: an AWS_REGION naming another region without --region is refused.
  const mismatch = run(["--stage", "production", A], {
    values,
    present,
    env: { AWS_REGION: "eu-south-1" },
  });
  assert.equal(mismatch.status, 2, mismatch.out);
  assert.equal(mismatch.argv, "");

  for (const args of [
    ["--stage", "production", "--region", "eu-west-1", A],
    ["--stage", "production", "--region", "us-east-1", "--dry-run"],
    ["--stage", "production", "--region=me-central-2", A],
    ["--stage", "production", "--region", "", A],
    ["--stage", "production", "--region=", A],
    ["--stage", "production", "--region"],
  ]) {
    const r = run(args, { values, present });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.equal(r.argv, "", "no infisical or aws call");
  }
  assert.match(
    run(["--stage", "production", "--region", "eu-west-1", A]).stderr,
    /refused: region 'eu-west-1' is not a GCC region/,
  );
});

for (const U of ["eu-west-3", "me-south-1"])
  test(`--region ${U} is refused in every combination (ACA-3982 waves r6, r7: the unsigned-region gate)`, () => {
    const values = { [A]: VALUES[A] };
    const present = [A];
    for (const args of [
      ["--stage", "production", "--region", U, A],
      ["--stage", "production", "--region", U, "--interim-eu", A],
      ["--stage", "production", "--interim-eu", `--region=${U}`, "--check", A],
      ["--stage", "production", "--region", U, "--interim-eu", "--dry-run"],
      ["--stage", "production", "--region", U, "--dry-run"],
      ["--stage", "staging", "--region", U, "--interim-eu", A],
      ["--stage", "staging", "--region", U, A],
    ]) {
      const r = run(args, { values, present, env: { AWS_REGION: U } });
      assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
      assert.equal(r.argv, "", "no infisical or aws call");
      assert.match(
        r.stderr,
        new RegExp(`${U} is refused: it needs a new owner signature`),
        args.join(" "),
      );
    }
  });

test("reads the ONE gate file: a region added to a copy of it is refused, a missing gate refuses every region", () => {
  const tree = mkdtempSync(join(tmpdir(), "sync-to-selfhost-ssm-gate-"));
  try {
    const scripts = join(tree, "packages/academorix/cli/src/core/scripts/secrets");
    mkdirSync(scripts, { recursive: true });
    mkdirSync(join(tree, "infra/selfhost"), { recursive: true });
    writeFileSync(join(scripts, "sync-to-selfhost-ssm.sh"), readFileSync(SCRIPT, "utf8"));
    const copy = (args) =>
      spawnSync("bash", [join(scripts, "sync-to-selfhost-ssm.sh"), ...args], {
        encoding: "utf8",
        env: {
          PATH: `${bin}:/usr/bin:/bin`,
          FAKE_ARGV: join(dir, "gate-argv"),
          FAKE_ENV: join(dir, "gate-env"),
        },
      });
    writeFileSync(join(tree, "infra/selfhost/unsigned-regions.txt"), "# test gate\nme-central-1\n");
    for (const args of [
      ["--stage", "production", "--dry-run"],
      ["--stage", "production", "--region", "me-central-1", "--dry-run"],
    ]) {
      const r = copy(args);
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /region: me-central-1 is refused: it needs a new owner signature/);
    }
    rmSync(join(tree, "infra/selfhost/unsigned-regions.txt"));
    for (const args of [
      ["--stage", "production", "--dry-run"],
      ["--stage", "production", "--region", "eu-south-1", "--interim-eu", "--dry-run"],
    ]) {
      const r = copy(args);
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /unsigned-region gate .* could not be read; it fails closed/);
    }
    assert.equal(existsSync(join(dir, "gate-argv")), false, "no infisical or aws call");
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
});

for (const [EU, OTHER] of [["eu-south-1", "eu-west-3"]]) {
  test(`--region ${EU} (interim EU) only with --interim-eu`, () => {
    const values = { [A]: VALUES[A] };
    const present = [A];
    for (const args of [
      ["--stage", "production", "--region", EU, "--interim-eu", A],
      ["--stage", "production", "--interim-eu", `--region=${EU}`, A],
    ]) {
      const r = run(args, { values, present, env: { AWS_REGION: EU } });
      assert.equal(r.status, 0, r.out);
      const puts = r.calls.filter((c) => c.startsWith("aws|ssm|put-parameter|"));
      assert.equal(puts.length, 1, r.argv);
      const a = puts[0].split("|");
      assert.equal(a[a.indexOf("--region") + 1], EU);
      assert.equal(a[a.indexOf("--profile") + 1], "ks-admin");
      assert.equal(/me-(central|south)-1/.test(r.argv), false, "no call names a GCC region");
      assert.equal(r.argv.includes(OTHER), false, `no call names ${OTHER}`);
      assert.match(r.stderr, new RegExp(`WARNING: interim EU region ${EU}: .*OUTSIDE THE GCC`));
      // neutral since the owner signed the interim EU package (FIG-88, 3 Dec; honest region lane h3)
      assert.match(r.stderr, /under the owner-signed interim EU package \(FIG-88, 3 Dec/);
      assert.doesNotMatch(r.stderr, /real academy data|until the owner signs/i);
    }

    const check = run(["--stage", "production", "--check", "--region", EU, "--interim-eu", A], {
      ssm: [`/academorix/selfhost/production/secrets/${A}`],
    });
    assert.equal(check.status, 0, check.out);
    assert.match(
      check.calls[0],
      new RegExp(`^aws\\|ssm\\|describe-parameters\\|--profile\\|ks-admin\\|--region\\|${EU}\\|`),
    );
    assert.match(check.stderr, /OUTSIDE THE GCC/);

    const dry = run(["--stage", "production", "--dry-run", "--region", EU, "--interim-eu", A]);
    assert.equal(dry.status, 0, dry.out);
    assert.equal(dry.argv, "");
    assert.match(dry.stdout, new RegExp(`profile ks-admin, region ${EU}`));

    // Refused before any Infisical or AWS call.
    for (const [args, why] of [
      [["--stage", "production", "--region", EU, A], new RegExp(`'${EU}' .*needs --interim-eu`)],
      [["--stage", "production", `--region=${EU}`, "--dry-run"], /needs --interim-eu/],
      [["--stage", "production", "--region", EU, "--check", A], /needs --interim-eu/],
    ]) {
      const r = run(args, { values, present });
      assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
      assert.equal(r.argv, "", "no infisical or aws call");
      assert.match(r.stderr, why, args.join(" "));
    }

    // The interim region in the environment without --region is refused (the default stays me-central-1),
    // and so is the other EU region in the environment.
    for (const [args, env] of [
      [["--stage", "production", A], { AWS_REGION: EU }],
      [["--stage", "production", "--region", EU, "--interim-eu", A], { AWS_REGION: OTHER }],
    ]) {
      const mismatch = run(args, { values, present, env });
      assert.equal(mismatch.status, 2, mismatch.out);
      assert.equal(mismatch.argv, "");
    }
  });
}

test("--interim-eu only with an interim EU region", () => {
  const values = { [A]: VALUES[A] };
  const present = [A];
  for (const [args, why] of [
    [
      ["--stage", "production", "--interim-eu", A],
      /only for the interim EU region \(eu-south-1; staging also eu-north-1\)/,
    ],
    [
      ["--stage", "production", "--region", "me-central-1", "--interim-eu", A],
      /'me-central-1' is a GCC region/,
    ],
    [
      ["--stage", "production", "--region", "me-central-1", "--interim-eu", "--check"],
      /is a GCC region/,
    ],
    [["--stage", "production", "--region", "eu-west-1", "--interim-eu", A], /not a GCC region/],
    [
      ["--stage", "production", "--region", "eu-central-1", "--interim-eu", "--dry-run"],
      /not a GCC region/,
    ],
  ]) {
    const r = run(args, { values, present });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.equal(r.argv, "", "no infisical or aws call");
    assert.match(r.stderr, why, args.join(" "));
  }
});

test("--region eu-north-1: staging with --interim-eu only (test data); writes, checks and dry-runs there", () => {
  const values = { [A]: VALUES[A] };
  const present = [A];
  for (const args of [
    ["--stage", "staging", "--region", "eu-north-1", "--interim-eu", A],
    ["--interim-eu", "--stage", "staging", "--region=eu-north-1", A],
  ]) {
    const r = run(args, { values, present, env: { AWS_REGION: "eu-north-1" } });
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(r.stdin, { [A]: VALUES[A] });
    const puts = r.calls.filter((c) => c.startsWith("aws|ssm|put-parameter|"));
    assert.equal(puts.length, 1, r.argv);
    const a = puts[0].split("|");
    assert.equal(a[a.indexOf("--region") + 1], "eu-north-1");
    assert.equal(a[a.indexOf("--profile") + 1], "ks-admin");
    assert.match(a[a.indexOf("--name") + 1], /^\/academorix\/selfhost\/staging\/secrets\//);
    assert.equal(a.includes("--key-id"), false, "staging uses the default SSM key");
    assert.equal(
      /me-(central|south)-1|eu-south-1|eu-west-3/.test(r.argv),
      false,
      "no call names another region",
    );
    assert.ok(
      r.calls.some(
        (c) => c.startsWith(`infisical|secrets|get|${A}|`) && c.includes("|--env=staging|"),
      ),
    );
    assert.match(
      r.stderr,
      /WARNING: interim staging region eu-north-1: .*TEST DATA ONLY.*OUTSIDE THE GCC/,
    );
    assert.match(r.stdout, /\(ssm \/academorix\/selfhost\/staging\/secrets\/, eu-north-1\)/);
  }

  const check = run(
    ["--stage", "staging", "--check", "--region", "eu-north-1", "--interim-eu", A],
    {
      ssm: [`/academorix/selfhost/staging/secrets/${A}`],
    },
  );
  assert.equal(check.status, 0, check.out);
  assert.equal(check.calls.length, 1, check.argv);
  assert.match(
    check.calls[0],
    /^aws\|ssm\|describe-parameters\|--profile\|ks-admin\|--region\|eu-north-1\|/,
  );
  assert.match(check.stdout, /check: 1 present, 0 missing in ssm .* \(eu-north-1\)/);

  const dry = run(["--stage", "staging", "--dry-run", "--region", "eu-north-1", "--interim-eu", A]);
  assert.equal(dry.status, 0, dry.out);
  assert.equal(dry.argv, "");
  assert.match(dry.stdout, /profile ks-admin, region eu-north-1/);
});

test("--region eu-north-1 is refused for staging without --interim-eu and for production always", () => {
  const values = { [A]: VALUES[A] };
  const present = [A];
  const cases = [];
  // Staging without the interim flag, in every mode.
  for (const mode of [[], ["--check"], ["--dry-run"]])
    cases.push([
      ["--stage", "staging", "--region", "eu-north-1", ...mode, A],
      /staging may use it only with --interim-eu/,
    ]);
  cases.push([
    ["--stage", "staging", "--region=eu-north-1", A],
    /staging may use it only with --interim-eu/,
  ]);
  // Production: with or without the flag, in every mode and argument order.
  for (const flag of [[], ["--interim-eu"]])
    for (const mode of [[], ["--check"], ["--dry-run"]]) {
      cases.push([
        ["--stage", "production", "--region", "eu-north-1", ...flag, ...mode, A],
        /'eu-north-1' is for staging secrets only/,
      ]);
      cases.push([
        [...flag, "--region=eu-north-1", ...mode, "--stage=production", A],
        /'eu-north-1' is for staging secrets only/,
      ]);
    }
  for (const [args, why] of cases) {
    const r = run(args, { values, present, env: { AWS_REGION: "eu-north-1" } });
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.out}`);
    assert.equal(r.argv, "", `${args.join(" ")}: no infisical or aws call`);
    assert.match(r.stderr, why, args.join(" "));
    assert.doesNotMatch(r.stderr, /WARNING/, args.join(" "));
  }

  // eu-north-1 in the environment without --region: the default stays me-central-1, so it is refused.
  for (const stage of ["staging", "production"]) {
    const r = run(["--stage", stage, "--interim-eu", A], {
      values,
      present,
      env: { AWS_REGION: "eu-north-1" },
    });
    assert.equal(r.status, 2, r.out);
    assert.equal(r.argv, "");
    const plain = run(["--stage", stage, A], {
      values,
      present,
      env: { AWS_REGION: "eu-north-1" },
    });
    assert.equal(plain.status, 2, plain.out);
    assert.equal(plain.argv, "");
  }
});

test("writes are refused in CI", () => {
  const r = run(["--stage", "staging", A], { values: VALUES, present: [A], env: { CI: "1" } });
  assert.equal(r.status, 2, r.out);
  assert.equal(r.argv, "");
});
