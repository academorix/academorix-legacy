#!/usr/bin/env node
// Build gate (review S3 / R3): the sites Worker must be deployed with the credential-stripping
// entry in EVERY environment. Production's session cookie is `Domain=academorix.com` and reaches
// the former hosts `*.sites.academorix.com` and `*-sites-staging.academorix.com` (still routed to
// this Worker for their redirect), while `*.academorix.site` and staging's `*.academorix.online`
// are domains of their own (ACA-2095); a deploy whose entry is OpenNext's bare worker, or whose
// edge helpers no longer strip, would hand that cookie to app code. `build:cf` runs this first, so
// such a deploy fails before anything is uploaded.
//
// Three checks:
//   wiring     wrangler.jsonc names the wrapper as `main` everywhere and the wrapper calls the
//              edge helpers around OpenNext (and, for widget frames, the embed exception with the
//              publishable key's rules)
//   behaviour  the edge helpers themselves, run on a real Request / Response: Cookie and
//              Authorization are gone, Set-Cookie is removed, and only an exact
//              `POST /api/revalidate` keeps Authorization (never Cookie)
//   framing    the embed exception (src/functions/embed.function.ts) on real responses: a widget frame opens to the
//              embedding page's one origin only when the key's allowed sites cover it, never to a
//              wildcard, and stays `frame-ancestors 'none'` on every miss
//
//   node --experimental-transform-types scripts/check-worker-entry.mjs   check this app
//   import { workerEntryProblems, edgeBehaviourProblems } from …         for the tests
//
// No gate can stop a branch that edits the gate. The owner accepted staging sites under
// academorix.com on 2026-11-12 knowing that (ADR-0021 §4).
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ENTRY = "src/worker/custom-worker.mjs";

