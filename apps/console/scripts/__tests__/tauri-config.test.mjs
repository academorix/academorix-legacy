import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp, imageHosts, localSigning, overlay } from "../tauri-config.mjs";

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
