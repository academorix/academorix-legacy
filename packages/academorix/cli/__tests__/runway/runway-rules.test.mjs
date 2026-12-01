#!/usr/bin/env node
/* Tests for packages/academorix/cli/src/core/runway/src/functions/rules.function.mjs and the version 2 side of check-runway.mjs (node:test, temp-directory
   fixture trees). One passing version 2 tree, then one failing case per rule. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";

import {
  normalizeUnit,
  runCheck,
  secretLooking,
} from "../../src/core/scripts/check/check-runway.script.mjs";
import {
  loadRoot,
  loadSchema,
  loadUnits,
  validate,
} from "../../src/core/runway/functions/runway-lib.function.mjs";
import {
  moduleSpecifiers,
  runRules,
  withoutImageDigests,
} from "../../src/core/runway/src/functions/rules.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-runway.script.mjs");

const KS = "111111111111";
const FIGENTRA = "222222222222";
const DIGEST = `sha256:${"a".repeat(64)}`;
const OTHER_DIGEST = `sha256:${"b".repeat(64)}`;

const write = (dir, files) => {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
};

/** The model of a passing version 2 tree: root file plus three units (Worker, Encore group, CDK app). */
const model = () => ({
  root: {
    version: 2,
    project: "x",
    accounts: {
      ks: { provider: "aws", id: KS, purpose: "staging and production", status: "confirmed" },
      figentra: { provider: "aws", id: FIGENTRA, purpose: "build and test", status: "confirmed" },
      cloudflare: {
        provider: "cloudflare",
        "id-from": "CLOUDFLARE_ACCOUNT_ID",
        purpose: "workers",
      },
      "encore-cloud": { provider: "encore", purpose: "Encore Cloud environments" },
    },
    environments: {
      ci: { aws: ["figentra"], approval: "none" },
      dev: { aws: ["figentra"], approval: "none" },
      preview: { aws: ["figentra"], approval: "none" },
      demo: { aws: ["figentra"], approval: "none" },
      staging: { aws: ["ks"], approval: "none" },
      production: { aws: ["ks"], approval: "approve-production" },
    },
    regions: {
      default: "me-central-1",
      data: { personal: ["me-central-1"], special: ["me-central-1"], none: ["any"] },
      exceptions: [
        {
          id: "ai-processing",
          regions: ["eu-north-1", "us"],
          data: "personal",
          note: "owner exception",
        },
        { id: "status-page", regions: ["eu-west-1"], data: "none", note: "survives an outage" },
      ],
    },
    infisical: {
      domain: "https://eu.infisical.com",
      project: { variable: "INFISICAL_PROJECT_SLUG" },
      environments: { dev: "dev", staging: "staging", production: "prod" },
      folders: { ci: "/ci" },
    },
    drivers: {
      "encore-service-group": "encore",
      "cloudflare-worker": "wrangler",
      "cdk-app": "cdk",
      "third-party-container": "cdk",
      external: "none",
    },
    stages: { lint: "lint", test: "test" },
    shared: { chatwoot: { unit: "ops", component: "chatwoot", host: "support.example.com" } },
    managed: {
      sanity: { vendor: "Sanity", data: "none", owner: "web", backup: "vendor" },
      stream: {
        vendor: "Video host",
        data: "personal",
        region: "me-central-1",
        owner: "web",
        backup: "vendor",
      },
    },
    legacy: { "encore-cloud": { endsWhen: "the AWS variants carry every deploy" } },
    approval: { gate: "approve-production", variable: "PRODUCTION_APPROVERS" },
    runner: { variable: "CI_RUNNER", default: "ubuntu-latest" },
  },
  app: {
    version: 2,
    unit: "app",
    kind: "cloudflare-worker",
    runtime: "vite",
    owner: { lane: "web" },
    paths: { own: ["apps/app"], extra: ["pnpm-lock.yaml"] },
    ci: { stages: ["lint", "build"] },
    environments: {
      staging: { trigger: "push main", region: "edge", data: "none", approval: "none" },
      production: {
        trigger: "workflow_dispatch",
        region: "edge",
        data: "none",
        approval: "approve-production",
      },
    },
    uses: ["chatwoot", "sanity"],
  },
  api: {
    version: 2,
    unit: "api",
    kind: "encore-service-group",
    owner: { lane: "build" },
    paths: { own: ["apps/api"] },
    ci: { stages: ["test"] },
    environments: {
      dev: { trigger: "push", account: "encore-cloud", data: "none", approval: "none" },
      "staging-aws": {
        trigger: "push main",
        account: "ks",
        region: "me-central-1",
        data: "none",
        approval: "none",
      },
      "production-aws": {
        trigger: "dispatch",
        account: "ks",
        region: "me-central-1",
        data: "special",
        approval: "approve-production",
      },
    },
    needs: [{ kind: "postgres", "provided-by": "encore" }],
    backup: { what: "database", every: "daily", "restore-tested": "never" },
  },
  ops: {
    version: 2,
    unit: "ops",
    kind: "cdk-app",
    owner: { lane: "build" },
    paths: { own: ["infra/platform"] },
    ci: { stages: ["build"] },
    environments: {
      staging: {
        trigger: "push main",
        account: "ks",
        region: "me-central-1",
        data: "personal",
        approval: "none",
      },
      production: {
        trigger: "dispatch",
        account: "ks",
        region: "me-central-1",
        data: "personal",
        approval: "approve-production",
      },
    },
    components: {
      chatwoot: {
        kind: "third-party-container",
        stack: "OpsApps-<stage>",
        environments: {
          staging: {
            trigger: "push main",
            account: "ks",
            region: "me-central-1",
            data: "personal",
            state: "planned",
            approval: "none",
          },
        },
        image: { name: "chatwoot/chatwoot", tag: "v4.19.1", digest: DIGEST, upgrade: "pr" },
        needs: [
          { kind: "postgres", "provided-by": "component:ops-data" },
          { kind: "object-storage", "provided-by": "aws-managed" },
        ],
        backup: { what: "database", every: "daily", "restore-tested": "never" },
      },
      "ops-data": {
        kind: "platform-stack",
        stack: "OpsData-<stage>",
        environments: {
          staging: {
            trigger: "push main",
            account: "ks",
            region: "me-central-1",
            data: "personal",
            approval: "none",
          },
        },
        backup: { what: "database", every: "continuous", "restore-tested": "never" },
      },
      status: {
        kind: "third-party-container",
        stack: "Status",
        environments: {
          production: {
            trigger: "dispatch",
            account: "ks",
            region: "eu-west-1",
            data: "none",
            exception: "status-page",
            approval: "approve-production",
          },
        },
      },
    },
  },
});

