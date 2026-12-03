#!/usr/bin/env node
/* Tests for check-runway.mjs (node:test, temp-directory fixture trees; the real tree is not asserted green). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";

import {
  pnpmFilterCalls,
  runCheck,
  secretLooking,
  stripJsonComments,
} from "../../src/core/scripts/check/check-runway.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-runway.script.mjs");
const repo = join(here, "..", "..", "..", "..", "..");

const write = (dir, files) => {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
};
const tree = (files) => write(mkdtempSync(join(tmpdir(), "check-runway-")), files);

/** A runway document for a Cloudflare Worker unit `app`; `edit` changes it before it is written. */
const doc = (edit) => {
  const d = {
    version: 1,
    unit: "app",
    kind: "cloudflare-worker-vite",
    owner: { lane: "build" },
    paths: { own: ["apps/app"], triggers: ["apps/app/**", "pnpm-lock.yaml"] },
    build: { command: "pnpm --filter @x/app build" },
    checks: ["pnpm --filter @x/app typecheck"],
    deploy: { by: "workflow", workflows: ["deploy.yml"], script: "tools/deploy.sh", target: "app" },
    environments: {
      staging: {
        trigger: "push main",
        target: "x-app-staging",
        hosts: ["staging.app.example.com", "x-app-staging.example.workers.dev"],
        approval: "none",
      },
      production: {
        trigger: "workflow_dispatch",
        target: "x-app",
        hosts: ["app.example.com"],
        approval: "approve-production",
      },
    },
    secrets: { ci: ["CF_API_TOKEN"], runtime: ["APP_RUNTIME_KEY"], manual: ["APP_MANUAL_KEY"] },
    variables: ["APP_ENV_NAME"],
    health: { path: "/" },
  };
  edit?.(d);
  return stringify(d);
};

const workflowText = (paths = ["apps/app/**", "pnpm-lock.yaml"]) => `name: deploy
on:
  push:
    paths:
${paths.map((p) => `      - "${p}"`).join("\n")}
  workflow_dispatch:
    inputs:
      target:
        type: choice
        options: [all, app]
jobs:
  approve-production:
    uses: ./.github/workflows/approve-production.yml
  deploy:
    needs: [approve-production]
    runs-on: ubuntu-latest
    env:
      CF_API_TOKEN: \${{ secrets.CF_API_TOKEN }}
    steps:
      - run: bash tools/deploy.sh staging app
`;

/** The smallest tree that passes every rule; `over` replaces or adds files (null removes one). */
const base = (over = {}) => {
  const files = {
    "package.json": JSON.stringify({ name: "root" }),
    "pnpm-lock.yaml": "lockfileVersion: 9\n",
    "apps/app/package.json": JSON.stringify({
      name: "@x/app",
      scripts: { build: "vite build", typecheck: "tsc" },
    }),
    "apps/app/src/env.ts": 'export const keys = ["APP_RUNTIME_KEY", "APP_MANUAL_KEY"];\n',
    "apps/app/wrangler.jsonc": `// comment with "x-not-a-name"
{
  "name": "x-app", /* inline */
  "routes": [{ "pattern": "app.example.com", "custom_domain": true }],
  "env": {
    "staging": { "name": "x-app-staging", "routes": [{ "pattern": "staging.app.example.com" }] },
  },
}
`,
    "apps/app/runway.yaml": doc(),
    ".github/workflows/deploy.yml": workflowText(),
    ".github/workflows/approve-production.yml":
      "name: approve-production\non:\n  workflow_call:\njobs: {}\n",
    "tools/deploy.sh":
      "#!/usr/bin/env bash\n# usage: deploy.sh <staging|prod> [app|all]\necho deploy\n",
  };
  for (const [k, v] of Object.entries(over)) {
    if (v === null) delete files[k];
    else files[k] = v;
  }
  return tree(files);
};

const ids = (list) => list.map((f) => f.id);
const has = (list, id, re) => list.some((f) => f.id === id && re.test(`${f.file}: ${f.message}`));

test("a minimal tree passes with no finding", () => {
  const r = runCheck({ root: base() });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.runwayFiles, 1);
});

test("R1: a schema violation, an unknown version and a YAML syntax error", () => {
  // Version 2 files are checked against the version 2 schema (packages/academorix/cli/__tests__/runway/runway-rules.test.mjs); any other number is refused.
  let r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.version = 3;
      }),
    }),
  });
  assert.ok(has(r.errors, "R1", /version: must be 1 or 2, got 3/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        delete d.build;
      }),
    }),
  });
  assert.ok(has(r.errors, "R1", /build: required/));
  r = runCheck({ root: base({ "apps/app/runway.yaml": "unit: [oops\n" }) });
  assert.ok(has(r.errors, "R1", /does not parse/));
});

