// Self-check for figbot: argument parsing, JWT shape/signature, and that the manifests keep the
// "no Actions, no webhook" rule. Throwaway key, no network. Run: node --test packages/academorix/cli/__tests__/bots/figbot.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const figbot = (args, input) =>
  spawnSync(join(here, "../../src/core/scripts/bots/figbot"), args, {
    input,
    encoding: "utf8",
    env: { ...process.env, FIGBOT_ROOT: "/nonexistent" },
  });
const PRODUCTS = ["academorix", "figentra", "retail-os", "legal-os"];

test("usage errors exit 2 before touching any secret", () => {
  for (const args of [
    [],
    ["academorix"],
    ["nope", "gh"],
    ["academorix", "bogus"],
    ["academorix", "slack", "#c"],
    ["academorix", "linear", "comment", "ACA-1"],
    ["academorix", "linear", "issue", "ACA", "t"],
    ["academorix", "linear", "x"],
  ]) {
    const r = figbot(args);
    assert.equal(r.status, 2, `figbot ${args.join(" ")}: ${r.stderr}`);
    assert.doesNotMatch(r.stderr, /Infisical/);
  }
});

test("JWT is RS256 with iss, iat in the past and exp ≤ 10 minutes, and verifies", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const r = figbot(["_jwt", "424242"], privateKey.export({ type: "pkcs8", format: "pem" }));
  assert.equal(r.status, 0, r.stderr);
  const [h, p, s] = r.stdout.trim().split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(Buffer.from(p, "base64url"));
  const now = Math.floor(Date.now() / 1000);
  assert.equal(claims.iss, "424242");
  assert.ok(claims.iat <= now && claims.iat >= now - 120);
  assert.ok(claims.exp > now && claims.exp - claims.iat <= 600);
  assert.ok(verify("RSA-SHA256", Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, "base64url")));
});

test("a bad key fails instead of printing an unsigned token", () => {
  const r = figbot(["_jwt", "1"], "not a key\n");
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, "");
});

test("secret names match the runbook's list", () => {
  const names = figbot(["_names"]).stdout.trim().split("\n");
  assert.equal(names.length, 14);
  assert.ok(names.includes("FIGBOT_RETAIL_OS_GH_PRIVATE_KEY"));
  const runbook = readFileSync(
    join(here, "../../../../../apps/academorix/docs/src/internal/runbooks/bots.md"),
    "utf8",
  );
  for (const n of names)
    assert.match(
      runbook,
      new RegExp(n.replace(/RETAIL_OS|LEGAL_OS|ACADEMORIX|FIGENTRA/, "<PRODUCT>")),
    );
});

test("manifests: right permissions, no Actions/workflows, webhook inactive", () => {
  for (const p of PRODUCTS) {
    const m = JSON.parse(
      readFileSync(join(here, "../../src/config/bots", `github-app-${p}.json`), "utf8"),
    );
    assert.deepEqual(m.default_permissions, {
      contents: "write",
      pull_requests: "write",
      issues: "write",
      metadata: "read",
      checks: "read",
    });
    assert.equal(m.hook_attributes.active, false);
    assert.equal(m.redirect_url, "http://localhost:8787/github");
    assert.equal(m.name.toLowerCase().replaceAll(" ", "-"), `${p}-bot`);
  }
});

test("figbot's icon table matches icons.json", () => {
  const icons = JSON.parse(readFileSync(join(here, "../../src/config/bots/icons.json"), "utf8"));
  const src = readFileSync(join(here, "../../src/core/scripts/bots/figbot"), "utf8");
  for (const p of PRODUCTS)
    assert.match(
      src,
      new RegExp(`${p}\\) SLUG=${p}-bot NAME="[^"]+" ICON=${icons[p].replaceAll(".", "\\.")} `),
    );
});
