/**
 * Preview matrix (backlog 11.8): fetch share URLs the way each chat app's crawler does and check
 * the Open Graph tags it needs. Run against a deployed host, never in `pnpm test`:
 *   node apps/academorix/landing/scripts/check-previews.mjs https://staging.academorix.com [/extra/path ...]
 * Exit 1 on any failure. The manual pass per release is apps/academorix/docs/src/internal/runbooks/preview-matrix.md.
 */
import { pathToFileURL } from "node:url";

export const CRAWLERS = {
  whatsapp: "WhatsApp/2.23.20.0",
  facebook: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  twitter: "Twitterbot/1.0",
  slack: "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  telegram: "TelegramBot (like TwitterBot)",
  linkedin: "LinkedInBot/1.0 (compatible; Mozilla/5.0; +http://www.linkedin.com)",
  // iMessage fetches with a Facebook/Twitter-style UA, so it is covered by the two above.
};
export const DEFAULT_PATHS = ["/", "/ar", "/ru", "/pricing", "/download"];
const WHATSAPP_IMAGE_MAX = 600 * 1024; // WhatsApp drops larger images silently

/** Collect `<meta property|name=… content=…>` pairs (attribute order and quotes vary). */
export function metaTags(html) {
  const out = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const val = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    if (key && val && !(key in out)) out[key] = val[1] ?? val[2];
  }
  return out;
}

/** Problems with one page's tags; empty array = pass. */
export function checkTags(tags) {
  const problems = [];
  for (const k of ["og:title", "og:description", "og:image", "og:url", "twitter:card"])
    if (!tags[k]?.trim()) problems.push(`missing ${k}`);
  if (tags["og:image"] && !tags["og:image"].startsWith("https://"))
    problems.push("og:image is not an absolute https URL");
  return problems;
}

async function checkImage(url, ua) {
  const res = await fetch(url, { headers: { "user-agent": ua }, redirect: "follow" });
  if (!res.ok) return [`og:image ${res.status}`];
  const problems = [];
  if (!(res.headers.get("content-type") ?? "").startsWith("image/"))
    problems.push(`og:image content-type ${res.headers.get("content-type")}`);
  const size = (await res.arrayBuffer()).byteLength;
  if (size > WHATSAPP_IMAGE_MAX) problems.push(`og:image ${size} bytes > 600 KB (WhatsApp)`);
  return problems;
}

async function main() {
  const [base, ...extra] = process.argv.slice(2);
  if (!base) throw new Error("usage: check-previews.mjs <base-url> [path ...]");
  const paths = extra.length ? extra : DEFAULT_PATHS;
  let failed = 0;
  for (const path of paths) {
    for (const [name, ua] of Object.entries(CRAWLERS)) {
      const url = new URL(path, base).href;
      let problems;
      try {
        const res = await fetch(url, { headers: { "user-agent": ua }, redirect: "follow" });
        const tags = res.ok ? metaTags(await res.text()) : {};
        problems = res.ok ? checkTags(tags) : [`HTTP ${res.status}`];
        if (!problems.length) problems = await checkImage(tags["og:image"], ua);
      } catch (err) {
        problems = [String(err)];
      }
      failed += problems.length ? 1 : 0;
      console.log(
        `${problems.length ? "FAIL" : "ok  "} ${name.padEnd(8)} ${url}${problems.length ? ` — ${problems.join("; ")}` : ""}`,
      );
    }
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
