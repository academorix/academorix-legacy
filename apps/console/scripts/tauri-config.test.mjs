import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCsp } from "./tauri-config.mjs";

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
