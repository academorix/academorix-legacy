import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  applyPlan,
  assess,
  formatLine,
  unmanaged,
} from "../../src/core/scripts/secrets/doctor.script.mjs";
import {
  HERE,
  MANIFEST_PATH,
  coverage,
  generate,
  groupedPlan,
  plan,
  readManifest,
  repoRoot,
  scan,
  serialize,
  validate,
} from "../../src/core/scripts/secrets/manifest.script.mjs";
import {
  encoreHas,
  infisicalProject,
  listAws,
  listSsm,
  listGithub,
  listInfisical,
  listWorker,
  parseEasList,
  parseSecretList,
  projectIdVariable,
  runCommand,
} from "../../src/core/scripts/secrets/targets.script.mjs";

const FAKE = "fake-value-for-tests-only";

// ---- the real manifest: every secret the code, the workflows and the AWS script use has a row ----

test("manifest.yaml is valid and covers every secret('…'), Worker binding, workflow secret and AWS entry", async () => {
  const root = repoRoot();
  const m = await readManifest();
  assert.deepEqual(validate(m), []);
  assert.deepEqual(coverage(m, scan(root)), []);
});

test("manifest.yaml is exactly what manifest.mjs --write makes", async () => {
  const m = await readManifest();
  const { manifest, added, removed } = generate(m, scan(repoRoot()).declared);
  assert.deepEqual({ added, removed }, { added: [], removed: [] });
  assert.equal(serialize(manifest), readFileSync(MANIFEST_PATH, "utf8"));
});

// ---- the box deploy identity's folder is in its own Infisical project (ACA-2851 r6) ----

const BOX_PROJECT = "academorix-box-deploy";
const BOX_NAMES = ["ENCORE_CLIENT_ID", "ENCORE_CLIENT_SECRET", "DEPLOY_GUARD_TOKEN"];

test("every box1-deploy row is a runtime row on /box/deploy in the project academorix-box-deploy, for staging and prod", async () => {
  const m = await readManifest();
  const boxRows = m.secrets.flatMap((r) =>
    r.to
      .filter((d) => d.at === "box1-deploy")
      .map((d) => [r.name, d.env, d.target, d.path, d.project]),
  );
  assert.deepEqual(
    boxRows.map(([name, env]) => `${name} ${env}`).sort(),
    BOX_NAMES.flatMap((n) => [`${n} prod`, `${n} staging`]).sort(),
  );
  for (const [, , target, path, project] of boxRows) {
    assert.deepEqual([target, path, project], ["runtime", "/box/deploy", BOX_PROJECT]);
  }
  // The plan carries the project, so the doctor asks it.
  for (const env of ["staging", "prod"]) {
    assert.deepEqual(
      plan(m, { env, targets: ["runtime"] })
        .filter((p) => p.at === "box1-deploy")
        .map((p) => [p.name, p.path, p.project])
        .sort(),
      BOX_NAMES.map((n) => [n, "/box/deploy", BOX_PROJECT]).sort(),
    );
  }
});

test("DEPLOY_GUARD_TOKEN has runtime box1-deploy rows for staging and prod, and its github rows stay on /ci in the default project", async () => {
  const m = await readManifest();
  const row = m.secrets.find((r) => r.name === "DEPLOY_GUARD_TOKEN");
  assert.ok(row);
  assert.equal(row.infisical, "/ci");
  for (const env of ["staging", "prod"]) {
    const runtime = row.to.filter((d) => d.target === "runtime" && d.env === env);
    assert.deepEqual(
      runtime.map((d) => [d.at, d.path, d.project]),
      [["box1-deploy", "/box/deploy", BOX_PROJECT]],
    );
  }
  const github = row.to.filter((d) => d.target === "github");
  assert.equal(github.length, 3);
  assert.ok(github.every((d) => d.project === undefined && d.path === undefined));
  // The two Encore client names keep their github rows on /ci in the default project too.
  for (const name of ["ENCORE_CLIENT_ID", "ENCORE_CLIENT_SECRET"]) {
    const r = m.secrets.find((x) => x.name === name);
    assert.equal(r.infisical, "/ci");
    assert.ok(r.to.filter((d) => d.target === "github").every((d) => d.project === undefined));
  }
});

