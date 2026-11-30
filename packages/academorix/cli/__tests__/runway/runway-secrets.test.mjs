#!/usr/bin/env node
/* Tests for packages/academorix/cli/src/core/runway/src/functions/secrets.function.mjs (node:test, temp-directory fixtures, a fake fetch).
 * Run: node --test packages/academorix/cli/__tests__/runway/runway-secrets.test.mjs
 * The point of the online cases: the fake API answers with VALUES and a token, and none of them may
 * appear in the returned object, the text or the JSON output, or in an error. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadRoot, loadUnits } from "../../src/core/runway/functions/runway-lib.function.mjs";
import {
  checkSecretsOffline,
  checkSecretsOnline,
  encoreSecretNames,
  expectedByFolder,
  formatOffline,
  formatOnline,
} from "../../src/core/runway/src/functions/secrets.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(
  here,
  "..",
  "..",
  "..",
  "..",
  "..",
  "packages",
  "academorix",
  "cli",
  "src",
  "core",
  "runway",
  "src",
  "functions",
  "secrets.function.mjs",
);

const VALUE_A = "sk-live-VALUE-aaaa-1111";
const VALUE_B = "sk-live-VALUE-bbbb-2222";
const TOKEN = "st.TOKEN-should-never-print-9999";

const ROOT_FILE = `version: 2
project: fixture
accounts:
  ks: { provider: aws, id: "111111111111", status: confirmed }
infisical:
  domain: https://eu.example-infisical.test
  project:
    variable: FIXTURE_PROJECT_SLUG
  environments:
    dev: dev
    preview: dev
    staging: staging
    production: prod
managed:
  sanity:
    vendor: Sanity
    data: none
    secrets: [SANITY_AUTH_TOKEN]
    owner: landing
    backup: vendor
`;

const tree = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "runway-secrets-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
};

const load = (root) => ({ root, units: loadUnits(root), rootFile: loadRoot(root) });

const unitFile = (name, secrets, extra = "") =>
  `version: 2\nunit: ${name}\nkind: cloudflare-worker\n${extra}secrets:\n${secrets}\n`;

const clean = () => ({
  "runway.yaml": ROOT_FILE,
  "apps/academorix/landing/runway.yaml": unitFile(
    "web",
    "  folder: /apps/web\n  ci: [CLOUDFLARE_API_TOKEN]\n  runtime: [SANITY_API_READ_TOKEN]\n  manual: [ResendApiKey]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [frontends.yml]\n    script: packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh\n",
  ),
  "services/runway.yaml": unitFile(
    "backend",
    "  derived: [encore]\n  ci: [ENCORE_CLIENT_ID]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [backend.yml]\n",
  ).replace("kind: cloudflare-worker", "kind: encore-service-group"),
  "services/billing/keys.ts": `import { secret } from "encore.dev/config";\nconst a = secret("StripeKey");\nconst b = secret( 'WebhookSecret' );\n`,
  "services/billing/keys.test.ts": `const t = secret("OnlyInTests");\n`,
  ".github/workflows/frontends.yml": "env:\n  T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n",
  ".github/workflows/backend.yml": "env:\n  I: ${{ secrets.ENCORE_CLIENT_ID }}\n",
});

// ---------------------------------------------------------------------------------------------
// Offline.

test("encoreSecretNames reads secret(...) in services/ with any quotes and skips tests", () => {
  const dir = tree(clean());
  const found = encoreSecretNames(dir);
  assert.deepEqual([...found.keys()].sort(), ["StripeKey", "WebhookSecret"]);
  assert.deepEqual(found.get("StripeKey"), ["services/billing/keys.ts"]);
});

test("a clean tree passes, and names include lists, derived Encore names and managed entries", () => {
  const r = checkSecretsOffline(load(tree(clean())));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  for (const n of [
    "CLOUDFLARE_API_TOKEN",
    "SANITY_API_READ_TOKEN",
    "ResendApiKey",
    "ENCORE_CLIENT_ID",
    "StripeKey",
    "WebhookSecret",
    "SANITY_AUTH_TOKEN",
  ])
    assert.ok(r.names.includes(n), `${n} is in names`);
  assert.ok(!r.names.includes("OnlyInTests"));
  assert.deepEqual(r.names, [...r.names].sort());
  assert.deepEqual(r.folders["/apps/web"], [
    "CLOUDFLARE_API_TOKEN",
    "ResendApiKey",
    "SANITY_API_READ_TOKEN",
  ]);
});

test("names of a component are included", () => {
  const files = clean();
  files["infra/platform/runway.yaml"] =
    "version: 2\nunit: infra-platform\nkind: cdk-app\nsecrets:\n  folder: /infra\n  manual: [OPS_TUNNEL_TOKEN]\ncomponents:\n  chatwoot:\n    kind: third-party-container\n    environments: {}\n    secrets:\n      folder: aws-secretsmanager\n      manual: [CHATWOOT_ADMIN]\n      sinks:\n        aws-secretsmanager: [academorix/ops/<stage>/chatwoot/db-password]\n";
  const r = checkSecretsOffline(load(tree(files)));
  assert.deepEqual(r.errors, []);
  assert.ok(r.names.includes("OPS_TUNNEL_TOKEN"));
  assert.ok(r.names.includes("CHATWOOT_ADMIN"));
  // A secrets-manager path is not a name.
  assert.ok(!r.names.some((n) => n.includes("academorix/")));
});

test("SEC1: a malformed name, a name twice in a list, and a name shared in one folder", () => {
  const files = clean();
  files["apps/academorix/landing/runway.yaml"] = unitFile(
    "web",
    "  folder: /apps/web\n  ci: [CLOUDFLARE_API_TOKEN, CLOUDFLARE_API_TOKEN, 9bad-name]\n  runtime: [Shared]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [frontends.yml]\n",
  );
  files["apps/academorix/console/runway.yaml"] = unitFile(
    "console",
    "  folder: /apps/web\n  runtime: [Shared]",
  );
  const r = checkSecretsOffline(load(tree(files)));
  const msgs = r.errors.map((e) => e.message);
  assert.ok(msgs.some((m) => m.includes('"9bad-name"') && m.includes("not a secret name")));
  assert.ok(msgs.some((m) => m.includes("CLOUDFLARE_API_TOKEN is listed twice")));
  assert.ok(msgs.some((m) => m.includes("Shared is listed by console and by web")));
  assert.ok(r.errors.every((e) => e.id === "SEC1"));
});

test("SEC1: the same name in two lists of one unit is a warning, not an error", () => {
  const files = clean();
  files["apps/academorix/landing/runway.yaml"] = unitFile(
    "web",
    "  ci: [CLOUDFLARE_API_TOKEN]\n  runtime: [CLOUDFLARE_API_TOKEN]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [frontends.yml]\n",
  );
  const r = checkSecretsOffline(load(tree(files)));
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].message, /more than one list \(ci, runtime\)/);
});

test("SEC2: every sinks.encore name is declared by an Encore secret()", () => {
  const files = clean();
  files["services/runway.yaml"] = unitFile(
    "backend",
    "  ci: [ENCORE_CLIENT_ID]\n  sinks:\n    encore: [StripeKey, NoSuchSecret]",
  ).replace("kind: cloudflare-worker", "kind: encore-service-group");
  const r = checkSecretsOffline(load(tree(files)));
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].id, "SEC2");
  assert.match(r.errors[0].message, /NoSuchSecret/);
});

test("SEC3: derived [encore] and an Encore name listed by hand", () => {
  const files = clean();
  files["services/runway.yaml"] = unitFile(
    "backend",
    "  derived: [encore]\n  runtime: [StripeKey]\n  ci: [ENCORE_CLIENT_ID]",
  ).replace("kind: cloudflare-worker", "kind: encore-service-group");
  const r = checkSecretsOffline(load(tree(files)));
  const sec3 = r.errors.filter((e) => e.id === "SEC3");
  assert.equal(sec3.length, 1);
  assert.match(sec3[0].message, /StripeKey is an Encore secret\(\)/);
  // Without `derived`, the same list is allowed.
  files["services/runway.yaml"] = files["services/runway.yaml"].replace(
    "  derived: [encore]\n",
    "",
  );
  assert.deepEqual(checkSecretsOffline(load(tree(files))).errors, []);
});

test("SEC4: secrets.ci must appear in the unit's workflow or script; a unit with neither gets a warning", () => {
  const files = clean();
  files["apps/academorix/landing/runway.yaml"] = unitFile(
    "web",
    "  ci: [CLOUDFLARE_API_TOKEN, CLOUDFLARE_API_TOKEN_TYPO]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [frontends.yml]\n",
  );
  const r = checkSecretsOffline(load(tree(files)));
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].id, "SEC4");
  assert.match(r.errors[0].message, /CLOUDFLARE_API_TOKEN_TYPO/);
  // A prefix of a longer name does not count as a use.
  files[".github/workflows/frontends.yml"] =
    "env:\n  T: ${{ secrets.CLOUDFLARE_API_TOKEN_TYPO2 }}\n";
  files["apps/academorix/landing/runway.yaml"] = unitFile(
    "web",
    "  ci: [CLOUDFLARE_API_TOKEN_TYPO]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [frontends.yml]\n",
  );
  assert.equal(checkSecretsOffline(load(tree(files))).errors.length, 1);

  files["apps/academorix/landing/runway.yaml"] = unitFile(
    "web",
    "  ci: [CLOUDFLARE_API_TOKEN]",
    "legacy:\n  deploy:\n    by: manual\n    manual: a human does it\n",
  );
  const r2 = checkSecretsOffline(load(tree(files)));
  assert.deepEqual(r2.errors, []);
  assert.ok(r2.warnings.some((w) => w.id === "SEC4"));
});

test("version 1 files are read through `deploy`", () => {
  const files = clean();
  files["apps/academorix/landing/runway.yaml"] =
    "version: 1\nunit: web\nkind: cloudflare-worker-vite\ndeploy:\n  by: workflow\n  workflows: [frontends.yml]\nsecrets:\n  ci: [CLOUDFLARE_API_TOKEN, GONE_NAME]\n";
  const r = checkSecretsOffline(load(tree(files)));
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].message, /GONE_NAME/);
});

test("a unit file that does not parse is skipped, not a crash", () => {
  const files = clean();
  files["apps/academorix/landing/runway.yaml"] = "version: 2\n  unit: [broken\n";
  const r = checkSecretsOffline(load(tree(files)));
  assert.deepEqual(r.errors, []);
});

test("offline output carries names and file paths only", () => {
  const files = clean();
  files["apps/academorix/landing/runway.yaml"] = unitFile(
    "web",
    "  ci: [CLOUDFLARE_API_TOKEN, 9bad]",
    "legacy:\n  deploy:\n    by: workflow\n    workflows: [frontends.yml]\n",
  );
  const text = formatOffline(checkSecretsOffline(load(tree(files))));
  assert.match(text, /^ERROR {2}SEC1 apps\/academorix\/landing\/runway\.yaml:/m);
  assert.match(text, /secrets-check \(offline\): \d+ secret names declared, 1 error/);
});

// ---------------------------------------------------------------------------------------------
// Online (a fake fetch that answers with values).

const fakeApi =
  (byPath, calls = []) =>
  async (url, init) => {
    calls.push({ url: new URL(url), init });
    const u = new URL(url);
    const entry = byPath[u.searchParams.get("secretPath")];
    if (!entry) return { ok: false, status: 404, json: async () => ({ message: `no ${VALUE_A}` }) };
    if (typeof entry === "number")
      return {
        ok: false,
        status: entry,
        json: async () => ({ message: `denied ${TOKEN} ${VALUE_B}` }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        secrets: entry.map((k) => ({ secretKey: k, secretValue: VALUE_A, comment: VALUE_B })),
        imports: [{ secrets: [{ secretKey: "FromImport", secretValue: VALUE_B }] }],
      }),
    };
  };

const onlineFixture = () => {
  const files = clean();
  files["infra/platform/runway.yaml"] =
    "version: 2\nunit: infra-platform\nkind: cdk-app\nsecrets:\n  folder: /infra\n  manual: [OPS_TUNNEL_TOKEN, OPS_SMTP_PASSWORD]\n";
  return load(tree(files));
};

const assertNoSecrets = (thing) => {
  const s = typeof thing === "string" ? thing : JSON.stringify(thing);
  for (const v of [VALUE_A, VALUE_B, TOKEN]) assert.ok(!s.includes(v), `output holds ${v}`);
};

test("expectedByFolder places names by folder and lists the rest as unplaced", () => {
  const { units, rootFile } = onlineFixture();
  const { folders, unplaced } = expectedByFolder(units, rootFile);
  assert.deepEqual([...folders.keys()].sort(), ["/apps/web", "/infra"]);
  assert.deepEqual([...folders.get("/infra")].sort(), ["OPS_SMTP_PASSWORD", "OPS_TUNNEL_TOKEN"]);
  assert.ok(unplaced.includes("ENCORE_CLIENT_ID"));
  assert.ok(unplaced.includes("SANITY_AUTH_TOKEN"));
  assert.ok(!unplaced.includes("ResendApiKey"));
});

test("online: present and missing names, with values and the token never in the result", async () => {
  const fx = onlineFixture();
  const calls = [];
  const fetchImpl = fakeApi(
    {
      "/apps/web": ["CLOUDFLARE_API_TOKEN", "ResendApiKey", "SANITY_API_READ_TOKEN", "NotDeclared"],
      "/infra": ["OPS_TUNNEL_TOKEN"],
    },
    calls,
  );
  const r = await checkSecretsOnline({
    ...fx,
    env: "production",
    fetchImpl,
    token: TOKEN,
    project: "my-project",
  });
  assert.deepEqual(r.present, [
    "CLOUDFLARE_API_TOKEN",
    "OPS_TUNNEL_TOKEN",
    "ResendApiKey",
    "SANITY_API_READ_TOKEN",
  ]);
  assert.deepEqual(r.missing, ["OPS_SMTP_PASSWORD"]);
  assert.deepEqual(r.failures, []);
  assert.ok(!r.present.includes("NotDeclared") && !r.present.includes("FromImport"));
  assertNoSecrets(r);
  assertNoSecrets(formatOnline(r, "production"));
  assertNoSecrets(JSON.stringify(r, null, 2));

  // The request: the root's domain, the slug, the mapped environment (production -> prod), the folder.
  assert.equal(calls.length, 2);
  for (const c of calls) {
    assert.equal(c.url.origin, "https://eu.example-infisical.test");
    assert.equal(c.url.searchParams.get("workspaceSlug"), "my-project");
    assert.equal(c.url.searchParams.get("environment"), "prod");
    assert.equal(c.init.headers.Authorization, `Bearer ${TOKEN}`);
  }
  assert.deepEqual(calls.map((c) => c.url.searchParams.get("secretPath")).sort(), [
    "/apps/web",
    "/infra",
  ]);
});

test("online: a failing folder reports its HTTP status only, never the body", async () => {
  const fx = onlineFixture();
  const r = await checkSecretsOnline({
    ...fx,
    env: "staging",
    fetchImpl: fakeApi({ "/apps/web": 403, "/infra": ["OPS_TUNNEL_TOKEN", "OPS_SMTP_PASSWORD"] }),
    token: TOKEN,
    project: "p",
  });
  assert.deepEqual(r.failures, [{ folder: "/apps/web", status: 403 }]);
  assert.deepEqual(r.present, ["OPS_SMTP_PASSWORD", "OPS_TUNNEL_TOKEN"]);
  // Names of the failed folder are neither present nor missing: nothing was learned about them.
  assert.deepEqual(r.missing, []);
  assertNoSecrets(r);
  const text = formatOnline(r, "staging");
  assert.match(text, /failed {3}\/apps\/web: HTTP 403/);
  assertNoSecrets(text);
});

test("online: a request that throws (even with the token in its message) reports status 0 and no message", async () => {
  const fx = onlineFixture();
  const fetchImpl = async () => {
    throw new Error(`connect refused for Bearer ${TOKEN} ${VALUE_A}`);
  };
  const r = await checkSecretsOnline({ ...fx, env: "dev", fetchImpl, token: TOKEN, project: "p" });
  assert.deepEqual(
    r.failures.map((f) => f.status),
    [0, 0],
  );
  assertNoSecrets(r);
  assertNoSecrets(formatOnline(r, "dev"));
});

test("online: a body that is not JSON is a failure without its text", async () => {
  const fx = onlineFixture();
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError(`Unexpected token ${VALUE_A}`);
    },
  });
  const r = await checkSecretsOnline({ ...fx, env: "dev", fetchImpl, token: TOKEN, project: "p" });
  assert.equal(r.failures.length, 2);
  assertNoSecrets(r);
});

test("online: no token or project, an unmapped environment, or a non-https domain asks for nothing", async () => {
  const fx = onlineFixture();
  let called = 0;
  const fetchImpl = async () => {
    called += 1;
    return { ok: true, status: 200, json: async () => ({ secrets: [] }) };
  };
  const noToken = await checkSecretsOnline({ ...fx, env: "dev", fetchImpl, project: "p" });
  assert.ok(noToken.skipped);
  const noProject = await checkSecretsOnline({ ...fx, env: "dev", fetchImpl, token: TOKEN });
  assert.ok(noProject.skipped);
  const badEnv = await checkSecretsOnline({
    ...fx,
    env: "nowhere",
    fetchImpl,
    token: TOKEN,
    project: "p",
  });
  assert.match(badEnv.skipped, /no entry for nowhere/);
  const http = await checkSecretsOnline({
    ...fx,
    rootFile: {
      file: "runway.yaml",
      doc: { infisical: { domain: "http://insecure.test", environments: { dev: "dev" } } },
    },
    env: "dev",
    fetchImpl,
    token: TOKEN,
    project: "p",
  });
  assert.ok(http.skipped);
  assert.equal(called, 0);
  assert.match(formatOnline(noToken, "dev"), /skipped/);
});

// ---------------------------------------------------------------------------------------------
// The command line.

const run = (args, env = {}) => {
  const baseEnv = { ...process.env };
  delete baseEnv.INFISICAL_TOKEN;
  delete baseEnv.FIXTURE_PROJECT_SLUG;
  const r = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: { ...baseEnv, ...env },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test("cli: offline passes on a clean fixture and exits 1 on an error", () => {
  const ok = run(["--root", tree(clean())]);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /secrets-check \(offline\)/);

  const files = clean();
  files["services/runway.yaml"] = unitFile("backend", "  sinks:\n    encore: [Missing]").replace(
    "kind: cloudflare-worker",
    "kind: encore-service-group",
  );
  const bad = run(["--root", tree(files)]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /SEC2/);
});

test("cli: --format json prints the offline object", () => {
  const r = run(["--root", tree(clean()), "--format", "json"]);
  assert.equal(r.code, 0);
  const parsed = JSON.parse(r.out);
  assert.deepEqual(parsed.errors, []);
  assert.ok(parsed.names.includes("StripeKey"));
});

test("cli: --online without the token or the project variable prints a notice and exits 0", () => {
  const root = tree(clean());
  const a = run(["--root", root, "--online", "--env", "staging"]);
  assert.equal(a.code, 0);
  assert.match(a.out, /INFISICAL_TOKEN and FIXTURE_PROJECT_SLUG not set; nothing was checked/);
  const b = run(["--root", root, "--online"], { INFISICAL_TOKEN: TOKEN });
  assert.equal(b.code, 0);
  assert.match(b.out, /FIXTURE_PROJECT_SLUG not set/);
  assert.ok(!b.out.includes(TOKEN) && !b.err.includes(TOKEN));
  const j = run(["--root", root, "--online", "--format", "json"]);
  assert.equal(j.code, 0);
  assert.ok(JSON.parse(j.out).skipped);
});

test("cli: a bad --env or --format is a usage error", () => {
  assert.equal(run(["--root", tree(clean()), "--env", "moon"]).code, 2);
  assert.equal(run(["--root", tree(clean()), "--format", "xml"]).code, 2);
});

test("the real tree passes offline", () => {
  const repo = join(here, "..", "..", "..", "..", "..");
  const r = run(["--root", repo]);
  assert.equal(r.code, 0, r.out);
});
