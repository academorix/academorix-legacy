// Academorix file contract:
// Purpose: proves the staging bring-up (up.sh + docker-compose.yml + gen-infra-config.mjs) reads its values BY NAME from SSM and keeps them off disk, argv and logs (ACA-3137): every Encore secret under /academorix/selfhost/staging/secrets/ goes into SECRET_JSON in a tmpfs env file, and every declared one SSM does not hold goes in as "" (absent = off, x7) (the infra config reads {"$env": "SECRET_JSON"}, as production), the cron key into the scheduler's own tmpfs env file, the Cloudflare Tunnel token only into a tmpfs file (mode 0400) for cloudflared's --token-file; app.env carries no secret.
// The SSM region comes from SSM_REGION in .env (default me-central-1; GCC only), with eu-north-1 (the staging box's region, test data only) only beside INTERIM_EU=1 (CTO, 3 Dec).
// Boundary: no AWS and no docker: up.sh runs from a temp copy with stub `aws` and `docker` first on PATH; throwaway values made per run; the run folder is a fresh folder under /dev/shm (tmpfs).
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test` (Linux; skipped without /dev/shm)
// Governing contract: infra/selfhost/RUNBOOK.md "Provision"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const SHM = "/dev/shm";
const skip = !existsSync(SHM) ? "no /dev/shm (tmpfs) on this machine" : false;
/** tmpfs folders this file made: removed after the run (they hold throwaway values only). */
const made: string[] = [];
after(() => {
  for (const d of made)
    if (d.startsWith(`${SHM}/selfhost-up-test-`)) rmSync(d, { recursive: true, force: true });
});

/** Throwaway values, made per run: never a real credential. */
const run = `${process.pid}${Date.now()}`;
const VALUES = {
  CronGatewayKey: `cgk${run}`.padEnd(40, "0"),
  CloudflareTunnelToken: `tunnel-token-${run}`,
  StripeTestSecretKey: `stripe-throwaway-${run} with "quotes", $dollar and #hash`,
  BetterStackLogsToken: `bs-logs-throwaway-${run}`,
};
const LOGS = {
  "/academorix/selfhost/staging/betterstack/logs-token": VALUES.BetterStackLogsToken,
  "/academorix/selfhost/staging/betterstack/logs-endpoint": "https://in.logs.example.invalid",
};
const SECRETS = "/academorix/selfhost/staging/secrets";

interface InfraConfigGen {
  SECRETS_ENV: string;
  buildInfraConfig: (meta: unknown, o: unknown, appId: string) => { secrets: unknown };
  parseArgs: (argv: string[]) => unknown;
  appEnvExample: (meta: { secrets: string[] }) => string;
}
const gen = (await import(
  new URL("../../gen-infra-config.mjs", import.meta.url).href
)) as InfraConfigGen;

/**
 * Runs up.sh from a temp copy with stub aws (answers `get-parameter --name <n>` from `params`, fails
 * otherwise; records every argv, which holds names only, in aws.log) and stub docker (records its argv
 * and COMPOSE_PROFILES).
 */
