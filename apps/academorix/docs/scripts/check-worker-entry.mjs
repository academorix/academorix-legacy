#!/usr/bin/env node
// Build gate (`build:cf` runs it first): the help centre must be deployed with its own Worker
// entry, custom-worker.mjs, in EVERY environment. The console's session cookie is
// `Domain=academorix.com` and reaches help.academorix.com too; an entry that is OpenNext's bare
// worker, or that skips a step, would hand it to app code, set cookies or drop the security
// headers. So the build fails before anything is uploaded.
//
// Two checks:
//   wiring     wrangler.jsonc names the wrapper as `main` everywhere, and the wrapper passes
//              requests through withoutCredentials and answers through withoutSetCookie +
//              withResponseHeaders (src/functions/edge.function.mjs)
//   behaviour  the edge helpers on a real Request / Response: Cookie and Authorization are gone,
//              Set-Cookie is removed, the headers are set, noindex outside production
//   feedback   the "Was this page helpful?" store (lib/feedback.mjs, ACA-2690) gets the request
//              without credentials and answers through the same two steps; every environment
//              names its own HELP_FEEDBACK dataset and HELP_FEEDBACK_LIMITER (wrangler does not
//              inherit bindings)
//   logs       invocation logs and traces are off in the top-level block and in every
//              environment: an invocation log keeps each request's address, user agent and
//              location, which the store's threat model forbids
//
//   node scripts/check-worker-entry.mjs                 check this app
//   import { workerEntryProblems, edgeBehaviourProblems }   for the tests
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ENTRY = "src/worker/custom-worker.mjs";

const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

/** Problems with a wrangler.jsonc + entry source pair (empty = fine). */
export function workerEntryProblems(wranglerJsonc, entrySource) {
  const out = [];
  const config = stripComments(wranglerJsonc);
  const mains = [...config.matchAll(/"main"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  if (mains.length === 0) out.push('wrangler.jsonc has no "main"');
  // Environments inherit the top-level `main`; one that names its own must name the wrapper too.
  for (const m of mains) if (m !== ENTRY) out.push(`"main" is "${m}", not "${ENTRY}"`);
  const entry = stripComments(entrySource);
  if (!/from "\.\.\/functions\/edge\.function\.mjs"/.test(entry))
    out.push(`${ENTRY} does not import the edge helpers from ../functions/edge.function.mjs`);
  if (!/openNext\.fetch\(\s*withoutCredentials\(request\)/.test(entry))
    out.push(`${ENTRY} does not pass requests through withoutCredentials`);
  if (!/withoutSetCookie\(/.test(entry)) out.push(`${ENTRY} does not strip Set-Cookie`);
  if (!/withResponseHeaders\(/.test(entry)) out.push(`${ENTRY} does not set the response headers`);
  if (/handleFeedback\(/.test(entry)) {
    if (!/handleFeedback\(\s*withoutCredentials\(request\)/.test(entry))
      out.push(`${ENTRY} passes the feedback request on with its credentials`);
    if (!/withResponseHeaders\(\s*withoutSetCookie\(fb\)/.test(entry))
      out.push(`${ENTRY} answers feedback without stripping Set-Cookie or setting the headers`);
    // One top-level block and one per environment, each with both feedback bindings.
    const envs = (config.match(/"(?:staging|staging-aws|dev|preview|production)"\s*:\s*\{/g) ?? [])
      .length;
    for (const name of ['"binding": "HELP_FEEDBACK"', '"name": "HELP_FEEDBACK_LIMITER"']) {
      const seen = config.split(name).length - 1;
      if (seen !== envs + 1) out.push(`${name} is declared ${seen} times, not ${envs + 1}`);
    }
    // No per-request log of the visitor: each block turns invocation logs and traces off.
    const offLogs = (config.match(/"invocation_logs"\s*:\s*false/g) ?? []).length;
    if (offLogs !== envs + 1 || /"invocation_logs"\s*:\s*true/.test(config))
      out.push(`"invocation_logs": false is set ${offLogs} times, not ${envs + 1}`);
    const offTraces = (config.match(/"traces"\s*:\s*\{\s*"enabled"\s*:\s*false\s*\}/g) ?? [])
      .length;
    if (offTraces !== envs + 1)
      out.push(`"traces": { "enabled": false } is set ${offTraces} times, not ${envs + 1}`);
  }
  return out;
}

const SESSION = "__Secure-better-auth.session_token=secret; amx_ad=1";

/** What the edge helpers really do (empty = fine). `edge` is src/functions/edge.function.mjs. */
export function edgeBehaviourProblems(edge) {
  const out = [];
  try {
    for (const path of ["/", "/ar/start/choose-your-role/owner", "/api/search", "/sitemap.xml"]) {
      const h = edge.withoutCredentials(
        new Request(`https://help.academorix.com${path}`, {
          headers: { cookie: SESSION, authorization: "Bearer visitor", "accept-language": "ar" },
        }),
      ).headers;
      if (h.has("cookie")) out.push(`${path} keeps Cookie`);
      if (h.has("authorization")) out.push(`${path} keeps Authorization`);
      if (h.get("accept-language") !== "ar") out.push(`${path} loses other headers`);
    }
    const res = edge.withoutSetCookie(
      new Response("ok", { status: 302, headers: { "set-cookie": "a=1", location: "/x" } }),
    );
    if (res.headers.has("set-cookie")) out.push("an answer keeps Set-Cookie");
    if (res.status !== 302 || res.headers.get("location") !== "/x")
      out.push("withoutSetCookie changes the answer");
    const prod = edge.withResponseHeaders(new Response("ok"), "production").headers;
    const staging = edge.withResponseHeaders(new Response("ok"), "staging").headers;
    for (const name of [
      "content-security-policy",
      "strict-transport-security",
      "x-content-type-options",
    ])
      if (!prod.has(name)) out.push(`production answers lack ${name}`);
    if (prod.has("x-robots-tag")) out.push("production answers carry X-Robots-Tag");
    if (staging.get("x-robots-tag") !== "noindex, nofollow")
      out.push("staging answers are indexable");
  } catch (e) {
    out.push(`the edge helpers threw: ${e instanceof Error ? e.message : e}`);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const edge = await import(
    pathToFileURL(join(root, "src", "functions", "edge.function.mjs")).href
  );
  const problems = [
    ...workerEntryProblems(
      readFileSync(join(root, "wrangler.jsonc"), "utf8"),
      readFileSync(join(root, ENTRY), "utf8"),
    ),
    ...edgeBehaviourProblems(edge),
  ];
  if (problems.length) {
    console.error(`help centre Worker entry check failed:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`help centre Worker entry: ${ENTRY} in every environment, no cookies, headers set`);
}