test("R2: two files with the same unit key", () => {
  const r = runCheck({
    root: base({
      "apps/other/runway.yaml": doc((d) => {
        d.paths.own = ["apps/other"];
      }),
      "apps/other/x.txt": "x",
    }),
  });
  assert.equal(r.errors.filter((f) => f.id === "R2").length, 2);
  assert.ok(has(r.errors, "R2", /unit "app" is also defined in/));
});

test("R3: a folder nobody owns, one owned twice, one that does not exist", () => {
  let r = runCheck({ root: base({ "workers/lonely/main.py": "x" }) });
  assert.ok(
    has(r.errors, "R3", /workers\/lonely: deployable folder workers\/lonely is in no unit/),
  );
  r = runCheck({
    root: base({
      "apps/two/runway.yaml": doc((d) => {
        d.unit = "two";
        d.paths.own = ["apps/app", "apps/two"];
      }),
      "apps/two/x": "x",
    }),
  });
  assert.ok(has(r.errors, "R3", /apps\/app is also owned by unit/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.paths.own.push("apps/ghost");
      }),
    }),
  });
  assert.ok(has(r.errors, "R3", /apps\/ghost does not exist/));
});

test("R3: services with an encore.app and a nested src-tauri need owners; a deeper unit may nest", () => {
  const files = {
    "services/encore.app": "{}",
    "apps/app/src-tauri/Cargo.toml": "x",
    "apps/app/src-tauri/runway.yaml": doc((d) => {
      d.unit = "desk";
      d.paths.own = ["apps/app/src-tauri"];
      d.paths.triggers = ["apps/app/src-tauri/**"];
    }),
  };
  const r = runCheck({ root: base(files) });
  assert.ok(has(r.errors, "R3", /deployable folder services is in no unit/));
  assert.ok(!r.errors.some((f) => f.id === "R3" && /src-tauri/.test(f.message)));
});

test("R4: unknown package and unknown script", () => {
  let r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.build.command = "pnpm --filter @x/nope build";
      }),
    }),
  });
  assert.ok(has(r.errors, "R4", /no workspace package named @x\/nope/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.checks = ["pnpm --filter @x/app lint && pnpm --filter @x/app typecheck"];
      }),
    }),
  });
  assert.equal(r.errors.filter((f) => f.id === "R4").length, 1);
  assert.ok(has(r.errors, "R4", /has no script "lint"/));
});

test("R5: missing workflow, missing script, target not in usage, target not in workflow options", () => {
  let r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.deploy.workflows = ["ghost.yml"];
      }),
    }),
  });
  assert.ok(has(r.errors, "R5", /ghost\.yml, which does not exist/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.deploy.script = "tools/ghost.sh";
      }),
    }),
  });
  assert.ok(has(r.errors, "R5", /deploy\.script tools\/ghost\.sh does not exist/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.deploy.target = "other";
      }),
    }),
  });
  assert.ok(has(r.errors, "R5", /"other" is not in the usage line/));
  const frontends = workflowText().replace("[all, app]", "[all, web]");
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.deploy.workflows = ["frontends.yml"];
      }),
      ".github/workflows/frontends.yml": frontends,
    }),
  });
  assert.ok(
    has(
      r.errors,
      "R5",
      /not one of the target options of \.github\/workflows\/frontends\.yml \(all, web\)/,
    ),
  );
});

test("R6: a ci secret the workflow never names, a runtime and a manual name found nowhere", () => {
  let r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.secrets.ci = ["CF_API_TOKEN", "NOT_PASSED"];
      }),
    }),
  });
  assert.ok(has(r.errors, "R6", /secrets\.ci NOT_PASSED/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.secrets.runtime = ["APP_RUNTIME_KAY"];
        d.secrets.manual = ["NOWHERE_AT_ALL"];
      }),
    }),
  });
  assert.ok(has(r.errors, "R6", /APP_RUNTIME_KAY appears nowhere/));
  assert.ok(has(r.errors, "R6", /NOWHERE_AT_ALL appears nowhere/));
});

test("R6: a name only another runway.yaml mentions does not count", () => {
  const r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.secrets.runtime = ["ONLY_IN_RUNWAY"];
      }),
      "apps/app/src/env.ts": "export const none = 1;\n",
    }),
  });
  assert.ok(has(r.errors, "R6", /ONLY_IN_RUNWAY appears nowhere/));
});