test("only a runtime row may name an Infisical project, and the name is a plain slug", () => {
  const m = base();
  m.secrets[0].to.push({ target: "github", env: "staging", at: "repo", project: BOX_PROJECT });
  m.secrets[1].to.push({
    target: "runtime",
    env: "staging",
    at: "box1-deploy",
    project: "Bad Slug",
  });
  const errors = validate(m);
  assert.ok(errors.some((e) => e.includes("project is only for runtime rows")));
  assert.ok(errors.some((e) => e.includes("project must be an Infisical project slug")));
  const ok = base();
  ok.secrets[0].to.push({
    target: "runtime",
    env: "staging",
    at: "box1-deploy",
    project: BOX_PROJECT,
  });
  assert.deepEqual(validate(ok), []);
});

test("a named project is looked up by its id variable or its slug, never by the default project's id, slug or file", () => {
  assert.equal(projectIdVariable(BOX_PROJECT), "INFISICAL_PROJECT_ID_ACADEMORIX_BOX_DEPLOY");
  const defaults = {
    INFISICAL_PROJECT_ID: "fake-default-id",
    INFISICAL_PROJECT_SLUG: "fake-default-slug",
  };
  assert.deepEqual(infisicalProject("/nonexistent", defaults, BOX_PROJECT), {
    workspaceSlug: BOX_PROJECT,
  });
  assert.deepEqual(
    infisicalProject(
      "/nonexistent",
      { ...defaults, INFISICAL_PROJECT_ID_ACADEMORIX_BOX_DEPLOY: "fake-box-id" },
      BOX_PROJECT,
    ),
    { workspaceId: "fake-box-id" },
  );
  // Without a name nothing changes: the default project's id.
  assert.deepEqual(infisicalProject("/nonexistent", defaults), { workspaceId: "fake-default-id" });
});

// ---- generation and coverage on a small fake manifest ----

const base = () => ({
  version: 1,
  environments: {
    dev: { infisical: "dev" },
    staging: { infisical: "staging" },
    prod: { infisical: "prod" },
  },
  encore: {
    infisical: "/services/backend",
    destinations: [
      { env: "staging", at: "env:staging-gcp" },
      { env: "prod", at: "env:production-gcp" },
    ],
    env_types: { "staging-gcp": "development" },
  },
  github_repo: "example/repo",
  ignore: { github: ["GITHUB_TOKEN"] },
  secrets: [
    {
      name: "EdgeProof",
      infisical: "/services/backend",
      to: [{ target: "worker", env: "staging", at: "academorix-web-staging", as: "EDGE_PROOF" }],
    },
    {
      name: "Gone",
      infisical: "/services/backend",
      to: [{ target: "encore", env: "prod", at: "env:production-gcp" }],
    },
  ],
});

test("generate adds Encore rows for new secret('…') names, keeps other destinations, drops undeclared ones", () => {
  const { manifest, added, removed } = generate(base(), new Set(["EdgeProof", "NewKey"]));
  assert.deepEqual(added, ["NewKey"]);
  assert.deepEqual(removed, ["Gone"]);
  const edge = manifest.secrets.find((r) => r.name === "EdgeProof");
  assert.deepEqual(
    edge.to.map((d) => `${d.target} ${d.env} ${d.at}`),
    [
      "encore staging env:staging-gcp",
      "encore prod env:production-gcp",
      "worker staging academorix-web-staging",
    ],
  );
  assert.equal(
    manifest.secrets.some((r) => r.name === "Gone"),
    false,
  );
});

// ---- the AWS UAE environments and the Plan B self-host SecureStrings (ACA-3137, FIG-88) ----

const withSelfhost = () => {
  const m = base();
  m.encore.destinations.push(
    { env: "staging", at: "env:staging-aws" },
    { env: "prod", at: "env:production-aws" },
  );
  m.selfhost = {
    region: "me-central-1",
    destinations: [
      { env: "staging", at: "/academorix/selfhost/staging/secrets" },
      { env: "prod", at: "/academorix/selfhost/production/secrets" },
    ],
  };
  return m;
};

