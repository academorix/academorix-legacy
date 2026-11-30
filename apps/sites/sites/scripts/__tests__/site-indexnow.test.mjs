/**
 * SEO-T14 (audit A11): a publish tells IndexNow (Bing, Yandex) which pages of the site's primary
 * host changed. The key is derived per host from the Worker's token, never stored, and the
 * submission only names pages the sitemap lists on that one host.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY_PATH,
  INDEXNOW_MAX_URLS,
  indexNowKey,
  indexNowSubmission,
} from "../../src/functions/indexnow.function.ts";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");

const TOKEN = "test-token-not-a-real-value";
const HOST = "falcons.sites.academorix.com";

test("the key is 32 hex characters, per host, derived from the token under its own label", () => {
  const key = indexNowKey(TOKEN, HOST);
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(key, indexNowKey(TOKEN, "Falcons.Sites.Academorix.com:443"));
  assert.notEqual(key, indexNowKey(TOKEN, "eagles.sites.academorix.com"));
  assert.notEqual(key, indexNowKey("another-token", HOST));
  assert.equal(
    key,
    createHmac("sha256", TOKEN).update(`indexnow:${HOST}`).digest("hex").slice(0, 32),
  );
  assert.ok(!key.includes(TOKEN));
});

test("no token or no valid host: no key", () => {
  assert.equal(indexNowKey(undefined, HOST), null);
  assert.equal(indexNowKey("", HOST), null);
  assert.equal(indexNowKey(TOKEN, "not a host/"), null);
});

test("a submission names the primary host, its key file and its own https pages only", () => {
  const s = indexNowSubmission({
    token: TOKEN,
    primaryHost: HOST,
    urls: [
      `https://${HOST}`,
      `https://${HOST}/ar`,
      `https://${HOST}/ar`,
      `http://${HOST}/about`,
      "https://other.example.com/",
      "not a url",
    ],
  });
  assert.ok(s);
  assert.equal(s.url, INDEXNOW_ENDPOINT);
  const body = JSON.parse(s.body);
  assert.deepEqual(Object.keys(body).sort(), ["host", "key", "keyLocation", "urlList"]);
  assert.equal(body.host, HOST);
  assert.equal(body.key, indexNowKey(TOKEN, HOST));
  assert.equal(body.keyLocation, `https://${HOST}${INDEXNOW_KEY_PATH}`);
  assert.deepEqual(body.urlList, [`https://${HOST}/`, `https://${HOST}/ar`]);
});

test("nothing to send without a token or a page", () => {
  assert.equal(
    indexNowSubmission({ token: undefined, primaryHost: HOST, urls: [`https://${HOST}/`] }),
    null,
  );
  assert.equal(indexNowSubmission({ token: TOKEN, primaryHost: HOST, urls: [] }), null);
  assert.equal(
    indexNowSubmission({ token: TOKEN, primaryHost: HOST, urls: ["https://other.example.com/"] }),
    null,
  );
});

test("a submission is capped at the protocol's limit", () => {
  const urls = Array.from({ length: INDEXNOW_MAX_URLS + 5 }, (_, i) => `https://${HOST}/p${i}`);
  const body = JSON.parse(indexNowSubmission({ token: TOKEN, primaryHost: HOST, urls }).body);
  assert.equal(body.urlList.length, INDEXNOW_MAX_URLS);
});

test("the purge pings after its answer, production only, and the key file stays on the primary host", () => {
  const route = read("src", "src", "app", "api", "revalidate", "route.ts");
  assert.match(route, /after\(\(\) => pingSearchEngines\(hosts, token\)\)/);
  assert.match(route, /if \(!siteIndexable\(\)\) return;/);
  const keyFile = read("src", "src", "app", "indexnow-key.txt", "route.ts");
  assert.match(keyFile, /host === found\.primaryHost && siteIndexable\(\)/);
  assert.match(keyFile, /SITES_REVALIDATE_TOKEN/);
});
