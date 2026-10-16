#!/usr/bin/env node
/*
 * Backlog 3D.5: the desktop CSP, channels and workspace hosts come from the build env.
 *   node --test scripts/*.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  DEFAULT_POSTHOG_HOST,
  apiOrigin,
  buildCsp,
  desktopConfig,
  extraOrigins,
  normaliseChannel,
  posthogOrigin,
  sentryOrigin,
} from "./desktop-config.mjs";

const connect = (csp) => /connect-src ([^;]*)/.exec(csp)?.[1].split(" ") ?? [];

test("the CSP carries only this build's API origin (+ its websocket)", () => {
  const { config } = desktopConfig("staging", {
    VITE_API_URL: "https://staging.api.academorix.com/",
  });
  const c = connect(config.app.security.csp);
  assert.ok(c.includes("https://staging.api.academorix.com"));
  assert.ok(c.includes("wss://staging.api.academorix.com"));
  assert.ok(
    !c.some((o) => o.includes("//api.academorix.com")),
    "production origin must not leak into staging",
  );
  assert.ok(!c.some((o) => o.startsWith("http://") || o.startsWith("ws://")));
});

test("no unsafe-eval, no bare wildcard source, no plain http", () => {
  const csp = buildCsp({ api: "https://api.example.com", extra: ["https://files.example.com"] });
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.doesNotMatch(csp, /(^|[\s;])\*([\s;]|$)/);
  assert.doesNotMatch(csp, /\bhttp:/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
});

test("API origin: https, not local, required", () => {
  assert.equal(apiOrigin("https://api.example.com/v1?x=1"), "https://api.example.com");
  assert.throws(() => apiOrigin(""), /required/);
  assert.throws(() => apiOrigin("   "), /required/);
  assert.throws(() => apiOrigin("http://api.example.com"), /https/);
  assert.throws(() => apiOrigin("https://localhost:4000"), /local/);
  assert.throws(() => apiOrigin("not a url"));
});

test("Sentry and PostHog join connect-src only when the build uses them", () => {
  const base = { VITE_API_URL: "https://api.example.com" };
  const none = connect(desktopConfig("production", base).config.app.security.csp);
  assert.ok(!none.some((o) => o.includes("sentry") || o.includes("posthog")));

  const withBoth = connect(
    desktopConfig("production", {
      ...base,
      VITE_SENTRY_DSN: "https://abc@o1.ingest.sentry.io/2",
      VITE_POSTHOG_KEY: "phc_public",
    }).config.app.security.csp,
  );
  assert.ok(withBoth.includes("https://o1.ingest.sentry.io"));
  assert.ok(withBoth.includes(DEFAULT_POSTHOG_HOST));
  assert.equal(sentryOrigin(""), null);
  assert.equal(posthogOrigin("", "https://x.example.com"), null);
  assert.equal(posthogOrigin("k", "https://ph.example.com/"), "https://ph.example.com");
  assert.throws(() => sentryOrigin("http://k@host/1"), /https/);
});

test("the PostHog default matches the web adapter's", () => {
  const src = readFileSync(
    new URL("../../../packages/figentra/analytics/src/adapters/posthog-web.ts", import.meta.url),
    "utf8",
  );
  assert.ok(src.includes(`apiHost = "${DEFAULT_POSTHOG_HOST}"`));
});

test("extra origins: https hosts only, one leading wildcard label at most", () => {
  assert.deepEqual(
    extraOrigins("https://a.example.com, https://*.b.example.com:8443 https://C.example.com/"),
    ["https://a.example.com", "https://*.b.example.com:8443", "https://c.example.com"],
  );
  assert.deepEqual(extraOrigins(""), []);
  for (const bad of [
    "*",
    "https://*",
    "https://*.com",
    "http://a.example.com",
    "https://a.example.com/path",
    "a.example.com",
  ])
    assert.throws(() => extraOrigins(bad), /DESKTOP_CONNECT_ORIGINS/, bad);
});

test("channels install side by side and never share an identifier", () => {
  const env = { VITE_API_URL: "https://api.example.com" };
  const s = desktopConfig("stage", env);
  const p = desktopConfig("prod", env);
  assert.equal(s.channel, "staging");
  assert.equal(p.channel, "production");
  assert.notEqual(s.config.identifier, p.config.identifier);
  assert.equal(s.config.identifier, `${p.config.identifier}.staging`);
  assert.notEqual(s.config.productName, p.config.productName);
  assert.throws(() => normaliseChannel("development"));
  assert.throws(() => normaliseChannel(undefined));
});

test("workspace apex follows the channel, or VITE_CONSOLE_APEX when the owner has chosen (3.14)", () => {
  const env = { VITE_API_URL: "https://api.example.com" };
  assert.equal(desktopConfig("production", env).apex, "console.academorix.com");
  assert.equal(desktopConfig("staging", env).apex, "staging.console.academorix.com");
  assert.equal(
    desktopConfig("production", { ...env, VITE_CONSOLE_APEX: "Console.Academorix.App" }).apex,
    "console.academorix.app",
  );
  assert.throws(
    () =>
      desktopConfig("production", { ...env, VITE_CONSOLE_APEX: "https://console.academorix.app" }),
    /bare host/,
  );
});

test("the updater is configured by the env as a pair, or not at all", () => {
  const env = { VITE_API_URL: "https://api.example.com" };
  assert.equal(desktopConfig("production", env).config.plugins, undefined);
  const withPair = desktopConfig("production", {
    ...env,
    DESKTOP_UPDATER_ENDPOINT: "https://updates.example.com/{{target}}/{{arch}}/{{current_version}}",
    DESKTOP_UPDATER_PUBKEY: "public-key-value",
  }).config.plugins.updater;
  assert.deepEqual(withPair.endpoints, [
    "https://updates.example.com/{{target}}/{{arch}}/{{current_version}}",
  ]);
  assert.equal(withPair.pubkey, "public-key-value");
  assert.throws(
    () =>
      desktopConfig("production", { ...env, DESKTOP_UPDATER_ENDPOINT: "https://u.example.com/x" }),
    /together/,
  );
  assert.throws(
    () => desktopConfig("production", { ...env, DESKTOP_UPDATER_PUBKEY: "k" }),
    /together/,
  );
  assert.throws(
    () =>
      desktopConfig("production", {
        ...env,
        DESKTOP_UPDATER_ENDPOINT: "http://u.example.com/x",
        DESKTOP_UPDATER_PUBKEY: "k",
      }),
    /https/,
  );
});
