/*
 * Post-deploy IndexNow ping for the landing (ACA-2874 item 2). Run by .github/workflows/frontends.yml
 * after a PRODUCTION deploy of the landing (target web or all), never by hand:
 *
 *   node apps/academorix/landing/scripts/indexnow-ping.mjs --env prod --site https://academorix.com --before before.xml
 *
 * `--before` is the production sitemap saved before the deploy; the new sitemap is read from the
 * live site (GET only, a few attempts while the edge catches up) or from `--after <file>`. The
 * URLs that were added or whose lastmod changed go to the IndexNow endpoint in one POST.
 *
 * Fails closed (src/functions/marketing/indexnow.function.ts): it POSTs only when `--env` is exactly "prod", the site is a
 * production host, this is the GitHub Actions runner and `--dry-run` is not given. Anywhere else
 * (an agent, a laptop, dev, staging, preview) it prints what it would do and stops; it then reads
 * only the files it is given and reaches no network at all.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  INDEXNOW_ENDPOINT,
  indexNowAllowed,
  indexNowMayPost,
  indexNowSubmission,
} from "../src/functions/marketing/indexnow.function.ts";

/**
 * `--env prod --site https://academorix.com --before f.xml [--after g.xml] [--dry-run]` as options.
 *
 * @param {string[]} argv - The arguments after the script name.
 */
export function parseArgs(argv) {
  const o = { env: undefined, site: "", before: "", after: "", dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--dry-run") o.dryRun = true;
    else if (flag === "--env") o.env = argv[++i];
    else if (flag === "--site") o.site = argv[++i] ?? "";
    else if (flag === "--before") o.before = argv[++i] ?? "";
    else if (flag === "--after") o.after = argv[++i] ?? "";
    else throw new Error(`unknown argument ${flag}`);
  }
  return o;
}

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

/** The live sitemap, retried while it still equals the old one (the new version may not have reached every edge). */
async function liveSitemap(site, beforeXml) {
  let xml = "";
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await fetch(`${site}/sitemap.xml`, {
      headers: { "user-agent": "academorix-indexnow", "cache-control": "no-cache" },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) xml = await res.text();
    if (xml && xml !== beforeXml) return xml;
    if (attempt < 4) await sleep(20);
  }
  return xml;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (!indexNowAllowed(o.env, o.site)) {
    console.log(
      `indexnow: skipped (env "${o.env ?? ""}" on ${o.site || "no site"} is not production).`,
    );
    return;
  }
  const ci = process.env.GITHUB_ACTIONS === "true";
  const mayPost = indexNowMayPost({ env: o.env, siteUrl: o.site, ci, dryRun: o.dryRun });
  if (!o.before) {
    console.log("indexnow: skipped (no sitemap saved before the deploy, so no diff).");
    return;
  }
  let beforeXml;
  try {
    beforeXml = readFileSync(o.before, "utf8");
  } catch {
    console.log("indexnow: skipped (the sitemap saved before the deploy is missing).");
    return;
  }
  // The live fetch is a GET and only the runner makes it; any other run needs `--after`.
  if (!o.after && !mayPost) {
    console.log("indexnow: dry run outside CI needs --after <file>; nothing was fetched or sent.");
    return;
  }
  const afterXml = o.after ? readFileSync(o.after, "utf8") : await liveSitemap(o.site, beforeXml);
  const submission = indexNowSubmission({ env: o.env, siteUrl: o.site, beforeXml, afterXml });
  if (!submission) {
    console.log("indexnow: no page changed, nothing to submit.");
    return;
  }
  const count = JSON.parse(submission.body).urlList.length;
  if (!mayPost) {
    console.log(`indexnow: dry run, would submit ${count} URL(s) to ${INDEXNOW_ENDPOINT}.`);
    return;
  }
  const res = await fetch(submission.url, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: submission.body,
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 200 || res.status === 202) {
    console.log(`indexnow: submitted ${count} URL(s) (HTTP ${res.status}).`);
    return;
  }
  console.error(`indexnow: the endpoint answered HTTP ${res.status} for ${count} URL(s).`);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    console.error(`indexnow: ${e?.name ?? "error"}`);
    process.exitCode = 1;
  });
}