test("generate gives every declared secret an Encore row per environment (gcp and aws) and an ssm row per stage", () => {
  const { manifest } = generate(withSelfhost(), new Set(["EdgeProof", "NewKey"]));
  assert.deepEqual(validate(manifest), []);
  for (const name of ["EdgeProof", "NewKey"]) {
    const row = manifest.secrets.find((r) => r.name === name);
    assert.deepEqual(
      row.to
        .filter((d) => d.target === "encore" || d.target === "ssm")
        .map((d) => `${d.target} ${d.env} ${d.at}`),
      [
        "encore staging env:staging-aws",
        "encore staging env:staging-gcp",
        "encore prod env:production-aws",
        "encore prod env:production-gcp",
        `ssm staging /academorix/selfhost/staging/secrets/${name}`,
        `ssm prod /academorix/selfhost/production/secrets/${name}`,
      ],
    );
    assert.ok(row.to.filter((d) => d.target === "ssm").every((d) => d.region === "me-central-1"));
  }
  // a second pass changes nothing, and an undeclared name loses its generated rows (ssm too)
  const again = generate(manifest, new Set(["EdgeProof", "NewKey"]));
  assert.deepEqual({ added: again.added, removed: again.removed }, { added: [], removed: [] });
  assert.equal(JSON.stringify(again.manifest), JSON.stringify(manifest));
  const dropped = generate(manifest, new Set(["EdgeProof"])).manifest;
  assert.equal(
    dropped.secrets.some((r) => r.name === "NewKey"),
    false,
  );
});

test("coverage names a declared secret that lacks its aws Encore row or its ssm row", () => {
  const m = generate(withSelfhost(), new Set(["EdgeProof"])).manifest;
  const none = { bindings: [], workflow: new Map(), aws: [] };
  assert.deepEqual(coverage(m, { declared: new Set(["EdgeProof"]), ...none }), []);
  const row = m.secrets.find((r) => r.name === "EdgeProof");
  row.to = row.to.filter((d) => d.at !== "env:production-aws" && d.target !== "ssm");
  assert.deepEqual(coverage(m, { declared: new Set(["EdgeProof"]), ...none }), [
    `secret("EdgeProof") has no encore prod row for env:production-aws (run manifest.mjs --write)`,
    `secret("EdgeProof") has no ssm staging row for /academorix/selfhost/staging/secrets/EdgeProof (run manifest.mjs --write)`,
    `secret("EdgeProof") has no ssm prod row for /academorix/selfhost/production/secrets/EdgeProof (run manifest.mjs --write)`,
  ]);
});

test("validate holds an ssm row to the self-host path of its own stage, with a region, and the selfhost block to the same", () => {
  const m = generate(withSelfhost(), new Set(["EdgeProof"])).manifest;
  assert.deepEqual(validate(m), []);
  const row = m.secrets.find((r) => r.name === "EdgeProof");
  const ssm = row.to.filter((d) => d.target === "ssm");
  ssm[0].region = undefined;
  ssm[1].at = "/academorix/selfhost/staging/secrets/EdgeProof"; // a staging path on a prod row
  row.to.push({
    target: "ssm",
    env: "staging",
    at: "/elsewhere/EdgeProof",
    region: "me-central-1",
  });
  m.selfhost.destinations[0].at = "/academorix/selfhost/production/secrets"; // the wrong stage for staging
  const errors = validate(m);
  assert.ok(errors.some((e) => e.includes("ssm needs a region")));
  assert.ok(errors.some((e) => e.includes("ssm stage staging does not belong to env prod")));
  assert.ok(
    errors.some((e) =>
      e.includes("ssm at must be /academorix/selfhost/<staging|production>/secrets/<Name>"),
    ),
  );
  assert.ok(errors.some((e) => e.includes("selfhost destination staging")));
});