test("R7: a Worker name and a host missing from wrangler.jsonc; workers.dev hosts are not looked up", () => {
  let r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.environments.staging.target = "x-app-stagin";
      }),
    }),
  });
  assert.ok(has(r.errors, "R7", /environments\.staging\.target "x-app-stagin"/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.environments.production.hosts = ["elsewhere.example.com"];
      }),
    }),
  });
  assert.ok(has(r.errors, "R7", /hosts "elsewhere\.example\.com"/));
  r = runCheck({ root: base({ "apps/app/wrangler.jsonc": null }) });
  assert.ok(has(r.errors, "R7", /no wrangler\.jsonc/));
  // A name that only appears in a comment is not a name.
  r = runCheck({
    root: base({
      "apps/app/wrangler.jsonc":
        '// "x-app" "x-app-staging" staging.app.example.com app.example.com\n{}\n',
    }),
  });
  assert.ok(r.errors.some((f) => f.id === "R7"));
});

test("R8: production ungated, or the gate workflow is not called", () => {
  let r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.environments.production.approval = "none";
      }),
    }),
  });
  assert.ok(has(r.errors, "R8", /approval is "none"/));
  r = runCheck({
    root: base({
      ".github/workflows/deploy.yml": workflowText().replace(
        "./.github/workflows/approve-production.yml",
        "./.github/workflows/other.yml",
      ),
    }),
  });
  assert.ok(has(r.errors, "R8", /none of deploy\.workflows calls approve-production\.yml/));
  r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.deploy = { by: "manual", manual: "pnpm --filter @x/app build", workflows: [] };
        d.environments.production.approval = "none";
      }),
    }),
  });
  assert.ok(!r.errors.some((f) => f.id === "R8"), "a manual unit is not required to name the gate");
});

test("R9: the workflow's push paths miss the unit's folder", () => {
  const r = runCheck({
    root: base({
      ".github/workflows/deploy.yml": workflowText(["apps/other/**", "pnpm-lock.yaml"]),
    }),
  });
  assert.ok(has(r.errors, "R9", /does not match apps\/app; add "apps\/app\/\*\*"/));
});

test("R9: a workflow without push paths always passes; a negated path is not a match", () => {
  const noPaths = workflowText().replace(/    paths:\n(      - .*\n)+/, "");
  assert.ok(
    !runCheck({ root: base({ ".github/workflows/deploy.yml": noPaths }) }).errors.some(
      (f) => f.id === "R9",
    ),
  );
  const r = runCheck({
    root: base({
      ".github/workflows/deploy.yml": workflowText(["!apps/app/**", "pnpm-lock.yaml"]),
    }),
  });
  assert.ok(ids(r.errors).includes("R9"));
});

// Values are put together here so this file itself holds nothing a secret scanner would flag.
const fakeToken = "ghp_" + "xYzQrStU".repeat(4);
const fakeHex = "0123456789abcdef".repeat(2);
const fakeB64 = "Zm9vQmFy".repeat(6);

test("R10: a token, a private key header, a long hex run, credentials in a URL; the value is never printed", () => {
  const cases = [
    [`notes:\n  - "key ${fakeToken}"\n`, /provider key prefix/],
    [`notes:\n  - "${["-----BEGIN ", "RSA PRIVATE KEY-----"].join("")}"\n`, /private key header/],
    [`notes:\n  - "${fakeHex}"\n`, /long hex run/],
    [`notes:\n  - "postgres://admin:hunter22@db.example.com/x"\n`, /credentials inside a URL/],
    [`notes:\n  - "${fakeB64}"\n`, /long base64 run/],
  ];
  for (const [extra, re] of cases) {
    const r = runCheck({ root: base({ "apps/app/runway.yaml": `${doc()}${extra}` }) });
    assert.ok(has(r.errors, "R10", re), `${re}: ${JSON.stringify(r.errors)}`);
    const printed = JSON.stringify(r.errors);
    for (const secret of [fakeToken, fakeHex, fakeB64, "hunter22"])
      assert.ok(!printed.includes(secret));
  }
});