function runUp(
  params: Record<string, string>,
  args: string[] = [],
  onDisk = false,
  files: Record<string, string> = {},
  env: Record<string, string> = {},
  withNames = true,
) {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-up-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  copyFileSync(fileURLToPath(new URL("up.sh", ROOT)), join(dir, "up.sh"));
  // The declared secret names up.sh reads (src/generated/encore-resources.json, names only).
  mkdirSync(join(dir, "src/generated"), { recursive: true });
  if (withNames)
    copyFileSync(
      fileURLToPath(new URL("src/generated/encore-resources.json", ROOT)),
      join(dir, "src/generated/encore-resources.json"),
    );
  writeFileSync(join(dir, ".env"), "APP_SHA=abc\n");
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
  writeFileSync(join(dir, "params.json"), JSON.stringify(params));
  writeFileSync(
    join(bin, "aws"),
    [
      "#!/usr/bin/env node",
      'const p = JSON.parse(require("fs").readFileSync(process.env.STUB_PARAMS, "utf8"));',
      "const a = process.argv.slice(2);",
      'require("fs").appendFileSync(process.env.STUB_AWS_LOG, a.join(" ") + "\\n");',
      'const name = a[a.indexOf("--name") + 1];',
      'if (a[0] === "ssm" && a[1] === "get-parameter" && name in p) { process.stdout.write(p[name] + "\\n"); process.exit(0); }',
      'const path = a[a.indexOf("--path") + 1];',
      'if (a[0] === "ssm" && a[1] === "get-parameters-by-path" && a.includes("--with-decryption")) {',
      '  const Parameters = Object.entries(p).filter(([n]) => n.startsWith(path + "/")).map(([Name, Value]) => ({ Name, Value, Type: "SecureString" }));',
      "  process.stdout.write(JSON.stringify({ Parameters }));",
      "  process.exit(0);",
      "}",
      "process.exit(254);",
    ].join("\n"),
  );
  writeFileSync(
    join(bin, "docker"),
    `#!/bin/sh\nprintf 'argv=%s profiles=%s\\n' "$*" "$COMPOSE_PROFILES" >> "${join(dir, "docker.log")}"\n`,
  );
  chmodSync(join(bin, "aws"), 0o755);
  chmodSync(join(bin, "docker"), 0o755);
  const runDir = onDisk ? join(dir, "run") : mkdtempSync(join(SHM, "selfhost-up-test-"));
  if (!onDisk) made.push(runDir);
  const r = spawnSync("bash", [join(dir, "up.sh"), ...args], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      STUB_PARAMS: join(dir, "params.json"),
      STUB_AWS_LOG: join(dir, "aws.log"),
      SELFHOST_RUN_DIR: runDir,
      ...env,
    },
  });
  const docker = existsSync(join(dir, "docker.log"))
    ? readFileSync(join(dir, "docker.log"), "utf8")
    : "";
  const aws = existsSync(join(dir, "aws.log"))
    ? readFileSync(join(dir, "aws.log"), "utf8").split("\n").filter(Boolean)
    : [];
  return { ...r, dir, runDir, env: readFileSync(join(dir, ".env"), "utf8"), docker, aws };
}

/** The `--region` of every aws call up.sh made (one entry per call). */
const regionsOf = (aws: string[]) =>
  aws.map((call) => {
    const a = call.split(" ");
    return a[a.indexOf("--region") + 1];
  });

/** The secret names the backend declares (encore-resources.json), as up.sh reads them. */
const DECLARED = (
  JSON.parse(read("src/generated/encore-resources.json")) as { secrets: { name: string }[] }
).secrets.map((s) => s.name);

/** SECRET_JSON as up.sh wrote it into the tmpfs env file. */
const secretJson = (runDir: string) => {
  const body = readFileSync(join(runDir, "app-secrets.env"), "utf8");
  return JSON.parse(body.slice("SECRET_JSON=".length)) as Record<string, string>;
};
/** The entries that carry a value (absent declared secrets are ""). */
const valued = (sj: Record<string, string>) =>
  Object.fromEntries(Object.entries(sj).filter(([, v]) => v !== ""));

const stagingParams = (extra: Record<string, string> = {}) => ({
  [`${SECRETS}/CronGatewayKey`]: VALUES.CronGatewayKey,
  [`${SECRETS}/StripeTestSecretKey`]: VALUES.StripeTestSecretKey,
  "/academorix/selfhost/production/secrets/StripeSecretKey": "never-read-other-stage",
  ...extra,
});
const everyValue = Object.values(VALUES);