test("the real manifest: every declared secret has staging-aws / production-aws Encore rows and self-host SSM rows, names only", async () => {
  const m = await readManifest();
  const declared = [...scan(repoRoot()).declared.keys()].sort();
  assert.ok(declared.length > 0);
  const envTypes = m.encore.env_types;
  assert.equal(envTypes["staging-aws"], "development");
  assert.equal(envTypes["production-aws"], "production");
  // Google Cloud is retired (owner, 1 Dec: no GCP rolls; ACA-3083): the real manifest names AWS only.
  assert.deepEqual(Object.keys(envTypes).sort(), ["production-aws", "staging-aws"]);
  assert.deepEqual(
    m.encore.destinations
      .map((d) => d.at)
      .filter((at) => at.startsWith("env:"))
      .sort(),
    ["env:production-aws", "env:staging-aws"],
  );
  assert.equal(m.selfhost.region, "me-central-1");
  for (const name of declared) {
    const to = m.secrets.find((r) => r.name === name).to;
    const at = (target, env) =>
      to
        .filter((d) => d.target === target && d.env === env)
        .map((d) => d.at)
        .sort();
    assert.deepEqual(at("encore", "staging"), ["env:staging-aws"], name);
    assert.deepEqual(at("encore", "prod"), ["env:production-aws"], name);
    assert.deepEqual(at("ssm", "staging"), [`/academorix/selfhost/staging/secrets/${name}`], name);
    assert.deepEqual(at("ssm", "prod"), [`/academorix/selfhost/production/secrets/${name}`], name);
  }
  // sync's plan for one environment lists each path once, and the folder of the stage only
  const staging = plan(m, { env: "staging", targets: ["ssm"] });
  assert.equal(staging.length, declared.length);
  assert.ok(
    staging.every(
      (p) =>
        p.at.startsWith("/academorix/selfhost/staging/secrets/") && p.region === "me-central-1",
    ),
  );
});

test("ssm listings read metadata only (describe-parameters on the folder) and key names by their full path", () => {
  let args;
  const ok = listSsm({
    path: "/academorix/selfhost/staging/secrets",
    region: "me-central-1",
    run: (_c, a) => {
      args = a;
      return {
        ok: true,
        stdout: `[{"n":"/academorix/selfhost/staging/secrets/A","t":1790000000.5},{"n":"/academorix/selfhost/staging/secrets/B","t":null}]`,
      };
    },
  });
  assert.deepEqual(
    [...ok.names.keys()],
    ["/academorix/selfhost/staging/secrets/A", "/academorix/selfhost/staging/secrets/B"],
  );
  assert.equal(ok.names.get("/academorix/selfhost/staging/secrets/B"), null);
  assert.ok(args.includes("describe-parameters"));
  assert.equal(
    args.some((a) => /get-parameter|with-decryption/.test(a)),
    false,
  );
  const bad = listSsm({
    path: "/p",
    region: "r",
    run: () => ({ ok: false, error: "AccessDenied" }),
  });
  assert.deepEqual(bad, { ok: false, reason: "AccessDenied" });
});

test("coverage names every secret('…'), Worker binding, workflow secret and AWS entry without a row", () => {
  const m = generate(base(), new Set(["EdgeProof"])).manifest;
  const problems = coverage(m, {
    declared: new Set(["EdgeProof", "Unlisted"]),
    bindings: [
      {
        app: "web",
        dir: "apps/academorix/landing",
        name: "EDGE_PROOF",
        file: "apps/academorix/landing/a.ts",
      },
      { app: "sites", dir: "apps/sites/sites", name: "SITES_TOKEN", file: "apps/sites/sites/b.ts" },
    ],
    workflow: new Map([
      ["GITHUB_TOKEN", new Set(["ci.yml"])],
      ["DEPLOY_TOKEN", new Set(["deploy.yml"])],
    ]),
    aws: [{ name: "TUNNEL", region: "me-central-1", id: "academorix/x" }],
  });
  assert.deepEqual(problems, [
    `secret("Unlisted") has no encore staging row for env:staging-gcp (run manifest.mjs --write)`,
    `secret("Unlisted") has no encore prod row for env:production-gcp (run manifest.mjs --write)`,
    "Worker binding SITES_TOKEN (apps/sites/sites, apps/sites/sites/b.ts) has no worker row",
    "GitHub secret DEPLOY_TOKEN (deploy.yml) has no github row",
    "sync-secrets.sh entry TUNNEL|me-central-1|academorix/x has no aws row",
  ]);
});