test("R10: ordinary runway content is not flagged", () => {
  const normal = [
    "secrets:\n  ci: [CLOUDFLARE_API_TOKEN, SANITY_AUTH_TOKEN, ENCORE_CLIENT_SECRET]",
    "  - https://staging.api.academorix.com/health",
    "build: { command: pnpm --filter @academorix/console build }",
    "  - packages/oversight/api/src/core/privacy/something/long-name-here/index.ts",
    "paths: [apps/academorix/console/src-tauri/**, packages/api/src/AnotherVeryLongFolderNameThatKeepsGoing2/x]",
    "target: academorix-console-staging-aws",
    "note: sha is not here, only names like AppleWalletWwdrCertificate and StripeTestConnectWebhookSecret",
    "trigger: push to integrate/launch (after ci.yml verify on the same commit)",
    "https://pr<N>-academorix-xt52.encr.app",
  ];
  assert.deepEqual(secretLooking(normal.join("\n")), []);
});

test("R10: reports the line number", () => {
  assert.deepEqual(secretLooking(`a: 1\nb: ${fakeHex}\n`), [{ line: 2, what: "a long hex run" }]);
});

// R11 (a sibling figentra.yaml disagrees) is retired on Window B: 4bc22049ef deleted every figentra.yaml and
// the rule with them. Development's R11 test came back with the merge of 35ac9f5f30 and is not carried.

test("R12 warns when triggers miss an own folder or match no file; no error", () => {
  const r = runCheck({
    root: base({
      "apps/app/runway.yaml": doc((d) => {
        d.paths.triggers = ["apps/app-other/**", "packages/ghost/**"];
      }),
    }),
  });
  assert.deepEqual(r.errors, []);
  assert.ok(has(r.warnings, "R12", /does not cover own folder apps\/app; add "apps\/app\/\*\*"/));
  assert.ok(has(r.warnings, "R12", /"packages\/ghost\/\*\*" matches no file/));
});

test("R10: a sha256 image digest is not a secret, a bare 64-hex run still is", () => {
  const digest = "0123456789abcdef".repeat(4);
  assert.deepEqual(secretLooking(`image: x@sha256:${digest}\n`), []);
  assert.deepEqual(secretLooking(`key: ${digest}\n`), [{ line: 1, what: "a long hex run" }]);
});

test("--rules limits what is reported; a version 1 tree with no root file has no R0", () => {
  const r = runCheck({ root: base({ "workers/lonely/main.py": "x" }), rules: "R1,R2" });
  assert.deepEqual(r.errors, []);
  assert.equal(
    runCheck({ root: base({ "workers/lonely/main.py": "x" }), rules: ["r3"] }).errors.length,
    1,
  );
  assert.ok(!runCheck({ root: base() }).errors.some((f) => f.id === "R0"));
});

test("helpers: pnpm filter calls, JSONC comments", () => {
  assert.deepEqual(pnpmFilterCalls("pnpm --filter @a/b build && pnpm -F c run test:unit"), [
    { pkg: "@a/b", script: "build" },
    { pkg: "c", script: "test:unit" },
  ]);
  assert.deepEqual(pnpmFilterCalls("echo hi"), []);
  const text = stripJsonComments('{ "a": "http://x//y", // gone\n /* gone */ "b": 1 }');
  assert.match(text, /"http:\/\/x\/\/y"/);
  assert.doesNotMatch(text, /gone/);
});

const cli = (...args) => {
  const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

test("CLI: exit 0 and a count line on a passing tree, exit 1 with ERROR lines on a failing one", () => {
  const ok = cli("--root", base());
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /check-runway: 0 errors, 0 warnings \(1 runway file\)/);
  const bad = cli("--root", base({ "workers/lonely/main.py": "x" }));
  assert.equal(bad.code, 1);
  assert.match(bad.out, /^ERROR R3 workers\/lonely: /m);
  assert.match(bad.out, /check-runway: 1 error, 0 warnings/);
});

test("CLI: --rules filters the findings and the exit code follows what is reported", () => {
  const tree1 = base({ "workers/lonely/main.py": "x" });
  assert.equal(cli("--root", tree1, "--rules", "R1,R2").code, 0);
  assert.equal(cli("--root", tree1, "--rules", "R3").code, 1);
  assert.equal(cli("--root", tree1, "--rules", "NOPE").code, 2);
});

test("CLI: --json prints errors and warnings", () => {
  const r = cli("--root", base({ "workers/lonely/main.py": "x" }), "--json");
  const parsed = JSON.parse(r.out);
  assert.equal(parsed.errors[0].id, "R3");
  assert.deepEqual(parsed.warnings, []);
});