/** Problems with a wrangler.jsonc + entry source pair (empty = fine). */
export function workerEntryProblems(wranglerJsonc, entrySource) {
  const out = [];
  const config = wranglerJsonc
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
    .replace(/\s\/\/ .*$/gm, "");
  const mains = [...config.matchAll(/"main"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  if (mains.length === 0) out.push('wrangler.jsonc has no "main"');
  // Environments inherit the top-level `main`; one that names its own must name the wrapper too.
  for (const m of mains) if (m !== ENTRY) out.push(`"main" is "${m}", not "${ENTRY}"`);
  const entry = entrySource.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  if (!/from "\.\.\/functions\/edge-request\.function\.ts"/.test(entry))
    out.push(
      `${ENTRY} does not import the edge helpers from ../functions/edge-request.function.ts`,
    );
  if (!/openNext\.fetch\(\s*withoutCredentials\(request\)/.test(entry))
    out.push(`${ENTRY} does not pass requests through withoutCredentials`);
  if (!/withoutSetCookie\(/.test(entry)) out.push(`${ENTRY} does not strip Set-Cookie`);
  if (!/withResponseHeaders\(/.test(entry)) out.push(`${ENTRY} does not set the response headers`);
  if (!/asRscAnswer\(/.test(entry))
    out.push(`${ENTRY} does not answer the App Router's data requests through asRscAnswer`);
  if (/isEmbedPath\(/.test(entry)) {
    if (!/embedKeyOf\(/.test(entry)) out.push(`${ENTRY} does not read the widget frame's key`);
    if (!/withEmbedHeaders\([\s\S]*?access:/.test(entry))
      out.push(`${ENTRY} does not pass the key's allowed sites to the embed exception`);
    if (/frame-ancestors \*|frame-ancestors https?:\/\/\*/.test(entry))
      out.push(`${ENTRY} writes a wildcard frame-ancestors`);
  }
  return out;
}

/**
 * What the embed exception really does (empty = fine). `embed` is src/functions/embed.function.ts, `headers` is
 * security-headers.mjs. Each case is a widget frame rendered for a parent origin, with the key's
 * allowed sites as the API would answer them.
 */
export async function embedFramingProblems(embed, headers) {
  const out = [];
  const frame = (origin) =>
    headers.withResponseHeaders(
      new Response(
        `<!DOCTYPE html><html data-embed="" data-parent-origin="${origin}"><body></body></html>`,
        {
          status: 200,
          headers: { "content-type": "text/html" },
        },
      ),
      "production",
    );
  const ancestors = async (origin, rules) => {
    const res = await embed.withEmbedHeaders(frame(origin), undefined, rules);
    return /frame-ancestors ([^;]*)/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
  };
  try {
    const access = {
      sites: ["https://www.elitesports.example", "https://*.elitesports.example"],
      test: false,
    };
    const cases = [
      ["https://www.elitesports.example", { access }, "https://www.elitesports.example"],
      ["https://blog.elitesports.example", { access }, "https://blog.elitesports.example"],
      ["https://elitesports.example", { access }, "'none'"],
      ["https://a.b.elitesports.example", { access }, "'none'"],
      ["http://www.elitesports.example", { access }, "'none'"],
      ["https://stranger.example", { access }, "'none'"],
      ["https://www.elitesports.example", { access: null }, "'none'"],
      ["https://www.elitesports.example", {}, "'none'"],
    ];
    for (const [origin, rules, want] of cases) {
      const got = await ancestors(origin, rules);
      if (got !== want) out.push(`a frame for ${origin} gets frame-ancestors ${got}, not ${want}`);
      if (got && got.includes("*"))
        out.push(`a frame for ${origin} gets a wildcard frame-ancestors`);
    }
    if (embed.accessFrom({ sites: ["*"], test: false }) !== null)
      out.push("an answer listing * is accepted as allowed sites");
  } catch (e) {
    out.push(`the embed exception threw: ${e instanceof Error ? e.message : e}`);
  }
  return out;
}

const SESSION = "__Secure-better-auth.session_token=secret; amx_ad=1";
const HOST = "https://falcons.sites.academorix.com";

/**
 * What the edge helpers really do, on real requests and responses (empty = fine). `edge` is the
 * module `src/functions/edge-request.function.ts` exports: `withoutCredentials`, `withoutSetCookie`.
 */
export function edgeBehaviourProblems(edge) {
  const out = [];
  const request = (method, path) =>
    new Request(`${HOST}${path}`, {
      method,
      headers: { cookie: SESSION, authorization: "Bearer visitor", "accept-language": "ar" },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
  let seen;
  try {
    seen = (method, path) => edge.withoutCredentials(request(method, path)).headers;
  } catch (e) {
    return [`withoutCredentials is not callable: ${e instanceof Error ? e.message : e}`];
  }
  try {
    // Pages, robots, the sitemap, assets, other methods and near-miss purge paths: nothing kept.
    for (const [method, path] of [
      ["GET", "/"],
      ["GET", "/ar/programs"],
      // a soft navigation or a prefetch of the App Router's client carries the cookie like any request
      ["GET", "/programmes?_rsc=1x2y3"],
      ["GET", "/robots.txt"],
      ["GET", "/sitemap.xml"],
      ["GET", "/_next/static/chunk.js"],
      ["HEAD", "/"],
      ["POST", "/"],
      ["GET", "/api/revalidate"],
      ["PUT", "/api/revalidate"],
      ["POST", "/api/revalidate/extra"],
      ["POST", "/api/revalidate.json"],
      ["POST", "/x/api/revalidate"],
      ["POST", "/API/REVALIDATE"],
    ]) {
      const h = seen(method, path);
      if (h.has("cookie")) out.push(`${method} ${path} keeps Cookie`);
      if (h.has("authorization")) out.push(`${method} ${path} keeps Authorization`);
      if (h.get("accept-language") !== "ar") out.push(`${method} ${path} loses other headers`);
    }
    // The publish purge authenticates with a bearer token: Authorization stays, Cookie never.
    const purge = seen("POST", "/api/revalidate");
    if (purge.get("authorization") !== "Bearer visitor")
      out.push("POST /api/revalidate loses Authorization (the publish purge would stop)");
    if (purge.has("cookie")) out.push("POST /api/revalidate keeps Cookie");

    const res = edge.withoutSetCookie(
      new Response("ok", {
        status: 302,
        headers: { "set-cookie": "a=1; Domain=academorix.com", location: "/x" },
      }),
    );
    if (res.headers.has("set-cookie")) out.push("a response keeps Set-Cookie");
    if (res.status !== 302 || res.headers.get("location") !== "/x")
      out.push("withoutSetCookie changes the response");

    // The App Router's data answer is never shared across academies, and names what it varies on.
    const data = edge.asRscAnswer(
      new Response("0:", {
        status: 200,
        headers: { "content-type": "text/x-component", "cache-control": "public, s-maxage=60" },
      }),
    );
    if (!/\bprivate\b/.test(data.headers.get("cache-control") ?? ""))
      out.push("a soft navigation answer can be shared by a cache");
    if (!/\brsc\b/i.test(data.headers.get("vary") ?? ""))
      out.push("a soft navigation answer does not vary on RSC");
    const miss = edge.asRscAnswer(
      new Response("0:", { status: 404, headers: { "content-type": "text/x-component" } }),
    );
    if (miss.status !== 404 || !miss.headers.get("content-type")?.includes("text/html"))
      out.push("a soft navigation miss is not answered as a document (no hard navigation)");
  } catch (e) {
    out.push(`the edge helpers threw: ${e instanceof Error ? e.message : e}`);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const edge = await import(
    pathToFileURL(join(root, "src", "functions", "edge-request.function.ts")).href
  );
  const embed = await import(
    pathToFileURL(join(root, "src", "functions", "embed.function.ts")).href
  );
  const headers = await import(
    pathToFileURL(join(root, "src", "functions", "security-headers.function.mjs")).href
  );
  const problems = [
    ...workerEntryProblems(
      readFileSync(join(root, "wrangler.jsonc"), "utf8"),
      readFileSync(join(root, ENTRY), "utf8"),
    ),
    ...edgeBehaviourProblems(edge),
    ...(await embedFramingProblems(embed, headers)),
  ];
  if (problems.length) {
    console.error(`sites Worker entry check failed:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(
    `sites Worker entry: ${ENTRY} in every environment, credentials stripped, widget frames by key`,
  );
}