test("validate refuses a destination written from two environments, and unknown targets", () => {
  const m = base();
  m.secrets[0].to.push({
    target: "worker",
    env: "prod",
    at: "academorix-web-staging",
    as: "EDGE_PROOF",
  });
  m.secrets[1].to.push({ target: "vault", env: "prod", at: "x" });
  const errors = validate(m);
  assert.ok(errors.some((e) => e.includes("is written from both staging and prod")));
  assert.ok(errors.some((e) => e.includes("target must be one of")));
});

test("plan lists one environment's destinations with the Infisical environment and the name there", () => {
  const m = generate(base(), new Set(["EdgeProof"])).manifest;
  assert.deepEqual(
    plan(m, { env: "staging", targets: ["worker"] }).map((p) => [
      p.target,
      p.at,
      p.infisicalEnv,
      p.path,
      p.name,
      p.as,
    ]),
    [
      [
        "worker",
        "academorix-web-staging",
        "staging",
        "/services/backend",
        "EdgeProof",
        "EDGE_PROOF",
      ],
    ],
  );
  assert.equal(plan(m, { env: "staging", only: ["Nope"] }).length, 0);
});

test("the grouped plan gives sync.sh one line per call, with the Worker binding and an empty region kept", () => {
  const m = generate(base(), new Set(["EdgeProof"])).manifest;
  m.secrets.push({
    name: "Other",
    infisical: "/services/backend",
    to: [{ target: "worker", env: "staging", at: "academorix-web-staging" }],
  });
  assert.deepEqual(groupedPlan(plan(m, { env: "staging" })), [
    "encore|env:staging-gcp|staging|/services/backend||0|EdgeProof|",
    "worker|academorix-web-staging|staging|/services/backend||0|EdgeProof:EDGE_PROOF Other|",
  ]);
  // The last field names the optional rows, by their Infisical name.
  m.secrets.at(-1).optional = true;
  assert.equal(
    groupedPlan(plan(m, { env: "staging", targets: ["worker"] }))[0],
    "worker|academorix-web-staging|staging|/services/backend||0|EdgeProof:EDGE_PROOF Other|Other",
  );
});

test("--apply leaves out an optional row Infisical shows unset, and keeps it when the folder is unreadable", () => {
  const dests = [
    { name: "Set", path: "/ci", optional: true },
    { name: "Unset", path: "/ci", optional: true },
    { name: "Required", path: "/ci", optional: false },
    { name: "Unread", path: "/apps/web", optional: true },
  ];
  const infisical = new Map([
    ["/ci", { ok: true, names: new Map([["Set", null]]) }],
    ["/apps/web", { ok: false, reason: "no access" }],
  ]);
  const { keep, unset } = applyPlan(dests, infisical);
  assert.deepEqual(
    keep.map((d) => d.name),
    ["Set", "Required", "Unread"],
  );
  assert.deepEqual(
    unset.map((d) => d.name),
    ["Unset"],
  );
});

