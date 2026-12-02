/*
 * IndexNow for the landing (ACA-2874 item 2): the key file, the sitemap-diff URL selection and the
 * production-only guard of `src/functions/marketing/indexnow.function.ts`, plus the wiring of the route, the post-deploy script
 * and the workflow step. Pure: nothing here reaches the network.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY_PATH,
  INDEXNOW_MAX_URLS,
  changedUrls,
  indexNowAllowed,
  indexNowKey,
  indexNowKeyFile,
  indexNowMayPost,
  indexNowSubmission,
  parseSitemap,
  siteHost,
} from "../../src/functions/marketing/indexnow.function.ts";

const SITE = "https://academorix.com";

/** A sitemap with one `<url>` per [path, lastmod] pair (lastmod null = undated). */
function sitemap(pairs, host = "academorix.com") {
  const urls = pairs.map(
    ([path, mod]) =>
      `<url><loc>https://${host}${path}</loc>` +
      `<xhtml:link rel="alternate" hreflang="ar" href="https://${host}/ar${path}"/>` +
      (mod ? `<lastmod>${mod}</lastmod>` : "") +
      `<changefreq>weekly</changefreq><priority>0.8</priority></url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join("")}</urlset>`;
}

/** The submission for a diff; the environment is "prod" unless one is passed (even undefined). */
const submit = (before, after, ...rest) => {
  const [env, site = SITE] = rest.length > 0 ? rest : ["prod"];
  return indexNowSubmission({ env, siteUrl: site, beforeXml: before, afterXml: after });
};
const listOf = (s) => JSON.parse(s.body).urlList;

describe("the key file", () => {
  it("serves the key as text/plain, and the key is derived from the host", () => {
    const file = indexNowKeyFile(SITE);
    assert.ok(file);
    assert.match(file.headers["content-type"], /^text\/plain/);
    assert.equal(file.body, indexNowKey("academorix.com"));
    assert.match(file.body, /^[0-9a-f]{32}$/);
  });

  it("differs per host, is stable, and is refused for an invalid site", () => {
    assert.notEqual(indexNowKey("academorix.com"), indexNowKey("staging.academorix.com"));
    assert.equal(indexNowKey("academorix.com"), indexNowKey("Academorix.com"));
    assert.equal(indexNowKey("not a host"), null);
    assert.equal(indexNowKeyFile("not a url"), null);
    assert.equal(indexNowKeyFile("http://academorix.com"), null);
  });

  it("is named as keyLocation at the documented path", () => {
    const s = submit(sitemap([]), sitemap([["/", "2026-11-01"]]));
    const body = JSON.parse(s.body);
    assert.equal(INDEXNOW_KEY_PATH, "/indexnow-key.txt");
    assert.equal(body.keyLocation, `${SITE}${INDEXNOW_KEY_PATH}`);
    assert.equal(body.key, indexNowKey("academorix.com"));
    assert.equal(body.host, "academorix.com");
    assert.equal(s.url, INDEXNOW_ENDPOINT);
  });

  it("is served by src/app/indexnow-key.txt/route.ts from the pure helper", () => {
    const route = readFileSync(
      new URL("../../src/app/indexnow-key.txt/route.ts", import.meta.url),
      "utf8",
    );
    assert.match(route, /indexNowKeyFile\(SITE_URL\)/);
    assert.match(route, /new Response\(file\.body, \{ headers: file\.headers \}\)/);
  });

  it("holds no secret: the library reads no environment and no secret()", () => {
    const lib = readFileSync(
      new URL("../../src/functions/marketing/indexnow.function.ts", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(lib, /process\.env|secret\(/);
  });
});

describe("parseSitemap", () => {
  it("reads loc and lastmod, ignores xhtml alternates, decodes entities", () => {
    const xml = sitemap([
      ["/a?x=1&amp;y=2", "2026-11-02"],
      ["/b", null],
    ]);
    assert.deepEqual(parseSitemap(xml), [
      { url: "https://academorix.com/a?x=1&y=2", lastModified: "2026-11-02" },
      { url: "https://academorix.com/b", lastModified: null },
    ]);
  });

  it("an empty or broken sitemap lists nothing", () => {
    assert.deepEqual(parseSitemap(""), []);
    assert.deepEqual(parseSitemap("<urlset></urlset>"), []);
    assert.deepEqual(parseSitemap("<url><lastmod>2026-01-01</lastmod></url>"), []);
  });
});

describe("URL selection from the sitemap diff", () => {
  const before = sitemap([
    ["/", "2026-10-01"],
    ["/pricing", "2026-10-01"],
    ["/about", null],
    ["/gone", "2026-09-01"],
  ]);

  it("chooses added and changed URLs and drops unchanged and removed ones", () => {
    const after = sitemap([
      ["/", "2026-10-01"], // unchanged
      ["/pricing", "2026-11-20"], // changed
      ["/about", null], // unchanged, undated
      ["/sports/football", "2026-11-20"], // added
    ]);
    assert.deepEqual(listOf(submit(before, after)), [`${SITE}/pricing`, `${SITE}/sports/football`]);
  });

  it("a page that lost its lastmod is not a change, one that gained it is", () => {
    const after = sitemap([
      ["/", null],
      ["/about", "2026-11-20"],
    ]);
    assert.deepEqual(listOf(submit(before, after)), [`${SITE}/about`]);
  });

  it("submits nothing when nothing changed", () => {
    assert.equal(submit(before, before), null);
    assert.deepEqual(changedUrls(parseSitemap(before), parseSitemap(before)), []);
  });

  it("drops URLs on other hosts, other schemes and invalid URLs", () => {
    const after = sitemap([["/new", "2026-11-20"]]).replace(
      "</urlset>",
      "<url><loc>https://other.example/new</loc></url>" +
        "<url><loc>http://academorix.com/insecure</loc></url>" +
        "<url><loc>https://www.academorix.com/www</loc></url>" +
        "<url><loc>not a url</loc></url></urlset>",
    );
    assert.deepEqual(listOf(submit(sitemap([]), after)), [`${SITE}/new`]);
  });

  it("removes duplicates", () => {
    const after = sitemap([
      ["/dup", "2026-11-20"],
      ["/dup", "2026-11-20"],
      ["/dup", "2026-11-21"],
    ]);
    assert.deepEqual(listOf(submit(sitemap([]), after)), [`${SITE}/dup`]);
  });

  it("caps one submission at the protocol limit", () => {
    const many = Array.from({ length: INDEXNOW_MAX_URLS + 5 }, (_, i) => [`/p/${i}`, "2026-11-20"]);
    const list = listOf(submit(sitemap([]), sitemap(many)));
    assert.equal(INDEXNOW_MAX_URLS, 10_000);
    assert.equal(list.length, INDEXNOW_MAX_URLS);
    assert.equal(list[0], `${SITE}/p/0`);
  });

  it("an invalid site gives no submission", () => {
    assert.equal(submit(before, sitemap([["/x", "2026-11-20"]]), "prod", "not a url"), null);
  });
});

describe("the production-only guard", () => {
  const after = sitemap([["/new", "2026-11-20"]]);

  it("only the env prod on a production host submits", () => {
    assert.ok(submit(sitemap([]), after, "prod"));
    const www = sitemap([["/new", "2026-11-20"]], "www.academorix.com");
    assert.ok(submit(sitemap([]), www, "prod", "https://www.academorix.com"));
    assert.equal(indexNowAllowed("prod", SITE), true);
  });

  it("dev, staging, preview, an unset env and anything else give no submission", () => {
    for (const env of [
      "dev",
      "staging",
      "staging-aws",
      "preview",
      "production",
      "PROD",
      " prod",
      "production-aws",
      "",
      undefined,
    ]) {
      assert.equal(submit(sitemap([]), after, env), null, String(env));
      assert.equal(indexNowAllowed(env, SITE), false, String(env));
    }
  });

  it("a non-production host gives none even for prod", () => {
    for (const site of [
      "https://staging.academorix.com",
      "https://academorix-web-dev.academorix.workers.dev",
      "https://pr-12-academorix-web-preview.academorix.workers.dev",
      "http://localhost:3000",
      "http://academorix.com",
      "https://academorix.com.evil.example",
      "",
    ]) {
      assert.equal(submit(sitemap([]), after, "prod", site), null, site);
    }
  });

  it("the network is reached only by prod, in CI, and not as a dry run", () => {
    const base = { env: "prod", siteUrl: SITE, ci: true, dryRun: false };
    assert.equal(indexNowMayPost(base), true);
    assert.equal(indexNowMayPost({ ...base, ci: false }), false); // an agent or a laptop
    assert.equal(indexNowMayPost({ ...base, dryRun: true }), false);
    assert.equal(indexNowMayPost({ ...base, env: "staging" }), false);
    assert.equal(indexNowMayPost({ ...base, env: undefined }), false);
    assert.equal(indexNowMayPost({ ...base, siteUrl: "https://staging.academorix.com" }), false);
  });

  it("siteHost reads https origins only", () => {
    assert.equal(siteHost(SITE), "academorix.com");
    assert.equal(siteHost("http://academorix.com"), null);
    assert.equal(siteHost("nope"), null);
  });
});

describe("the post-deploy wiring", () => {
  const wf = readFileSync(
    new URL("../../../../../.github/workflows/frontends.yml", import.meta.url),
    "utf8",
  );
  const script = readFileSync(new URL("../indexnow-ping.mjs", import.meta.url), "utf8");

  it("the workflow snapshots the sitemap, then pings after the smoke, for prod web/all only", () => {
    const snap = wf.indexOf("name: IndexNow snapshot");
    const deploy = wf.indexOf("name: Build + deploy\n");
    const smoke = wf.indexOf("name: Post-deploy smoke");
    const ping = wf.indexOf("name: IndexNow ping");
    assert.ok(snap > 0 && deploy > 0 && smoke > 0 && ping > 0);
    assert.ok(snap < deploy, "the snapshot is taken before the deploy");
    assert.ok(ping > smoke, "the ping runs after the smoke");
    const step = wf.slice(wf.lastIndexOf("- if:", ping), ping + 450);
    assert.match(step, /env\.DEPLOY_TARGET == 'prod'/);
    assert.match(step, /contains\(fromJSON\('\["all","web"\]'\), inputs\.target \|\| 'all'\)/);
    assert.match(step, /indexnow-ping\.mjs --env "\$INDEXNOW_ENV"/);
  });

  it("the script sends only through the guarded helpers and never takes a secret", () => {
    assert.match(script, /indexNowMayPost/);
    assert.doesNotMatch(script, /process\.env\.(?!GITHUB_ACTIONS)/);
    assert.equal((script.match(/method: "POST"/g) ?? []).length, 1);
  });
});