test("the real repository tree: no errors (warnings are the drift the owner should see)", () => {
  // A fixed date: rule A5 turns the Encore Cloud legacy warning into an error after the root file's
  // errorAfter (2026-11-29), and a test must not turn red on a calendar day by itself.
  const r = runCheck({ root: repo, today: new Date("2026-11-18T00:00:00Z") });
  assert.deepEqual(
    r.errors.map((f) => `${f.id} ${f.file}: ${f.message}`),
    [],
  );
  const shown = cli("--root", repo);
  assert.match(shown.out, /check-runway: \d+ errors?, \d+ warnings? \(\d+ runway files?\)/);
});

test("the real repository tree: Encore Cloud runs staging and production in our AWS account, no legacy path", () => {
  // CTO, 1 Dec (ACA-2962): the root file has no legacy.encore-cloud block; since ACA-3083 the backend's staging and
  // production are staging-aws and production-aws on ks, so A5 says nothing about the backend on any day.
  for (const d of ["2026-11-28", "2026-11-29", "2026-12-01", "2027-06-01"]) {
    const r = runCheck({ root: repo, today: new Date(`${d}T12:00:00Z`) });
    assert.deepEqual(
      [...r.errors, ...r.warnings].filter((f) => f.id === "A5"),
      [],
      `${d}: no A5 finding`,
    );
  }
});

test("the real repository tree: AWS only for Academorix (owner 1 Dec: no GCP rolls; ACA-3083)", () => {
  const root = parse(readFileSync(join(repo, "runway.yaml"), "utf8"));
  // Personal and special data live in AWS me-central-1 (UAE); special data nowhere on Google Cloud. Google Cloud Doha
  // stays an allowed personal-data region for Figentra's ops project only (ACA-3083).
  assert.equal(root.regions.default, "me-central-1");
  assert.equal(root.regions.data.personal[0], "me-central-1");
  assert.ok(!root.regions.data.special.includes("me-central1"), "special: no GCP Doha");
  for (const cls of ["personal", "special"]) {
    assert.ok(root.regions.data[cls].includes("me-central-1"), `${cls}: AWS UAE`);
    // ACA-3982 r3: the interim EU region the owner signed (3 Dec 2026, FIG-88); the fallback eu-west-3
    // needs a new owner signature first, so it is in no data class.
    assert.ok(root.regions.data[cls].includes("eu-south-1"), `${cls}: interim eu-south-1`);
    assert.ok(!root.regions.data[cls].includes("eu-west-3"), `${cls}: no eu-west-3`);
  }
  const rawRoot = readFileSync(join(repo, "runway.yaml"), "utf8");
  assert.equal(
    rawRoot.match(/^ {6}- eu-south-1 # interim, owner-signed 3 Dec 2026, FIG-88$/gm)?.length,
    2,
    "each eu-south-1 entry is marked interim with the owner's signature",
  );
  // No Google Cloud account for Academorix: only Figentra's ops project is a gcp account.
  const gcpAccounts = Object.entries(root.accounts)
    .filter(([, a]) => a.provider === "gcp")
    .map(([alias]) => alias);
  assert.deepEqual(gcpAccounts, ["figentra-ops"]);
  for (const alias of ["gcp", "gcp-prod", "gcp-staging"])
    assert.equal(root.accounts[alias], undefined, alias);
  for (const [logical, e] of Object.entries(root.environments))
    assert.equal(e.gcp, undefined, `environments.${logical} lists no gcp project`);
  // Venue recorders keep video on the academy's premises, as a named exception.
  const premises = root.regions.exceptions.find((x) => x.id === "venue-premises");
  assert.deepEqual(premises?.regions, ["on-premises"]);
  const unit = (p) => parse(readFileSync(join(repo, p), "utf8"));
  // The backend: dev and preview on Encore Cloud, staging-aws and production-aws on ks in me-central-1, nothing else.
  const backend = unit("services/runway.yaml").environments;
  assert.deepEqual(Object.keys(backend).sort(), [
    "dev",
    "preview",
    "production-aws",
    "staging-aws",
  ]);
  for (const key of ["staging-aws", "production-aws"]) {
    assert.equal(backend[key].account, "ks", key);
    assert.equal(backend[key].region, "me-central-1", key);
    assert.doesNotMatch(backend[key].target, /\b(staging|production)-gcp\b/, key);
  }
  assert.ok(backend["production-aws"].hosts.includes("api.academorix.com"));
  assert.match(unit("services/runway.yaml").backup.what, /production-aws/);
  assert.doesNotMatch(unit("services/runway.yaml").backup.what, /gcp|Cloud SQL/);
  const recorder = unit("workers/venue-recorder/runway.yaml").environments.production;
  assert.equal(recorder.region, "on-premises");
  assert.equal(recorder.exception, "venue-premises");
});