test("the scripts the owner runs on a Mac use nothing newer than bash 3.2", () => {
  const scripts = [
    "sync.sh",
    "lib.sh",
    "sync-to-encore.sh",
    "sync-to-selfhost-ssm.sh",
    "sync-to-worker.sh",
    "sync-to-eas.sh",
    "sync-to-github.sh",
    "sync-edge-secret.sh",
    "check-secrets.sh",
  ];
  for (const f of scripts) {
    const text = readFileSync(join(HERE, f), "utf8");
    assert.doesNotMatch(
      text,
      /declare -A|local -A|mapfile|readarray|\$\{[A-Za-z_]+(,,|\^\^)|\[\[ -v |coproc/,
      f,
    );
  }
});

test("validate holds what reaches a script to a plain shape", () => {
  const m = base();
  m.secrets[0].to[0].min_length = "a[$(id)]";
  m.secrets[0].to[0].as = "EDGE PROOF";
  m.secrets[0].to.push({
    target: "aws",
    env: "prod",
    at: "academorix/x;rm",
    region: "eu west",
    path: "/ci;x",
  });
  m.github_repo = "example/repo --env x";
  const errors = validate(m).join("\n");
  for (const want of [
    "github_repo must be",
    "min_length must be a whole number",
    "as must be",
    "region must be",
    "path must be",
    "at holds characters",
  ])
    assert.ok(errors.includes(want), want);
});

test("the doctor's listers do not inherit the Infisical token", () => {
  const before = process.env.INFISICAL_TOKEN;
  process.env.INFISICAL_TOKEN = FAKE;
  try {
    const show = ["-e", "process.stdout.write(process.env.INFISICAL_TOKEN ?? 'none')"];
    assert.equal(runCommand(process.execPath, show).stdout, "none");
  } finally {
    if (before === undefined) delete process.env.INFISICAL_TOKEN;
    else process.env.INFISICAL_TOKEN = before;
  }
});

// ---- listers: names only, values never kept ----

test("Infisical over the API asks with viewSecretValue=false and keeps names and times only", async () => {
  let asked = "";
  const fetchImpl = async (url) => {
    asked = url;
    return {
      ok: true,
      json: async () => ({
        secrets: [{ secretKey: "A", secretValue: FAKE, updatedAt: "2026-11-20T10:00:00.000Z" }],
      }),
    };
  };
  const l = await listInfisical({
    project: { workspaceId: "p1" },
    env: "staging",
    path: "/ci",
    token: "t",
    fetchImpl,
  });
  assert.match(asked, /viewSecretValue=false/);
  assert.match(asked, /secretPath=%2Fci/);
  assert.deepEqual([...l.names], [["A", "2026-11-20T10:00:00.000Z"]]);
  assert.equal(JSON.stringify([...l.names]).includes(FAKE), false);
});

test("Infisical errors come back as the server's message, not as missing", async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 404,
    json: async () => ({ message: "Folder with path '/ci' was not found." }),
  });
  const l = await listInfisical({
    project: { workspaceId: "p1" },
    env: "dev",
    path: "/ci",
    token: "t",
    fetchImpl,
  });
  assert.deepEqual(l, { ok: false, reason: "Folder with path '/ci' was not found." });
});

test("Infisical over the CLI names the project and drops the values", async () => {
  let args = [];
  const run = (_cmd, a) => {
    args = a;
    return { ok: true, stdout: JSON.stringify([{ secretKey: "A", secretValue: FAKE }]) };
  };
  const l = await listInfisical({
    project: { workspaceId: "p1" },
    env: "prod",
    path: "/infra",
    run,
  });
  assert.ok(args.includes("--projectId=p1"));
  assert.deepEqual([...l.names.keys()], ["A"]);
});

test("worker, github, aws and eas listings keep names (and times where shown)", () => {
  const w = listWorker({
    root: "/r",
    worker: "academorix-web",
    wrangler: "wrangler",
    run: () => ({ ok: true, stdout: `[{"name":"X","type":"secret_text"}]` }),
  });
  assert.deepEqual([...w.names.keys()], ["X"]);
  const g = listGithub({
    repo: "o/r",
    at: "env:staging",
    run: (_c, a) => ({
      ok: a.includes("staging"),
      stdout: `[{"name":"T","updatedAt":"2026-11-01T00:00:00Z"}]`,
    }),
  });
  assert.deepEqual([...g.names], [["T", "2026-11-01T00:00:00Z"]]);
  const gone = listAws({
    id: "academorix/x",
    region: "eu-west-1",
    run: () => ({ ok: false, error: "An error occurred (ResourceNotFoundException)" }),
  });
  assert.deepEqual(gone, { ok: true, names: new Map() });
  assert.deepEqual(
    [...parseEasList(`HEROUI_AUTH_TOKEN=*****\nEXPO_PUBLIC_APP_ENV=${FAKE}\nnot a line`).keys()],
    ["HEROUI_AUTH_TOKEN", "EXPO_PUBLIC_APP_ENV"],
  );
});

