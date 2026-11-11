import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp, localSigning, overlay } from "./tauri-config.mjs";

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