const imagesTs = (tag = "v4.19.1", digest = DIGEST) => `export const IMAGES = {
  chatwoot:
    "chatwoot/chatwoot:${tag}@${digest}",
} as const;
`;

/**
 * Write the tree for `edit(model)`; `files` adds or replaces files (null removes one). The model's `root` can be
 * set to null (no root file) or to a string (written as it is).
 */
const fixture = (edit, files = {}) => {
  const m = model();
  edit?.(m);
  const out = {
    "package.json": JSON.stringify({ name: "root" }),
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n",
    "pnpm-lock.yaml": "lockfileVersion: 9\n",
    "apps/app/package.json": JSON.stringify({ name: "@x/app", scripts: { lint: "x", build: "x" } }),
    "apps/app/wrangler.jsonc": "{}\n",
    "apps/api/package.json": JSON.stringify({ name: "@x/api" }),
    "infra/platform/package.json": JSON.stringify({ name: "@x/ops" }),
    "infra/platform/src/constructs/images.ts": imagesTs(),
    "infra/platform/src/config.ts": `export const DEFAULT_ACCOUNT = "${KS}";\n`,
    "apps/app/runway.yaml": stringify(m.app),
    "apps/api/runway.yaml": stringify(m.api),
    "infra/platform/runway.yaml": stringify(m.ops),
  };
  if (m.root !== null) out["runway.yaml"] = typeof m.root === "string" ? m.root : stringify(m.root);
  for (const [k, v] of Object.entries(files)) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return write(mkdtempSync(join(tmpdir(), "runway-rules-")), out);
};

const check = (edit, files, opts) => runCheck({ root: fixture(edit, files), ...opts });
const has = (list, id, re) => list.some((f) => f.id === id && re.test(`${f.file}: ${f.message}`));
const only = (list, id) => list.filter((f) => f.id === id);

test("a passing version 2 tree has no finding", () => {
  const r = check();
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.runwayFiles, 4);
});

test("runRules called directly: same answer on the loaded files, and a missing root skips the rest", () => {
  const root = fixture();
  const input = { root, units: loadUnits(root), rootFile: loadRoot(root) };
  assert.deepEqual(runRules(input), { errors: [], warnings: [] });
  const none = runRules({ ...input, rootFile: null });
  assert.deepEqual(
    none.errors.map((f) => f.id),
    ["R0"],
  );
});

test("R0: no root file, a root that does not parse, a root that breaks the schema", () => {
  let r = check((m) => (m.root = null));
  assert.ok(
    has(r.errors, "R0", /runway\.yaml: 3 unit files are version 2 but the tree has no root/),
  );
  r = check((m) => (m.root = "accounts: [oops\n"));
  assert.ok(has(r.errors, "R0", /runway\.yaml: does not parse as YAML/));
  r = check((m) => delete m.root.accounts);
  assert.ok(has(r.errors, "R0", /runway\.yaml: accounts: required/));
  // The rules that need the root are skipped, not crashed.
  assert.ok(!r.errors.some((f) => ["A1", "A2", "D1", "D3"].includes(f.id)));
});

test("R0: version 1 units with no root file are fine (no requirement)", () => {
  const v1 = stringify({
    version: 1,
    unit: "app",
    kind: "cloudflare-worker-vite",
    owner: { lane: "web" },
    paths: { own: ["apps/app"], triggers: ["apps/app/**"] },
    build: { command: "pnpm build" },
    checks: [],
    deploy: { by: "manual", manual: "by hand" },
    environments: { staging: { trigger: "x", approval: "none" } },
  });
  const r = check((m) => (m.root = null), {
    "apps/app/runway.yaml": v1,
    "apps/api/runway.yaml": null,
    "infra/platform/runway.yaml": null,
  });
  assert.ok(!r.errors.some((f) => f.id === "R0"), JSON.stringify(r.errors));
  assert.ok(!r.warnings.some((f) => f.id === "R1"));
});

