import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp, imageHosts, localSigning, overlay, posthogSources } from "../tauri-config.mjs";

test("CSP carries only the build's API origin", () => {
  const csp = buildCsp("https://staging.api.academorix.com/");
  assert.match(
    csp,
    /connect-src 'self' https:\/\/staging\.api\.academorix\.com wss:\/\/staging\.api\.academorix\.com;/,
  );
  assert.doesNotMatch(csp, /https:\/\/api\.academorix\.com/);
});
test("rejects missing or insecure origins", () => {
  assert.throws(() => buildCsp(""));
  assert.throws(() => buildCsp("http://api.example.com"));
});
test("a local signing identity is opt-in and never reaches a production build", () => {
  const identity = "Apple Development: Someone (ABCDE12345)";
  assert.equal(localSigning({}), null);
  assert.deepEqual(localSigning({ ACADEMORIX_LOCAL_SIGN_IDENTITY: identity }), {
    bundle: { macOS: { signingIdentity: identity } },
  });
  assert.equal(
    localSigning({ ACADEMORIX_LOCAL_SIGN_IDENTITY: identity, VITE_APP_ENV: "production" }),
    null,
  );
  const built = overlay({ VITE_API_URL: "https://staging.api.academorix.com" });
  assert.equal(built.bundle, undefined);
  assert.match(built.app.security.csp, /staging\.api\.academorix\.com/);
});
test("pictures load from the app, the API and the named hosts, never from any https site", () => {
  const csp = buildCsp(
    "https://api.academorix.com",
    "https://media.academorix.com, https://*.storage.example.com",
  );
  assert.match(
    csp,
    /img-src 'self' data: blob: https:\/\/api\.academorix\.com https:\/\/media\.academorix\.com https:\/\/\*\.storage\.example\.com;/,
  );
  assert.doesNotMatch(csp, /img-src[^;]* https:(\s|;)/);
  const built = overlay({
    VITE_API_URL: "https://api.academorix.com",
    DESKTOP_IMG_HOSTS: "https://media.academorix.com",
  });
  assert.match(
    built.app.security.csp,
    /img-src 'self' data: blob: https:\/\/api\.academorix\.com https:\/\/media\.academorix\.com;/,
  );
});
test("a picture host must be a bare https origin", () => {
  assert.deepEqual(imageHosts(""), []);
  assert.deepEqual(imageHosts(undefined), []);
  assert.deepEqual(imageHosts("https://a.example.com  https://*.b.example.com"), [
    "https://a.example.com",
    "https://*.b.example.com",
  ]);
  for (const bad of [
    "https:",
    "*",
    "http://a.example.com",
    "https://a.example.com/path",
    "https://a.example.com:8443",
    "https://*",
    "https://a.*.example.com",
    "data:",
    "'unsafe-inline'",
    "https://a.example.com;script-src",
  ])
    assert.throws(() => imageHosts(bad), bad);
});
test("without a list the build keeps its pictures (any https) rather than lose them", () => {
  assert.match(buildCsp("https://api.academorix.com"), /img-src 'self' data: blob: https:;/);
});
test("PostHog (ACA-2643): only its ingestion origin and asset host, only with a key", () => {
  assert.equal(posthogSources(undefined, "https://eu.i.posthog.com"), null);
  assert.equal(posthogSources("  ", undefined), null);
  const eu = posthogSources("phc_test", undefined);
  assert.deepEqual(eu, {
    api: "https://eu.i.posthog.com",
    assets: "https://eu-assets.i.posthog.com",
  });
  const csp = buildCsp("https://api.academorix.com", "https://media.academorix.com", eu);
  assert.match(csp, /; script-src 'self' https:\/\/eu-assets\.i\.posthog\.com;/);
  assert.match(
    csp,
    /; connect-src 'self' https:\/\/api\.academorix\.com wss:\/\/api\.academorix\.com https:\/\/eu\.i\.posthog\.com https:\/\/eu-assets\.i\.posthog\.com;/,
  );
  assert.doesNotMatch(csp, /'unsafe-eval'|script-src[^;]*https:(\s|;)|\*/);
  assert.deepEqual(posthogSources("phc_test", "https://us.i.posthog.com"), {
    api: "https://us.i.posthog.com",
    assets: "https://us-assets.i.posthog.com",
  });
  // A reverse proxy serves both from its own origin: named once.
  const proxied = buildCsp(
    "https://api.academorix.com",
    "",
    posthogSources("phc_test", "https://e.academorix.com/ingest"),
  );
  assert.match(
    proxied,
    /connect-src 'self' https:\/\/api\.academorix\.com wss:\/\/api\.academorix\.com https:\/\/e\.academorix\.com;/,
  );
  for (const bad of [
    "http://eu.i.posthog.com",
    "eu.i.posthog.com",
    "https://eu.i.posthog.com/?a=1",
  ])
    assert.throws(() => posthogSources("phc_test", bad), bad);
});
test("without a PostHog key the desktop CSP is unchanged: no script-src, no PostHog origin", () => {
  const csp = overlay({ VITE_API_URL: "https://api.academorix.com" }).app.security.csp;
  assert.doesNotMatch(csp, /posthog|script-src/);
  const withKey = overlay({
    VITE_API_URL: "https://api.academorix.com",
    VITE_POSTHOG_KEY: "phc_test",
    VITE_POSTHOG_HOST: "https://eu.i.posthog.com",
  }).app.security.csp;
  assert.match(withKey, /script-src 'self' https:\/\/eu-assets\.i\.posthog\.com;/);
});