describe("staging SECRET_JSON loader (as production's academorix-up)", { skip }, () => {
  it("loads every secret under the stage path into SECRET_JSON on tmpfs, tunnel token left out", () => {
    const r = runUp(
      stagingParams({ [`${SECRETS}/CloudflareTunnelToken`]: VALUES.CloudflareTunnelToken }),
      ["app"],
      false,
      { ".env": "APP_SHA=abc\nCRON_GATEWAY_KEY=stale-from-an-older-bring-up\n" },
    );
    assert.equal(r.status, 0, r.stderr);
    const appFile = join(r.runDir, "app-secrets.env");
    const body = readFileSync(appFile, "utf8");
    assert.equal(statSync(appFile).mode & 0o777, 0o600);
    assert.ok(
      body.startsWith("SECRET_JSON=") && body.endsWith("\n") && body.split("\n").length === 2,
    );
    assert.deepEqual(valued(JSON.parse(body.slice("SECRET_JSON=".length))), {
      CronGatewayKey: VALUES.CronGatewayKey,
      StripeTestSecretKey: VALUES.StripeTestSecretKey,
    });
    assert.equal(
      readFileSync(join(r.runDir, "scheduler.env"), "utf8"),
      `CRON_GATEWAY_KEY=${VALUES.CronGatewayKey}\n`,
    );
    assert.match(
      r.stdout,
      /SECRET_JSON refreshed .*\(2 names from \/academorix\/selfhost\/staging\/secrets/,
    );
    for (const v of everyValue) {
      assert.ok(!r.env.includes(v), "no value in .env");
      assert.ok(!`${r.stdout}${r.stderr}${r.docker}`.includes(v), "no value printed or on argv");
    }
    assert.ok(!r.env.includes("CRON_GATEWAY_KEY="), "an old key line leaves .env");
  });

  it('gives every DECLARED secret that SSM does not hold the value "" (absent = off), keeps the rest', () => {
    // SSM cannot store an empty value, so a secret that is off is simply absent there.
    const absent = ["TelegramAssistantBotToken", "UnifonicAppSid", "UaePassClientSecret"];
    for (const n of absent) assert.ok(DECLARED.includes(n), `${n} is declared`);
    const r = runUp(stagingParams(), ["app"]);
    assert.equal(r.status, 0, r.stderr);
    const sj = secretJson(r.runDir);
    for (const n of DECLARED) assert.ok(Object.hasOwn(sj, n), `${n} is in SECRET_JSON`);
    for (const n of absent) assert.equal(sj[n], "", `${n} is "" (off)`);
    assert.equal(sj.StripeTestSecretKey, VALUES.StripeTestSecretKey, "a held value is kept");
    assert.equal(sj.CronGatewayKey, VALUES.CronGatewayKey, "the cron gateway key is kept");
    assert.ok(!Object.hasOwn(sj, "CloudflareTunnelToken"), "the tunnel token stays out");
    const held = ["StripeTestSecretKey", "CronGatewayKey"];
    assert.equal(Object.keys(sj).length, new Set([...DECLARED, ...held]).size);
    const missing = DECLARED.filter((n) => !held.includes(n)).length;
    assert.match(r.stdout, new RegExp(`up: ${missing} declared secret\\(s\\) absent under `));
    assert.ok(r.stdout.includes("TelegramAssistantBotToken"), "names only are printed");
    for (const v of everyValue) assert.ok(!`${r.stdout}${r.stderr}${r.docker}`.includes(v));
  });

  it("stops before compose when the declared secret names cannot be read", () => {
    const r = runUp(stagingParams(), ["app"], false, {}, {}, false);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /cannot read the declared secret names/);
    assert.equal(r.docker, "");
  });

  it("refuses an app.env that holds a SECRET_ line", () => {
    const r = runUp(stagingParams(), ["app"], false, { "app.env": "SECRET_StripeSecretKey=x\n" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /app\.env holds SECRET_ lines/);
    assert.equal(r.docker, "");
  });

  it("stops before compose when no secret or no cron gateway key is readable", () => {
    const none = runUp({}, ["app"]);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /no Encore secret readable/);
    const noKey = runUp({ [`${SECRETS}/StripeTestSecretKey`]: VALUES.StripeTestSecretKey }, [
      "app",
    ]);
    assert.equal(noKey.status, 1);
    assert.match(noKey.stderr, /CronGatewayKey/);
    assert.equal(`${none.docker}${noKey.docker}`, "");
  });
});