test("R1: a version 1 file warns 'migrate' once the tree has a root file; an unknown version is an error", () => {
  const v1 = stringify({
    version: 1,
    unit: "app",
    kind: "cloudflare-worker-vite",
    owner: { lane: "web" },
    paths: { own: ["apps/app"], triggers: ["apps/app/**"] },
    build: { command: "pnpm build" },
    checks: [],
    deploy: { by: "manual", manual: "by hand" },
    environments: { staging: { trigger: "x", approval: "none" } },
  });
  let r = check(null, { "apps/app/runway.yaml": v1 });
  assert.ok(has(r.warnings, "R1", /apps\/app\/runway\.yaml: version 1 file: migrate to version 2/));
  assert.ok(!r.errors.some((f) => f.id === "R1"));
  r = check(null, { "apps/app/runway.yaml": v1.replace("version: 1", "version: 3") });
  assert.ok(has(r.errors, "R1", /version: must be 1 or 2, got 3/));
});

test("R1: a version 2 file is validated against the version 2 schema", () => {
  const r = check((m) => {
    m.app.build = { command: "pnpm build" };
    delete m.app.ci;
  });
  assert.ok(has(r.errors, "R1", /build: unknown property .*runway\.v2\.schema\.json/));
  assert.ok(has(r.errors, "R1", /ci: required/));
});

test("A1: an AWS staging or production environment with an account the root does not allow for it", () => {
  const r = check((m) => (m.api.environments["staging-aws"].account = "figentra"));
  assert.ok(
    has(
      r.errors,
      "A1",
      /apps\/api\/runway\.yaml: environments\.staging-aws\.account "figentra" is not allowed for staging/,
    ),
  );
  const component = check(
    (m) => (m.ops.components.chatwoot.environments.staging.account = "figentra"),
  );
  assert.ok(
    has(component.errors, "A1", /components\.chatwoot\.environments\.staging\.account "figentra"/),
  );
});

test("A2: dev, preview and demo never use the staging or production account; the root's own lists stay apart", () => {
  let r = check((m) => {
    m.ops.environments.dev = {
      trigger: "push",
      account: "ks",
      region: "me-central-1",
      data: "none",
      approval: "none",
    };
  });
  assert.ok(
    has(r.errors, "A2", /environments\.dev\.account "ks" is reserved for staging and production/),
  );
  r = check((m) => {
    m.ops.environments.dev = {
      trigger: "push",
      account: "figentra",
      region: "me-central-1",
      data: "none",
      approval: "none",
    };
  });
  assert.deepEqual(r.errors, []);
  r = check((m) => m.root.environments.dev.aws.push("ks"));
  assert.ok(
    has(
      r.errors,
      "A2",
      /runway\.yaml: environments\.dev\.aws lists "ks", which is also allowed for staging/,
    ),
  );
});

test("A3: an undefined alias (warning), a shared id and an unconfirmed AWS id", () => {
  let r = check((m) => (m.api.environments["staging-aws"].account = "nowhere"));
  assert.ok(
    has(
      r.warnings,
      "A3",
      /apps\/api\/runway\.yaml: environments\.staging-aws\.account "nowhere" is not defined/,
    ),
  );
  r = check((m) => (m.root.accounts.figentra.id = KS));
  assert.ok(has(r.errors, "A3", /accounts ks and figentra have the same id/));
  r = check((m) => {
    delete m.root.accounts.figentra.id;
    m.root.accounts.figentra.status = "owner-to-confirm";
  });
  assert.equal(only(r.warnings, "A3").length, 1, "one summary warning");
  assert.ok(has(r.warnings, "A3", /AWS account without an id \(owner-to-confirm\): figentra/));
  assert.deepEqual(r.errors, []);
  r = check((m) => delete m.root.accounts.figentra.id);
  assert.ok(has(r.errors, "A3", /accounts\.figentra is marked confirmed but has no id/));
});

test("A3: an account id written in a unit file is a warning; a root account list naming nothing is an error", () => {
  let r = check(null, {
    "apps/app/runway.yaml": `${stringify(model().app)}notes:\n  - "the staging account is ${KS}"\n`,
  });
  assert.ok(has(r.warnings, "A3", /apps\/app\/runway\.yaml: writes the id of account "ks"/));
  assert.deepEqual(r.errors, []);
  r = check((m) => m.root.environments.demo.aws.push("ghost"));
  assert.ok(has(r.errors, "A3", /environments\.demo\.aws names account "ghost"/));
});

test("A3: the copies of the ks id in the infra configs and the workflow must equal the root's", () => {
  let r = check(null, {
    "infra/platform/src/config.ts": 'export const DEFAULT_ACCOUNT = "999999999999";\n',
    ".github/workflows/infra-platform.yml": `env:\n  AWS_ACCOUNT_ID: \${{ vars.AWS_ACCOUNT_ID || '${KS}' }}\n`,
  });
  assert.ok(
    has(r.errors, "A3", /infra\/platform\/src\/config\.ts: holds an account id that differs/),
  );
  assert.ok(!r.errors.some((f) => f.file === ".github/workflows/infra-platform.yml"));
  r = check(null, {
    ".github/workflows/infra-platform.yml": `env:\n  AWS_ACCOUNT_ID: \${{ vars.AWS_ACCOUNT_ID || '${KS}' }}\n`,
  });
  assert.deepEqual(r.errors, []);
});

