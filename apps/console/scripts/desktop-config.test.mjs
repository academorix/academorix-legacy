#!/usr/bin/env node
/* Backlog 3D.5: the desktop CSP and channel identity come from the build environment. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildDesktopConfig, originOf, socketOrigin } from "./desktop-config.mjs";

test("the API origin and its socket go into connect-src, from the env", () => {
  const c = buildDesktopConfig({ appEnv: "production", apiUrl: "https://api.example.test/v1/" });
  const csp = c.app.security.csp;
  assert.match(csp, /connect-src[^;]*https:\/\/api\.example\.test(?=[ ;])/);
  assert.match(csp, /connect-src[^;]*wss:\/\/api\.example\.test/);
  assert.doesNotMatch(csp, /academorix\.com/); // nothing hard-coded
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /script-src 'self'(;|$)/);
});

test("staging is its own app: name and identifier differ", () => {
  const s = buildDesktopConfig({ appEnv: "staging", apiUrl: "https://stg.example.test" });
  const p = buildDesktopConfig({ appEnv: "production", apiUrl: "https://api.example.test" });
  assert.notEqual(s.identifier, p.identifier);
  assert.match(s.productName, /Staging/);
  assert.equal(p.identifier, "app.academorix.console");
});

test("a build without an API origin, or a bad channel / version, is refused", () => {
  assert.throws(() => buildDesktopConfig({ appEnv: "production" }), /VITE_API_URL/);
  assert.throws(
    () => buildDesktopConfig({ appEnv: "development", apiUrl: "http://localhost:4000" }),
    /staging or production/,
  );
  assert.throws(
    () => buildDesktopConfig({ appEnv: "production", apiUrl: "http://api.example.test" }),
    /https/,
  );
  assert.throws(
    () =>
      buildDesktopConfig({ appEnv: "staging", apiUrl: "https://s.example.test", version: "v1" }),
    /semver/,
  );
});

test("the sentry ingest host (never its key) and a custom PostHog host join connect-src", () => {
  const c = buildDesktopConfig({
    appEnv: "production",
    apiUrl: "https://api.example.test",
    sentryDsn: "https://publickey@o123.ingest.sentry.io/456",
    posthogHost: "https://ph.example.test",
  });
  const csp = c.app.security.csp;
  assert.match(csp, /https:\/\/o123\.ingest\.sentry\.io/);
  assert.doesNotMatch(csp, /publickey/);
  assert.match(csp, /https:\/\/ph\.example\.test/);
});

test("the version is the console release when given", () => {
  assert.equal(
    buildDesktopConfig({ appEnv: "production", apiUrl: "https://a.example.test", version: "1.4.2" })
      .version,
    "1.4.2",
  );
});

test("origin helpers", () => {
  assert.equal(originOf("https://a.test/x?y"), "https://a.test");
  assert.equal(originOf("javascript:alert(1)"), null);
  assert.equal(socketOrigin("http://localhost:4000"), "ws://localhost:4000");
});

test("a Windows signing command is passed through, and only when given", () => {
  const base = { appEnv: "production", apiUrl: "https://a.example.test" };
  assert.equal(buildDesktopConfig(base).bundle.windows, undefined);
  assert.equal(
    buildDesktopConfig({ ...base, windowsSignCommand: " sign-tool %1 " }).bundle.windows
      .signCommand,
    "sign-tool %1",
  );
});