describe(
  "staging SSM region: SSM_REGION in .env, GCC only, eu-north-1 only with INTERIM_EU=1",
  { skip },
  () => {
    const ok = (env: string, extraEnv: Record<string, string> = {}) =>
      runUp(stagingParams(), ["app"], false, { ".env": env }, extraEnv);

    it("reads me-central-1 by default and from SSM_REGION, every call in that region", () => {
      for (const [env, want] of [
        ["APP_SHA=abc\n", "me-central-1"],
        ["APP_SHA=abc\nSSM_REGION=\n", "me-central-1"],
        ["APP_SHA=abc\nSSM_REGION=me-central-1\n", "me-central-1"],
        ["SSM_REGION=me-south-1\nSSM_REGION=me-central-1\n", "me-central-1"],
        ["INTERIM_EU=0\nSSM_REGION=me-central-1\n", "me-central-1"],
      ] as const) {
        const r = ok(env);
        assert.equal(r.status, 0, `${env}: ${r.stderr}`);
        assert.ok(r.aws.length >= 4, r.aws.join("\n"));
        assert.deepEqual(new Set(regionsOf(r.aws)), new Set([want]), env);
        assert.doesNotMatch(r.stderr, /WARNING/);
        assert.match(r.stdout, new RegExp(`SECRET_JSON refreshed .*, ${want}\\)`));
      }
    });

    it("reads eu-north-1 with INTERIM_EU=1 (test data only): a warning, every call there, both lines kept in .env", () => {
      for (const env of [
        "APP_SHA=abc\nSSM_REGION=eu-north-1\nINTERIM_EU=1\n",
        "INTERIM_EU='1'\nexport SSM_REGION=\"eu-north-1\"  # the staging box's region\n",
      ]) {
        const r = ok(env);
        assert.equal(r.status, 0, `${env}: ${r.stderr}`);
        assert.deepEqual(new Set(regionsOf(r.aws)), new Set(["eu-north-1"]), env);
        assert.match(r.stderr, /WARNING: SSM region eu-north-1 .*TEST DATA ONLY.*OUTSIDE THE GCC/);
        assert.match(r.docker, /^argv=compose up -d app /m);
        assert.match(r.env, /SSM_REGION=.?eu-north-1/);
        assert.match(r.env, /^INTERIM_EU=/m);
      }
    });

    it("SELFHOST_SSM_REGION in the environment overrides .env for one run, under the same rule", () => {
      const central = ok("SSM_REGION=eu-north-1\n", { SELFHOST_SSM_REGION: "me-central-1" });
      assert.equal(central.status, 0, central.stderr);
      assert.deepEqual(new Set(regionsOf(central.aws)), new Set(["me-central-1"]));
      const south = ok("SSM_REGION=me-central-1\n", { SELFHOST_SSM_REGION: "me-south-1" });
      assert.equal(south.status, 1);
      assert.match(south.stderr, /me-south-1 is refused: it needs a new owner signature/);
      assert.deepEqual(south.aws, []);
      const north = ok("SSM_REGION=eu-north-1\nINTERIM_EU=1\n", {
        SELFHOST_SSM_REGION: "eu-north-1",
      });
      assert.equal(north.status, 0, north.stderr);
      assert.deepEqual(new Set(regionsOf(north.aws)), new Set(["eu-north-1"]));
      const noFlag = ok("APP_SHA=abc\n", { SELFHOST_SSM_REGION: "eu-north-1" });
      assert.equal(noFlag.status, 1);
      assert.deepEqual(noFlag.aws, []);
    });

    it("refuses every other combination before any AWS call or compose", () => {
      for (const [env, why] of [
        ["SSM_REGION=eu-north-1\n", /only with INTERIM_EU=1/],
        ["SSM_REGION=eu-north-1\nINTERIM_EU=0\n", /only with INTERIM_EU=1/],
        ["SSM_REGION=eu-north-1\nINTERIM_EU=true\n", /only with INTERIM_EU=1/],
        ["SSM_REGION=eu-north-1\nINTERIM_EU=\n", /only with INTERIM_EU=1/],
        ["INTERIM_EU=1\n", /is a GCC region \(remove INTERIM_EU/],
        ["SSM_REGION=me-central-1\nINTERIM_EU=1\n", /is a GCC region \(remove INTERIM_EU/],
        ["SSM_REGION=me-south-1\n", /me-south-1 is refused: it needs a new owner signature/],
        ["SSM_REGION=me-south-1\nINTERIM_EU=1\n", /me-south-1 is refused: it needs a new owner/],
        ["SSM_REGION=me-central-1\nSSM_REGION=me-south-1\n", /me-south-1 is refused/],
        ["SSM_REGION=eu-south-1\nINTERIM_EU=1\n", /'eu-south-1' is not a GCC region/],
        ["SSM_REGION=eu-west-3\n", /eu-west-3 is refused: it needs a new owner signature/],
        ["SSM_REGION=eu-west-3\nINTERIM_EU=1\n", /eu-west-3 is refused: it needs a new owner/],
        ["SSM_REGION=eu-west-1\n", /'eu-west-1' is not a GCC region/],
        ["SSM_REGION=us-east-1\n", /'us-east-1' is not a GCC region/],
        ["SSM_REGION=eu north 1\nINTERIM_EU=1\n", /not a GCC region/],
        ["SSM_REGION=eu-north-1;touch x\nINTERIM_EU=1\n", /not a GCC region/],
      ] as const) {
        const r = ok(env);
        assert.equal(r.status, 1, `${env}: ${r.stdout}${r.stderr}`);
        assert.match(r.stderr, why, env);
        assert.deepEqual(r.aws, [], `${env}: no aws call`);
        assert.equal(r.docker, "", `${env}: no compose`);
        assert.ok(!existsSync(join(r.runDir, "app-secrets.env")), env);
        assert.ok(!existsSync(join(r.dir, "x")), "the .env line is never run");
      }
    });

    it("compose passes the staging box's region to the app; the example documents it empty (wave h4)", () => {
      const example = read("compose.env.example");
      assert.match(example, /^ACADEMORIX_SELFHOST_REGION=$/m);
      assert.match(example, /EU \(Sweden\), staging/);
      assert.match(example, /staging-selfhost alone/);
      const compose = read("docker-compose.yml");
      const app = compose.slice(compose.indexOf("\n  app:\n"), compose.indexOf("\n  scheduler:\n"));
      assert.match(app, /^ {6}ACADEMORIX_SELFHOST_REGION: \$\{ACADEMORIX_SELFHOST_REGION:-\}$/m);
      assert.equal(
        compose.match(/^ *ACADEMORIX_SELFHOST_REGION:/gm)?.length,
        1,
        "the app service only",
      );
    });

    it("compose.env.example documents SSM_REGION (default me-central-1) and INTERIM_EU, both empty", () => {
      const example = read("compose.env.example");
      assert.match(example, /^SSM_REGION=$/m);
      assert.match(example, /^INTERIM_EU=$/m);
      assert.match(example, /me-central-1/);
      assert.match(example, /eu-north-1/);
    });
  },
);

describe("gen-infra-config: secrets as SECRET_JSON, app.env.example names only", () => {
  it("makes the infra config read every secret from SECRET_JSON", () => {
    const meta = { databases: [], cacheClusters: [], topics: [], buckets: [], secrets: ["A", "B"] };
    const cfg = gen.buildInfraConfig(meta, gen.parseArgs([]), "app-id");
    assert.equal(gen.SECRETS_ENV, "SECRET_JSON");
    assert.deepEqual(cfg.secrets, { $env: "SECRET_JSON" });
  });

  it("lists the names as comments, never as NAME= entries", () => {
    const text = gen.appEnvExample({ secrets: ["StripeSecretKey", "CronGatewayKey"] });
    for (const l of text.split("\n")) assert.ok(l === "" || l.startsWith("#"), l);
    assert.ok(text.includes("#   StripeSecretKey"));
    assert.ok(!/SECRET_[A-Za-z]+=/.test(text));
  });

  it("the committed app.env.example is the generator's (no NAME= line)", () => {
    const committed = read("app.env.example");
    for (const l of committed.split("\n")) assert.ok(l === "" || l.startsWith("#"), l);
  });
});

describe("staging tunnel: token mode, tmpfs file only", { skip }, () => {
  it("writes the tunnel token to a 0400 tmpfs file and turns the tunnel profile on", () => {
    const r = runUp(
      stagingParams({
        "/academorix/selfhost/staging/secrets/CloudflareTunnelToken": VALUES.CloudflareTunnelToken,
      }),
      ["app"],
    );
    assert.equal(r.status, 0, r.stderr);
    const token = join(r.runDir, "tunnel/token");
    assert.equal(readFileSync(token, "utf8"), VALUES.CloudflareTunnelToken);
    assert.equal(statSync(token).mode & 0o777, 0o400);
    assert.equal(statSync(r.runDir).mode & 0o777, 0o700);
    assert.ok(!r.env.includes(VALUES.CloudflareTunnelToken), "never in .env");
    assert.ok(!`${r.stdout}${r.stderr}${r.docker}`.includes(VALUES.CloudflareTunnelToken));
    assert.match(r.docker, /^argv=compose up -d app profiles=tunnel$/m);
    assert.match(r.env, new RegExp(`^SELFHOST_RUN_DIR=${r.runDir}$`, "m"));
    assert.match(r.env, /^SELFHOST_UID=\d+$/m);
  });

  it("leaves the tunnel off, and no token file, while the token is unset", () => {
    const r = runUp(stagingParams(), ["app"]);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!existsSync(join(r.runDir, "tunnel/token")));
    assert.match(r.stdout, /up: tunnel off/);
    assert.match(r.docker, /^argv=compose up -d app profiles=$/m);
  });

  it("refuses a run folder that is not on tmpfs, before writing any token", () => {
    const r = runUp(
      stagingParams({
        "/academorix/selfhost/staging/secrets/CloudflareTunnelToken": VALUES.CloudflareTunnelToken,
      }),
      ["app"],
      true,
    );
    assert.equal(r.status, 1);
    assert.match(r.stderr, /is not on tmpfs/);
    assert.ok(!existsSync(join(r.runDir, "tunnel/token")));
    assert.equal(r.docker, "");
  });
});

describe("staging compose: cloudflared reads --token-file, nothing else", () => {
  const compose = read("docker-compose.yml");
  const start = compose.indexOf("\n  cloudflared:\n");
  const rest = compose.slice(start + 1);
  const block = rest.slice(0, rest.slice(1).search(/\n {2}[a-z-]+:\n|\nvolumes:/) + 1);

  it("runs token mode from the tmpfs folder, read-only, as the host user", () => {
    assert.ok(block.includes('"--token-file", "/run/tunnel/token"'));
    assert.ok(block.includes("source: ${SELFHOST_RUN_DIR:-/dev/shm/academorix-selfhost}/tunnel"));
    assert.match(block, /^ {4}read_only: true$/m);
    assert.match(block, /^ {4}user: "\$\{SELFHOST_UID:-65532\}"$/m);
    assert.match(block, /cloudflared:[0-9.]+@sha256:[0-9a-f]{64}/);
  });

  it("has no credentials file, local tunnel config, token variable or env file", () => {
    for (const gone of ["credentials.json", "tunnel.yml", "--config", "TUNNEL_TOKEN", "env_file"])
      assert.ok(!block.includes(gone), gone);
    assert.ok(!existsSync(fileURLToPath(new URL("cloudflare/tunnel.yml", ROOT))));
  });

  it("keeps the /internal/cron/* 404 rule FIRST in the staging ingress", () => {
    const ingress = JSON.parse(read("cloudflare/tunnel-ingress.staging.json")) as {
      config: { ingress: { path?: string; service: string }[] };
    };
    const first = ingress.config.ingress[0];
    assert.equal(first?.service, "http_status:404");
    assert.equal(first?.path, "(?i)^/+internal/+cron(/|$)");
    assert.equal(ingress.config.ingress.at(-1)?.service, "http_status:404");
  });
});

describe("staging logs to Better Stack: token in a tmpfs file, by NAME", { skip }, () => {
  it("writes the source token to a 0400 tmpfs file, the URL to .env, and turns the logs profile on", () => {
    const r = runUp(stagingParams(LOGS), ["app"]);
    assert.equal(r.status, 0, r.stderr);
    const token = join(r.runDir, "logs/token");
    assert.equal(readFileSync(token, "utf8"), VALUES.BetterStackLogsToken);
    assert.equal(statSync(token).mode & 0o777, 0o400);
    assert.match(r.env, /^BETTERSTACK_LOGS_ENDPOINT=https:\/\/in\.logs\.example\.invalid$/m);
    assert.match(r.env, /^DOCKER_GID=\d+$/m);
    assert.ok(!r.env.includes(VALUES.BetterStackLogsToken));
    assert.ok(!`${r.stdout}${r.stderr}${r.docker}`.includes(VALUES.BetterStackLogsToken));
    assert.match(r.docker, /^argv=compose up -d app profiles=logs$/m);
  });

  it("stays off without the token or with a non-https URL, and the stack still starts", () => {
    const noToken = runUp(
      stagingParams({
        "/academorix/selfhost/staging/betterstack/logs-endpoint": "https://x.invalid",
      }),
      ["app"],
    );
    const badUrl = runUp(
      stagingParams({
        ...LOGS,
        "/academorix/selfhost/staging/betterstack/logs-endpoint": "http://x",
      }),
      ["app"],
    );
    for (const r of [noToken, badUrl]) {
      assert.equal(r.status, 0, r.stderr);
      assert.ok(!existsSync(join(r.runDir, "logs/token")));
      assert.match(r.stdout, /up: logs to Better Stack off/);
      assert.match(r.env, /^BETTERSTACK_LOGS_ENDPOINT=$/m);
      assert.match(r.docker, /^argv=compose up -d app profiles=$/m);
    }
  });
});