test("A4: an account of the wrong provider for the kind", () => {
  let r = check((m) => (m.app.environments.staging.account = "ks"));
  assert.ok(
    has(
      r.errors,
      "A4",
      /environments\.staging\.account "ks" belongs to aws, but a cloudflare-worker environment here runs on cloudflare/,
    ),
  );
  r = check((m) => (m.api.environments.dev.account = "figentra"));
  assert.ok(
    has(
      r.errors,
      "A4",
      /environments\.dev\.account "figentra" belongs to aws, but .* runs on encore/,
    ),
  );
  r = check((m) => (m.api.environments["staging-aws"].account = "encore-cloud"));
  assert.ok(
    has(
      r.errors,
      "A4",
      /staging-aws\.account "encore-cloud" belongs to encore, but .* runs on aws/,
    ),
  );
  r = check((m) => {
    m.app.environments.staging.account = "cloudflare";
  });
  assert.deepEqual(r.errors, [], "the right provider passes");
});

test("A4: an Encore environment may name a gcp account only when the root lists it for that environment", () => {
  const onGcp = (listed) => (m) => {
    m.root.accounts["gcp-prod"] = { provider: "gcp", purpose: "production in Doha" };
    if (listed) m.root.environments.production.gcp = ["gcp-prod"];
    m.root.regions.data.special.push("me-central1");
    m.api.environments.production = {
      trigger: "dispatch",
      account: "gcp-prod",
      region: "me-central1",
      data: "special",
      approval: "approve-production",
    };
  };
  let r = check(onGcp(true));
  assert.deepEqual(r.errors, [], "Encore Cloud deploying into a listed gcp project passes");
  assert.deepEqual(only(r.warnings, "A5"), [], "a gcp-hosted production is not the legacy path");
  r = check(onGcp(false));
  assert.ok(
    has(
      r.errors,
      "A4",
      /environments\.production\.account "gcp-prod" is a gcp account, but the root's environments\.production\.gcp does not list it/,
    ),
  );
  r = check((m) => {
    m.root.accounts["gcp-prod"] = { provider: "gcp", purpose: "production in Doha" };
    m.app.environments.staging.account = "gcp-prod";
  });
  assert.ok(
    has(r.errors, "A4", /staging\.account "gcp-prod" belongs to gcp, but .* runs on cloudflare/),
    "only an Encore environment may name a gcp account",
  );
  r = check((m) => (m.root.environments.production.gcp = ["ks"]));
  assert.ok(
    has(
      r.errors,
      "A3",
      /environments\.production\.gcp names account "ks", which accounts does not define as a gcp account/,
    ),
  );
});

test("A5: Encore Cloud staging and production warn, and turn into errors after errorAfter", () => {
  const legacy = (m) => {
    m.api.environments.staging = {
      trigger: "push main",
      account: "encore-cloud",
      state: "legacy",
      data: "none",
      approval: "none",
    };
  };
  let r = check(legacy);
  assert.equal(only(r.warnings, "A5").length, 1);
  assert.ok(
    has(
      r.warnings,
      "A5",
      /environments\.staging is on the legacy path .*ends when the AWS variants carry every deploy/,
    ),
  );
  assert.deepEqual(r.errors, []);
  const dated = (date) => (m) => {
    legacy(m);
    m.root.legacy["encore-cloud"].errorAfter = date;
  };
  r = check(dated("2026-12-31"), undefined, { today: new Date("2026-12-01") });
  assert.deepEqual(r.errors, []);
  assert.equal(only(r.warnings, "A5").length, 1);
  r = check(dated("2026-12-31"), undefined, { today: new Date("2027-01-01") });
  assert.ok(has(r.errors, "A5", /environments\.staging is on the legacy path/));
  assert.deepEqual(only(r.warnings, "A5"), []);
  // errorAfter is the first day of the error: the day before is a warning, the day itself is an error.
  r = check(dated("2026-11-29"), undefined, { today: new Date("2026-11-28T23:00:00Z") });
  assert.deepEqual(only(r.errors, "A5"), []);
  assert.equal(only(r.warnings, "A5").length, 1);
  r = check(dated("2026-11-29"), undefined, { today: new Date("2026-11-29T01:00:00Z") });
  assert.equal(only(r.errors, "A5").length, 1);
  assert.match(only(r.errors, "A5")[0].message, /an error from 2026-11-29/);
  // dev on Encore Cloud is by design, not a legacy path.
  assert.deepEqual(only(check().warnings, "A5"), []);
});

test("A6: an AWS environment with no account", () => {
  const r = check((m) => delete m.ops.environments.production.account);
  assert.ok(
    has(
      r.errors,
      "A6",
      /infra\/platform\/runway\.yaml: environments\.production runs on AWS but names no account/,
    ),
  );
});