test("an Encore destination counts its environment override or its environment type", () => {
  const table = parseSecretList(`
Secret Key   Production  Development  Local  Preview  Specific Envs
A            ✓           ✗            ✗      ✗
B            ✗           ✓            ✓      ✓
C            ✗           ✗            ✗      ✗        staging-gcp
`);
  const types = { "staging-gcp": "development", "production-gcp": "production" };
  assert.equal(encoreHas(table.get("A"), "env:production-gcp", types), true);
  assert.equal(encoreHas(table.get("A"), "env:staging-gcp", types), false);
  assert.equal(encoreHas(table.get("C"), "env:staging-gcp", types), true);
  assert.equal(encoreHas(table.get("B"), "type:local,dev,pr", types), true);
  assert.equal(encoreHas(table.get("A"), "type:local,dev,pr", types), false);
});

// ---- assessment: the doctor's and the dry run's words ----

test("assess tells missing, stale, unchanged, not checked and Infisical errors apart", () => {
  const d = (name, target, at, extra = {}) => ({
    name,
    target,
    at,
    as: name,
    region: "",
    path: "/ci",
    infisicalEnv: "staging",
    minLength: 0,
    optional: false,
    ...extra,
  });
  const infisical = new Map([
    [
      "/ci",
      {
        ok: true,
        names: new Map([
          ["NEW", "2026-11-25T10:00:00Z"],
          ["OLD", "2026-11-01T10:00:00Z"],
          ["GONE", null],
          ["W", null],
        ]),
      },
    ],
    ["/err", { ok: false, reason: "no access" }],
  ]);
  const listings = new Map([
    [
      "github env:staging",
      {
        ok: true,
        names: new Map([
          ["NEW", "2026-11-20T00:00:00Z"],
          ["OLD", "2026-11-02T00:00:00Z"],
          ["STRAY", null],
        ]),
      },
    ],
    ["worker academorix-web-staging", { ok: false, reason: "wrangler not found" }],
  ]);
  const results = assess(
    [
      d("NEW", "github", "env:staging"),
      d("OLD", "github", "env:staging"),
      d("GONE", "github", "env:staging"),
      d("ABSENT", "github", "env:staging"),
      d("ABSENT_OK", "github", "env:staging", { optional: true }),
      d("W", "worker", "academorix-web-staging"),
      d("X", "github", "env:staging", { path: "/err" }),
    ],
    { infisical, listings },
  );
  assert.deepEqual(
    results.map((r) => [r.name, r.kind, r.gap]),
    [
      ["NEW", "stale", true],
      ["OLD", "ok", false],
      ["GONE", "missing", true],
      ["ABSENT", "missing-infisical", true],
      ["ABSENT_OK", "optional-unset", false],
      ["W", "not-checked", false],
      ["X", "infisical-error", true],
    ],
  );
  assert.match(formatLine(results[1], "sync"), /^unchanged\s+OLD\s+-> github env:staging/);
  assert.match(formatLine(results[0], "sync"), /^would set\s+NEW/);
  assert.match(formatLine(results[3], "sync"), /^missing in Infisical\s+ABSENT/);
  assert.match(formatLine(results[0]), /^STALE\s+NEW/);

  // --strict: a destination that could not be asked is a gap.
  const strict = assess([d("W", "worker", "academorix-web-staging")], {
    infisical,
    listings,
    strict: true,
  });
  assert.deepEqual([strict[0].kind, strict[0].gap], ["not-checked", true]);

  const m = {
    secrets: [
      { name: "NEW", to: [{ target: "github", at: "env:staging" }] },
      { name: "OLD", to: [{ target: "github", at: "env:staging" }] },
    ],
  };
  assert.deepEqual(unmanaged(m, listings), ["github env:staging: STRAY"]);
});
