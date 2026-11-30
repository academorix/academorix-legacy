/**
 * The website's forms on the public site (booking-forms, w3-booking-forms) and the integration
 * guards around them (w3d-site, 15 Nov 2026):
 *
 *   - the site never reads a visitor's credentials (site-edge.test.mjs pins it for every module);
 *   - the forms' Worker token comes from the Worker's environment only, in its own header, never
 *     as `Authorization` and never from the request;
 *   - the security check's CSP opens Cloudflare's challenge origin on the form paths only.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CONTENT_SECURITY_POLICY,
  contentSecurityPolicy,
  isFormPath,
  withResponseHeaders,
} from "../../src/functions/security-headers.function.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

test("the forms' Worker token comes from the environment, in its own header", () => {
  const api = code(read("src", "components", "site", "booking-forms", "api.ts"));
  assert.match(api, /const token = process\.env\.SITES_FORMS_TOKEN\?\.trim\(\);/);
  assert.match(api, /h\["X-Sites-Forms-Token"\] = token;/);
  assert.equal(/authorization/i.test(api), false);
  assert.equal(/cookie/i.test(api), false);
  // The only request header it reads is the edge address, for the per-network limits.
  const reads = [...api.matchAll(/\.get\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(reads, ["cf-connecting-ip"]);
});

test("the security check's origin is allowed on the form paths only", () => {
  const forms = [
    "/trial",
    "/ar/trial/when",
    "/register/details",
    "/ru/register/confirm/",
    "/trial/done",
    "/~embed/trial",
    "/ar/~embed/enquiry",
    "/~embed/register/",
    "/embed/en/enquiry",
    "/embed/ar/trial",
    "/contact",
    "/ar/contact",
  ];
  for (const p of forms) assert.equal(isFormPath(p), true, p);
  for (const p of [
    "/",
    "/programmes",
    "/trial/other",
    "/ar/news",
    "/~embed/schedule",
    "/trials",
    "/contact/x",
  ])
    assert.equal(isFormPath(p), false, p);
  const formCsp = contentSecurityPolicy("/trial");
  const plainCsp = contentSecurityPolicy("/");
  assert.match(formCsp, /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(formCsp, /frame-src https:\/\/challenges\.cloudflare\.com/);
  assert.equal(plainCsp, CONTENT_SECURITY_POLICY, "every other path keeps today's policy");
  assert.match(formCsp, /connect-src 'self'/);
  // The response helper takes the path and keeps today's policy without one.
  const res = withResponseHeaders(new Response("x"), "production", "/register");
  assert.match(res.headers.get("Content-Security-Policy"), /challenges\.cloudflare\.com/);
  const plain = withResponseHeaders(new Response("x"), "production");
  assert.equal(plain.headers.get("Content-Security-Policy").includes("challenges"), false);
  // The Worker passes the visited path.
  assert.match(
    read("src", "worker", "custom-worker.mjs"),
    /withResponseHeaders\(withoutSetCookie\(res\), env\.ACADEMORIX_APP_ENV, path\)/,
  );
});

test("the security check follows a failed answer in the same render, not one pass later in an effect", () => {
  const src = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "..",
      "src",
      "components",
      "site",
      "booking-forms",
      "challenge.tsx",
    ),
    "utf8",
  );
  // The state follows resetKey / failedFromServer while rendering, keyed on both.
  assert.match(
    src,
    /const failedHere = resetKey !== 0 && failedFromServer > 0 && failedFromServer === resetKey;/,
  );
  assert.match(
    src,
    /if \(seen\.resetKey !== resetKey \|\| seen\.failedFromServer !== failedFromServer\) \{/,
  );
  assert.match(src, /if \(resetKey !== 0\) setState\(failedHere \? "bad" : "idle"\);/);
  // The effect keeps only the side effects: tell the form, reset Turnstile, clear `asked`; it sets no state.
  const effect = src.slice(src.indexOf("useEffect(() => {\n    if (resetKey === 0) return;"));
  const body = effect.slice(0, effect.indexOf("[resetKey, failedFromServer]"));
  assert.doesNotMatch(body, /setState\(/);
  assert.match(body, /report\.current\("bad", null\)/);
  assert.match(body, /report\.current\("idle", null\)/);
  assert.match(body, /api\.current\.reset\(id\.current\)/);
});