test("D1: personal data outside the root's regions, edge for personal data, a named exception, an unknown region", () => {
  let r = check((m) => (m.ops.environments.staging.region = "us-east-1"));
  assert.ok(
    has(
      r.errors,
      "D1",
      /environments\.staging: personal data in region us-east-1, but the root allows me-central-1/,
    ),
  );
  r = check((m) => (m.ops.environments.staging.region = "edge"));
  assert.ok(has(r.errors, "D1", /region edge is only for data none/));
  r = check((m) => {
    m.ops.environments.staging.region = "eu-north-1";
    m.ops.environments.staging.exception = "ai-processing";
  });
  assert.ok(
    !r.errors.some((f) => f.id === "D1"),
    "a cited exception that covers the region passes",
  );
  r = check((m) => {
    m.ops.environments.staging.region = "eu-west-1";
    m.ops.environments.staging.exception = "ai-processing";
  });
  assert.ok(has(r.errors, "D1", /exception ai-processing does not cover it/));
  r = check((m) => {
    m.ops.environments.staging.region = "eu-west-1";
    m.ops.environments.staging.exception = "status-page"; // right region, wrong data class
  });
  assert.ok(has(r.errors, "D1", /exception status-page does not cover it/));
  r = check((m) => (m.ops.environments.staging.exception = "made-up"));
  assert.ok(
    has(r.errors, "D1", /exception "made-up" is not in the root file's regions\.exceptions/),
  );
  r = check((m) => delete m.api.environments["production-aws"].region);
  assert.ok(
    has(r.warnings, "D1", /environments\.production-aws holds special data but states no region/),
  );
  assert.deepEqual(r.errors, []);
  r = check((m) => (m.api.environments["staging-aws"].region = "us-east-1"));
  assert.deepEqual(r.errors, [], "data none may sit in any region");
});

test("D1: a managed service on personal data outside the allowed region", () => {
  const r = check((m) => (m.root.managed.stream.region = "us-east-1"));
  assert.ok(
    has(r.errors, "D1", /runway\.yaml: managed\.stream: personal data in region us-east-1/),
  );
});

test("D2: data other than none without a backup, on the unit and on a component", () => {
  let r = check((m) => delete m.api.backup);
  assert.ok(
    has(
      r.errors,
      "D2",
      /apps\/api\/runway\.yaml: environments production-aws hold data other than none but no backup/,
    ),
  );
  r = check((m) => delete m.ops.components.chatwoot.backup);
  assert.ok(has(r.errors, "D2", /components\.chatwoot holds data other than none/));
  r = check((m) => {
    delete m.ops.components.chatwoot.backup;
    m.ops.backup = { what: "everything", every: "daily" };
  });
  assert.ok(!r.errors.some((f) => f.id === "D2"), "a unit-level backup covers its components");
});

test("D3: needs and uses that resolve to nothing, encore outside an Encore unit, shared entries that point nowhere", () => {
  let r = check((m) => (m.app.needs = [{ kind: "redis", "provided-by": "root:nope" }]));
  assert.ok(
    has(
      r.errors,
      "D3",
      /needs\[0\]\.provided-by root:nope: no "nope" in the root file's shared or managed/,
    ),
  );
  r = check((m) => (m.ops.components.chatwoot.needs[0]["provided-by"] = "component:ghost"));
  assert.ok(
    has(
      r.errors,
      "D3",
      /components\.chatwoot\.needs\[0\]\.provided-by component:ghost: this unit has no component "ghost"/,
    ),
  );
  r = check((m) => (m.ops.needs = [{ kind: "postgres", "provided-by": "encore" }]));
  assert.ok(
    has(
      r.errors,
      "D3",
      /only an encore-service-group unit can lean on Encore, this one is cdk-app/,
    ),
  );
  r = check((m) => (m.app.uses = ["chatwoot", "unknown-tool"]));
  assert.ok(has(r.errors, "D3", /uses "unknown-tool": no such name/));
  r = check((m) => (m.root.shared.chatwoot.component = "ghost"));
  assert.ok(
    has(r.errors, "D3", /runway\.yaml: shared\.chatwoot points at component ghost, which unit ops/),
  );
  r = check((m) => (m.root.shared.chatwoot.unit = "nobody"));
  assert.ok(
    has(r.errors, "D3", /shared\.chatwoot points at unit nobody, which no runway\.yaml defines/),
  );
  r = check((m) => {
    m.app.needs = [{ kind: "postgres", "provided-by": "root:chatwoot" }];
  });
  assert.deepEqual(r.errors, [], "a shared name resolves");
});

test("D4: the tag or the digest differs from images.ts; an absent images.ts or image is skipped", () => {
  let r = check(null, { "infra/platform/src/constructs/images.ts": imagesTs("v4.20.0") });
  assert.ok(
    has(
      r.errors,
      "D4",
      /components\.chatwoot\.image chatwoot\/chatwoot has tag v4\.19\.1, but .* pins v4\.20\.0/,
    ),
  );
  r = check(null, { "infra/platform/src/constructs/images.ts": imagesTs("v4.19.1", OTHER_DIGEST) });
  assert.ok(
    has(
      r.errors,
      "D4",
      /digest that differs from the one in infra\/platform\/src\/constructs\/images\.ts/,
    ),
  );
  assert.ok(!has(r.errors, "D4", /tag/));
  r = check(null, { "infra/platform/src/constructs/images.ts": null });
  assert.deepEqual(r.errors, []);
  r = check(null, { "infra/platform/src/constructs/images.ts": "export const IMAGES = {};\n" });
  assert.deepEqual(r.errors, []);
  r = check((m) => (m.ops.components.chatwoot.image.digest = "sha256:abc"));
  assert.ok(has(r.errors, "R1", /image\.digest/), "a short digest is the schema's (R1) to refuse");
});

test("M1: a managed service with data and no backup; no region on personal data is a warning", () => {
  let r = check((m) => delete m.root.managed.stream.backup);
  assert.ok(
    has(r.errors, "M1", /runway\.yaml: managed\.stream holds personal data but declares no backup/),
  );
  r = check((m) => delete m.root.managed.stream.region);
  assert.ok(has(r.warnings, "M1", /managed\.stream holds personal data but states no region/));
  assert.deepEqual(r.errors, []);
});

test("T1: triggers derived from the workspace against legacy.triggers (skipped when derive.mjs is missing)", async (t) => {
  try {
    await import("../../src/core/runway/src/functions/derive.function.mjs");
  } catch {
    t.skip(
      "packages/academorix/cli/src/core/runway/src/functions/derive.function.mjs is not there",
    );
    return;
  }
  const r = check((m) => {
    m.app.legacy = { triggers: ["apps/app/**", "packages/ghost/**"] };
  });
  assert.deepEqual(r.errors, []);
  assert.ok(
    has(
      r.warnings,
      "T1",
      /apps\/app\/runway\.yaml: derived triggers differ from legacy\.triggers: only legacy\.triggers has .*packages\/ghost\/\*\*/,
    ),
  );
});

test("T1: a folder glob inside a folder glob of the other side is covered, not different", async (t) => {
  try {
    await import("../../src/core/runway/src/functions/derive.function.mjs");
  } catch {
    t.skip(
      "packages/academorix/cli/src/core/runway/src/functions/derive.function.mjs is not there",
    );
    return;
  }
  const r = check((m) => {
    // Version 1 listed the whole of apps/**; the derived set names apps/app/** inside it.
    m.app.legacy = { triggers: ["apps/**", "pnpm-lock.yaml"] };
  });
  assert.ok(!r.warnings.some((f) => f.id === "T1" && /apps\/app\/runway\.yaml/.test(f.file)));
});

/** The files of a unit that reads outside its folders: a source file and the target it points at. */
const closureFiles = (extra = {}) => ({
  "apps/app/src/a.ts": 'import { x } from "../../../tools/x.mjs";\nexport const y = x;\n',
  "tools/x.mjs": "export const x = 1;\n",
  ...extra,
});

test("T2: a relative import that leaves the unit's folders and no trigger covers", () => {
  const r = check(null, closureFiles());
  assert.ok(
    has(
      r.errors,
      "T2",
      /apps\/app\/runway\.yaml: reads tools\/x\.mjs \(from apps\/app\/src\/a\.ts\) but no trigger covers it: add it to paths\.extra/,
    ),
    JSON.stringify(r.errors),
  );
  assert.equal(only(r.errors, "T2").length, 1);
  // --rules T2 works and reports only that.
  const t2 = runCheck({ root: fixture(null, closureFiles()), rules: "T2" });
  assert.deepEqual([...new Set(t2.errors.map((f) => f.id))], ["T2"]);
});

test("T2: a path that paths.extra covers (exact file or narrow glob) is clean", () => {
  for (const extra of ["tools/x.mjs", "tools/**"]) {
    const r = check((m) => m.app.paths.extra.push(extra), closureFiles());
    assert.deepEqual(only(r.errors, "T2"), [], extra);
  }
  // A `!` exclusion in the derived set takes the path out again, as the plan reads it.
  const r = check((m) => m.app.paths.extra.push("tools/**", "!tools/x.mjs"), closureFiles());
  assert.equal(only(r.errors, "T2").length, 1);
});

test("T2: imports inside the unit (extension-less, index, ESM-style .js to .ts) resolve inside and are clean", () => {
  const r = check(null, {
    "apps/app/src/a.ts":
      'import a from "./b";\nimport c from "./dir";\nimport d from "./e.js";\nexport { a, c, d };\n',
    "apps/app/src/b.ts": "export default 1;\n",
    "apps/app/src/dir/index.tsx": "export default 2;\n",
    "apps/app/src/e.ts": "export default 3;\n",
  });
  assert.deepEqual(only(r.errors, "T2"), []);
});

test("T2: a ../ path in a package.json script, and new URL(.., import.meta.url) / require / dynamic import", () => {
  const r = check(null, {
    "apps/app/package.json": JSON.stringify({
      name: "@x/app",
      scripts: { lint: "x", build: "node ../../tools/ci/gate.mjs && cd ../../../../.." },
    }),
    "tools/ci/gate.mjs": "export {};\n",
    "apps/app/src/a.mjs":
      'const u = new URL("../../../docs/data.json", import.meta.url);\nconst r = require("../../../tools/r.cjs");\nconst d = await import("../../../tools/d.mjs");\n',
    "docs/data.json": "{}\n",
    "tools/r.cjs": "",
    "tools/d.mjs": "",
  });
  const t2 = only(r.errors, "T2").map((f) => f.message);
  assert.equal(t2.length, 4, t2.join("\n"));
  assert.ok(
    t2.some((m) =>
      /reads tools\/ci\/gate\.mjs \(from apps\/app\/package\.json scripts\.build\)/.test(m),
    ),
  );
  for (const p of ["docs/data.json", "tools/r.cjs", "tools/d.mjs"])
    assert.ok(
      t2.some((m) => m.startsWith(`reads ${p} `)),
      p,
    );
  // `cd ../../../../..` is an ancestor of the unit, not an input.
  assert.ok(!t2.some((m) => /^reads \.{1,2}( |\/)/.test(m)));
});

test("T2: imports in comments, strings and template literals are not imports; dist, node_modules and a missing target are skipped", () => {
  const r = check(null, {
    "apps/app/src/a.ts": [
      '// import x from "../../../tools/x.mjs"',
      '/* import y from "../../../tools/x.mjs" */',
      "const s = \"import z from '../../../tools/x.mjs'\";",
      'const t = `import w from "../../../tools/x.mjs"\n${1}`;',
      "const re = /[\"']import q from/;",
      'import gone from "../../../tools/not-there";',
      "",
    ].join("\n"),
    "apps/app/dist/b.js": 'import x from "../../../tools/x.mjs";\n',
    "apps/app/node_modules/m/index.js": 'require("../../../../tools/x.mjs");\n',
    "tools/x.mjs": "export const x = 1;\n",
  });
  assert.deepEqual(only(r.errors, "T2"), []);
});

test("T2: a workspace package imported but not in the dependency closure", () => {
  const files = {
    "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n",
    "packages/lib/package.json": JSON.stringify({ name: "@x/lib" }),
    "packages/lib/index.ts": "export {};\n",
    "apps/app/src/a.ts":
      'import { q } from "@x/lib/sub";\nimport fs from "node:fs";\nimport "react";\n',
  };
  const bad = check(null, files);
  assert.ok(
    has(
      bad.errors,
      "T2",
      /apps\/app\/runway\.yaml: imports workspace package @x\/lib \(from apps\/app\/src\/a\.ts\) but it is not in this unit's dependency closure.*packages\/lib\/\*\*/,
    ),
    JSON.stringify(bad.errors),
  );
  assert.equal(only(bad.errors, "T2").length, 1);
  // Declared in the unit's package.json: the closure has it, no finding.
  const declared = check(null, {
    ...files,
    "apps/app/package.json": JSON.stringify({
      name: "@x/app",
      scripts: { lint: "x", build: "x" },
      dependencies: { "@x/lib": "workspace:*" },
    }),
  });
  assert.deepEqual(only(declared.errors, "T2"), []);
  // Or named in paths.extra as the package's folder glob.
  const viaExtra = check((m) => m.app.paths.extra.push("packages/lib/**"), files);
  assert.deepEqual(only(viaExtra.errors, "T2"), []);
});

test("T2: a unit with no package.json in its folders is not scanned; findings are capped at 20 lines per unit", () => {
  const none = check(null, closureFiles({ "apps/app/package.json": null }));
  assert.deepEqual(only(none.errors, "T2"), []);

  const many = {};
  const lines = [];
  for (let i = 0; i < 25; i++) {
    const n = String(i).padStart(2, "0");
    many[`tools/m${n}.mjs`] = "export {};\n";
    lines.push(`import "../../../tools/m${n}.mjs";`);
  }
  many["apps/app/src/a.ts"] = lines.join("\n");
  const t2 = only(check(null, many).errors, "T2");
  assert.equal(t2.length, 21);
  assert.match(t2[20].message, /^and 5 more inputs no trigger covers/);
});

test("T2: one line per missing path, naming up to three source files", () => {
  const files = { "tools/x.mjs": "export {};\n" };
  for (const n of ["a", "b", "c", "d", "e"])
    files[`apps/app/src/${n}.ts`] = 'import "../../../tools/x.mjs";\n';
  const t2 = only(check(null, files).errors, "T2");
  assert.equal(t2.length, 1);
  assert.match(
    t2[0].message,
    /\(from apps\/app\/src\/a\.ts, apps\/app\/src\/b\.ts, apps\/app\/src\/c\.ts and 2 more\)/,
  );
});

test("moduleSpecifiers: every way a module is named, none of the lookalikes", () => {
  const src = [
    'import a from "./a";',
    "import type { B } from '../b';",
    'import "./side";',
    'export * from "./re";',
    'export { c } from "./c";',
    'const d = await import("./d");',
    'const e = require("./e");',
    'const f = new URL("./f.json", import.meta.url);',
    'vi.mock("./g");',
    '// import no from "./no"',
    "const s = \"import no from './no2'\";",
    "",
  ].join("\n");
  assert.deepEqual(moduleSpecifiers(src).sort(), [
    "../b",
    "./a",
    "./c",
    "./d",
    "./e",
    "./f.json",
    "./g",
    "./re",
    "./side",
  ]);
});

test("S0: a sha256 image digest is not a secret; a bare 64-hex run still is", () => {
  const digest = `${"c".repeat(32)}${"d".repeat(32)}`;
  assert.equal(withoutImageDigests(`image: x@sha256:${digest}`), "image: x@sha256:<digest>");
  assert.deepEqual(secretLooking(`digest: sha256:${digest}\n`), []);
  assert.deepEqual(secretLooking(`key: ${digest}\n`), [{ line: 1, what: "a long hex run" }]);
  const r = check();
  assert.ok(!r.errors.some((f) => f.id === "R10"), "the fixture's component digest passes R10");
});

test("R10 also reads the root file", () => {
  const r = check((m) => (m.root.notes = [`token ${"ghp_" + "xYzQrStU".repeat(4)}`]));
  assert.ok(has(r.errors, "R10", /runway\.yaml: line \d+ looks like a provider key prefix/));
});

test("normalizeUnit: the version 1 view of a version 2 file", () => {
  const v = normalizeUnit({
    version: 2,
    unit: "app",
    kind: "cloudflare-worker",
    runtime: "opennext",
    owner: { lane: "web" },
    paths: { own: ["apps/app"], extra: ["pnpm-lock.yaml"] },
    ci: { stages: ["build"] },
    environments: { staging: { trigger: "x", approval: "none" } },
    secrets: { ci: ["A_B"] },
    legacy: {
      build: { command: "pnpm build" },
      checks: ["pnpm lint"],
      deploy: { by: "workflow", workflows: ["f.yml"] },
      triggers: ["apps/app/**"],
    },
  });
  assert.equal(v.kind, "cloudflare-worker-opennext");
  assert.deepEqual(v.paths, { own: ["apps/app"], triggers: ["apps/app/**"] });
  assert.equal(v.build.command, "pnpm build");
  assert.deepEqual(v.checks, ["pnpm lint"]);
  assert.equal(v.deploy.by, "workflow");
  assert.deepEqual(v.secrets, { ci: ["A_B"] });
  const bare = normalizeUnit({
    version: 2,
    unit: "a",
    kind: "external",
    runtime: "tauri",
    paths: { own: ["x"] },
  });
  assert.equal(bare.kind, "tauri-desktop");
  assert.equal(bare.build.command, "");
  assert.deepEqual(bare.checks, []);
  assert.equal(bare.deploy.by, "manual");
  assert.equal(bare.paths.triggers, undefined);
});

test("R4 to R9 and R12 run on a version 2 file through its legacy block", () => {
  const r = check((m) => {
    m.app.legacy = {
      build: { command: "pnpm --filter @x/app nothere" },
      checks: [],
      deploy: { by: "workflow", workflows: ["ghost.yml"] },
      triggers: ["apps/other/**"],
    };
  });
  assert.ok(has(r.errors, "R4", /package @x\/app has no script "nothere"/));
  assert.ok(has(r.errors, "R5", /ghost\.yml, which does not exist/));
  assert.ok(has(r.warnings, "R12", /paths\.triggers does not cover own folder apps\/app/));
});

test("--rules keeps only the listed ids and the exit code follows what is reported", () => {
  const root = fixture((m) => {
    m.api.environments["staging-aws"].account = "figentra"; // A1
    delete m.ops.environments.production.account; // A6
  });
  let r = runCheck({ root, rules: "A1" });
  assert.deepEqual([...new Set(r.errors.map((f) => f.id))], ["A1"]);
  r = runCheck({ root, rules: ["a6", "R1"] });
  assert.deepEqual([...new Set(r.errors.map((f) => f.id))], ["A6"]);
  r = runCheck({ root, rules: "R1,R2,R3" });
  assert.deepEqual(r.errors, []);

  const cli = (...args) => {
    const p = spawnSync(process.execPath, [script, "--root", root, ...args], { encoding: "utf8" });
    return { code: p.status, out: p.stdout + p.stderr };
  };
  assert.equal(cli("--rules", "R1,R2,R3").code, 0);
  const bad = cli("--rules", "A1");
  assert.equal(bad.code, 1);
  assert.match(bad.out, /^ERROR A1 apps\/api\/runway\.yaml: /m);
  assert.match(bad.out, /check-runway: 1 error, 0 warnings/);
  const unknown = cli("--rules", "ZZ9");
  assert.equal(unknown.code, 2);
  assert.match(unknown.out, /unknown rule ZZ9/);
});

test("product: the schemas accept an optional product and a products list, and refuse a malformed one", () => {
  const unitSchema = loadSchema(".", "unit-v2");
  const rootSchema = loadSchema(".", "root");
  const m = model();
  for (const ok of ["oversight", "vision", "venue", "", undefined]) {
    const doc = { ...m.app };
    if (ok !== undefined) doc.product = ok;
    else delete doc.product;
    assert.deepEqual(validate(doc, unitSchema), [], `product ${JSON.stringify(ok)} is valid`);
  }
  for (const bad of ["Oversight", "two words", "-venue", 7]) {
    const problems = validate({ ...m.app, product: bad }, unitSchema);
    assert.ok(
      problems.some((p) => p.startsWith("product:")),
      `product ${JSON.stringify(bad)} is refused`,
    );
  }
  assert.deepEqual(validate({ ...m.root, products: ["oversight", "venue"] }, rootSchema), []);
  assert.deepEqual(validate(m.root, rootSchema), [], "a root file without products stays valid");
  assert.ok(
    validate({ ...m.root, products: ["Oversight"] }, rootSchema).some((p) =>
      p.startsWith("products[0]:"),
    ),
  );
  assert.ok(validate({ ...m.root, products: "oversight" }, rootSchema).length > 0);
});

test("P1: a unit naming a product that is not in the root's products is an error; no product is allowed", () => {
  let r = check((m) => {
    m.root.products = ["oversight", "venue"];
    m.app.product = "venue";
    m.api.product = "";
  });
  assert.equal(only(r.errors, "P1").length, 0, "known and empty products are fine");

  r = check((m) => {
    m.root.products = ["oversight"];
    m.app.product = "vision";
  });
  assert.ok(
    has(
      r.errors,
      "P1",
      /apps\/app\/runway\.yaml: product "vision" is not in the root file's products \(oversight\)/,
    ),
  );

  r = check((m) => {
    m.app.product = "venue"; // the root lists no products at all
  });
  assert.ok(
    has(r.errors, "P1", /product "venue" is not in the root file's products \(none listed\)/),
  );

  r = check(); // no product on any unit
  assert.equal(only(r.errors, "P1").length, 0);

  r = check((m) => (m.root.products = ["venue", "oversight", "venue"]));
  assert.ok(has(r.errors, "P1", /runway\.yaml: products lists "venue" more than once/));

  r = runCheck({
    root: fixture((m) => {
      m.root.products = ["oversight"];
      m.app.product = "vision";
    }),
    rules: ["P1"],
  });
  assert.deepEqual([...new Set(r.errors.map((f) => f.id))], ["P1"]);
});
