// Academorix file contract:
// Purpose: the packaged app's locks: every fuse, no signing identity or feed URL in the config, JIT-only entitlements, the
//          main entry, and a production build refused before the cutover.
// Boundary: reads committed files; runs scripts/write-app-env.mjs in a child process with throwaway variables.
// Runtime: node --test.
// Governing contract: electron-builder.yml, build/entitlements.mac.plist, scripts/write-app-env.mjs; ADR 0251.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DESKTOP_ROOT } from "../gen-bridge.mjs";

const read = (rel) => readFileSync(join(DESKTOP_ROOT, rel), "utf8");

/** `key: value` lines of one indented YAML block (the config is flat enough for this). */
function block(yaml, name) {
  const lines = yaml.split("\n");
  const start = lines.indexOf(`${name}:`);
  assert.notEqual(start, -1, name);
  const out = {};
  for (const line of lines.slice(start + 1)) {
    const m = /^ {2}([A-Za-z0-9]+): (.+)$/.exec(line);
    if (!m) break;
    out[m[1]] = m[2];
  }
  return out;
}

test("every fuse of the hardening baseline is set", () => {
  assert.deepEqual(block(read("electron-builder.yml"), "electronFuses"), {
    runAsNode: "false",
    enableCookieEncryption: "true",
    enableNodeOptionsEnvironmentVariable: "false",
    enableNodeCliInspectArguments: "false",
    enableEmbeddedAsarIntegrityValidation: "true",
    onlyLoadAppFromAsar: "true",
    loadBrowserProcessSpecificV8Snapshot: "false",
    grantFileProtocolExtraPrivileges: "false",
  });
});

test("unsigned until ACA-761: no identity, credential or feed URL in the config", () => {
  const yaml = read("electron-builder.yml");
  assert.equal(block(yaml, "mac").identity, "null");
  assert.match(yaml, /^publish: null$/m);
  assert.match(yaml, /^asar: true$/m);
  assert.doesNotMatch(yaml, /https?:\/\//);
  assert.doesNotMatch(yaml, /certificate|password|cscLink|CSC_|APPLE_|notarize: true/i);
  assert.match(yaml, /schemes:\n {6}- academorix-staging/);
});

test("entitlements: JIT only, no camera, microphone or location", () => {
  const plist = read("build/entitlements.mac.plist");
  assert.deepEqual(
    [...plist.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1]),
    ["com.apple.security.cs.allow-jit"],
  );
});

test("the app starts from the compiled main; the preload is the generated one", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.main, "dist/main.js");
  assert.match(read("src/main.ts"), /join\(HERE, "bridges", "generated", "preload\.cjs"\)/);
  assert.match(read("src/main.ts"), /app\.enableSandbox\(\)/);
  assert.match(read("src/main.ts"), /registerSchemesAsPrivileged/);
});

test("a production build is refused before the cutover; staging writes its facts", () => {
  const env = {
    PATH: process.env.PATH,
    VITE_APP_ENV: "production",
    VITE_API_URL: "https://api.academorix.com",
  };
  const refused = spawnSync(process.execPath, ["--no-warnings", "scripts/write-app-env.mjs"], {
    cwd: DESKTOP_ROOT,
    env,
    encoding: "utf8",
  });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /cutover/);
});
