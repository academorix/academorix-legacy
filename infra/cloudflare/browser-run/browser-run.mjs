#!/usr/bin/env node
/**
 * Browser Run: screenshots, live shots and smoke checks of our public pages from CI (ACA-2952 f3).
 *
 * Cloudflare Browser Run (formerly Browser Rendering) opens each page of `browser-run.json` in a headless
 * Chromium on Cloudflare's network, through its REST quick action `/snapshot`, and hands back the rendered
 * HTML and a screenshot in one answer. This script checks the HTML (the page's status, its title, the markers
 * it must carry, the error texts it must not) and writes the screenshots and a summary for the CI artifact.
 * Box agents stop running browsers: a page check goes through this script in CI (`.github/workflows/browser-run.yml`).
 *
 *   node infra/cloudflare/browser-run/browser-run.mjs staging                       # the plan, no network
 *   node infra/cloudflare/browser-run/browser-run.mjs staging --run                 # needs the token (CI)
 *   node infra/cloudflare/browser-run/browser-run.mjs staging --run --only landing-en,console-sign-in
 *   node infra/cloudflare/browser-run/browser-run.mjs prod --run --url https://academorix.com/en/pricing  # a live shot
 *
 * Nothing personal: only public pages of our own hosts (the landing, the Help Centre, the console's sign-in
 * and sign-up pages); no sign-in, no cookies, no extra headers, no injected script, no academy page and no
 * query string. Every visit is a GET of a public page, so production is probed the way any visitor reads it.
 * The screenshots are kept only as a CI artifact (7 days), never on Cloudflare.
 *
 * The token comes from the environment only (`CLOUDFLARE_BROWSER_RUN_TOKEN`) and is never printed; its one
 * job is Account > Browser Rendering > Edit on the Academorix account (infra/cloudflare/README.md, "Token
 * scopes"). The account id comes from `CLOUDFLARE_ACCOUNT_ID`.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Request fields a page may never carry: each one would sign in, send a person's data or change the page.
 * `checkConfig` refuses a page that names one, and {@link snapshotRequest} never sends one.
 */
export const FORBIDDEN_FIELDS = [
  "authenticate",
  "cookies",
  "setExtraHTTPHeaders",
  "addScriptTag",
  "addStyleTag",
  "html",
  "userAgent",
];

/** The formats one snapshot asks for: the rendered HTML (the checks) and a screenshot (the artifact). */
export const FORMATS = ["content", "screenshot"];

/** The navigation waits Browser Run accepts. */
export const WAIT_UNTIL = ["load", "domcontentloaded", "networkidle0", "networkidle2"];

/** How many times one snapshot is tried when Browser Run answers 429 or 5xx. */
export const ATTEMPTS = 3;

/**
 * Read the pages file.
 *
 * @param path - the JSON file; defaults to `browser-run.json` next to this script.
 * @returns the parsed configuration (checked by {@link checkConfig} before any plan is made).
 */
export function loadConfig(path = join(here, "browser-run.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * The Browser Run snapshot endpoint of an account.
 *
 * @param accountId - the Academorix Cloudflare account id (32 hex characters).
 * @throws Error when the id is not an account id.
 */
export function endpoint(accountId) {
  if (!/^[0-9a-f]{32}$/.test(accountId ?? ""))
    throw new Error("CLOUDFLARE_ACCOUNT_ID is not a Cloudflare account id");
  return `https://api.cloudflare.com/client/v4/accounts/${accountId}/browser-run/snapshot`;
}

/**
 * Check one address against an environment's hosts: https, one of our hosts, no user or password, no port,
 * no query string and no fragment (a query or fragment could carry a person's data or a token).
 *
 * @param raw - the address.
 * @param hosts - the environment's `hosts`.
 * @returns the parsed URL.
 * @throws Error naming the problem.
 */
export function checkUrl(raw, hosts) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`${raw}: not an address`);
  }
  if (u.protocol !== "https:") throw new Error(`${raw}: https only`);
  if (u.username || u.password) throw new Error(`${raw}: no user or password in the address`);
  if (u.port) throw new Error(`${raw}: no port`);
  if (u.search || u.hash || raw.includes("?") || raw.includes("#"))
    throw new Error(`${raw}: no query string or fragment`);
  if (!hosts.includes(u.hostname))
    throw new Error(`${raw}: ${u.hostname} is not one of our public hosts`);
  return u;
}

/**
 * Refuse a configuration that would visit a host that is not ours, sign in, send data or check nothing.
 *
 * @param config - the parsed browser-run.json.
 * @throws Error naming the first problem.
 */
export function checkConfig(config) {
  const viewports = Object.entries(config.viewports ?? {});
  if (viewports.length === 0) throw new Error("no viewports");
  for (const [name, v] of viewports) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`viewport name ${name}`);
    for (const k of ["width", "height"])
      if (!Number.isInteger(v[k]) || v[k] < 320 || v[k] > 3840)
        throw new Error(`viewport ${name}: ${k}`);
    if (![1, 2, 3].includes(v.deviceScaleFactor))
      throw new Error(`viewport ${name}: deviceScaleFactor`);
  }
  const nav = config.navigation ?? {};
  if (!WAIT_UNTIL.includes(nav.waitUntil))
    throw new Error(`navigation.waitUntil must be one of ${WAIT_UNTIL}`);
  if (!Number.isInteger(nav.timeout) || nav.timeout < 1000 || nav.timeout > 60000)
    throw new Error("navigation.timeout must be 1000 to 60000 ms");
  if (!Number.isInteger(config.concurrency) || config.concurrency < 1 || config.concurrency > 4)
    throw new Error("concurrency must be 1 to 4");
  if (!Array.isArray(config.refuse) || config.refuse.some((s) => typeof s !== "string" || !s))
    throw new Error("refuse must be a list of texts");

  const envs = Object.entries(config.environments ?? {});
  if (envs.length === 0) throw new Error("no environments");
  for (const [envName, env] of envs) {
    const hosts = env.hosts ?? [];
    if (hosts.length === 0) throw new Error(`${envName}: no hosts`);
    for (const h of hosts)
      if (!/^([a-z0-9-]+\.)*academorix\.com$/.test(h))
        throw new Error(`${envName}: ${h} is not an academorix.com host`);
    const pages = env.pages ?? [];
    if (pages.length === 0) throw new Error(`${envName}: no pages`);
    const names = new Set();
    for (const p of pages) {
      if (!/^[a-z0-9-]+$/.test(p.name ?? "")) throw new Error(`${envName}: page name ${p.name}`);
      if (names.has(p.name)) throw new Error(`${envName}: page ${p.name} twice`);
      names.add(p.name);
      for (const f of FORBIDDEN_FIELDS)
        if (f in p)
          throw new Error(`${envName}/${p.name}: ${f} is not allowed (public pages only)`);
      checkUrl(p.url, hosts);
      if (typeof p.title !== "string" || !p.title) throw new Error(`${envName}/${p.name}: title`);
      try {
        new RegExp(p.title, "i").test("");
      } catch {
        throw new Error(`${envName}/${p.name}: title is not a pattern`);
      }
      if (!Array.isArray(p.contains) || p.contains.length === 0)
        throw new Error(`${envName}/${p.name}: contains must name at least one marker`);
    }
  }
}

/**
 * What one run visits: every page of the environment in every viewport, or a subset (`only`), or one
 * live shot (`url`, one of the environment's hosts, checked against the error texts only).
 *
 * @param envName - `staging` or `prod`.
 * @param config - the parsed browser-run.json (checked here).
 * @param opts - `only`: page names; `url`: a live shot.
 * @returns `{ name, url, viewport, size, page }[]`; `page` is null for a live shot.
 */
export function plan(envName, config = loadConfig(), opts = {}) {
  checkConfig(config);
  const env = config.environments[envName];
  if (!env)
    throw new Error(`environment must be one of ${Object.keys(config.environments).join(", ")}`);
  let pages;
  if (opts.url) {
    const u = checkUrl(opts.url, env.hosts);
    pages = [{ name: "live-shot", url: u.href, page: null }];
  } else {
    const only = opts.only?.length ? new Set(opts.only) : null;
    if (only)
      for (const n of only)
        if (!env.pages.some((p) => p.name === n)) throw new Error(`${envName}: no page named ${n}`);
    pages = env.pages
      .filter((p) => !only || only.has(p.name))
      .map((p) => ({ name: p.name, url: p.url, page: p }));
  }
  return pages.flatMap((p) =>
    Object.entries(config.viewports).map(([viewport, size]) => ({ ...p, viewport, size })),
  );
}

/**
 * The body of one snapshot request. Built from the plan only, so no forbidden field can reach it.
 *
 * @param run - one entry of {@link plan}.
 * @param config - the parsed browser-run.json.
 */
export function snapshotRequest(run, config) {
  return {
    url: run.url,
    formats: FORMATS,
    viewport: run.size,
    gotoOptions: { waitUntil: config.navigation.waitUntil, timeout: config.navigation.timeout },
    screenshotOptions: { fullPage: true, type: "png" },
  };
}

const PNG = [0x89, 0x50, 0x4e, 0x47];

/**
 * The smoke checks of one snapshot: the page answered below 400, its title matches, it carries every
 * marker and none of the error texts, and the screenshot is a PNG.
 *
 * @param run - one entry of {@link plan}.
 * @param body - Browser Run's answer (`{ success, result: { content, screenshot }, meta: { status, title } }`).
 * @param refuse - the error texts (`refuse` in browser-run.json).
 * @returns problems; empty when the page is right.
 */
export function checkSnapshot(run, body, refuse) {
  const problems = [];
  const html = String(body?.result?.content ?? "");
  const shot = String(body?.result?.screenshot ?? "");
  const status = body?.meta?.status;
  if (typeof status === "number" && status >= 400) problems.push(`page answered ${status}`);
  if (!html) problems.push("no HTML came back");
  for (const t of refuse) if (html.includes(t)) problems.push(`the page shows "${t}"`);
  const png = Buffer.from(shot, "base64");
  if (png.length < 100 || !PNG.every((b, i) => png[i] === b))
    problems.push("the screenshot is not a PNG");
  if (run.page) {
    const title = body?.meta?.title ?? /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "";
    if (!new RegExp(run.page.title, "i").test(title))
      problems.push(`title "${title.slice(0, 80)}" does not match /${run.page.title}/`);
    for (const m of run.page.contains)
      if (!html.includes(m)) problems.push(`marker ${m} is missing`);
  }
  return problems;
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Ask Browser Run for one snapshot, again on 429 or 5xx (after `Retry-After`, at most 30 s), at most
 * {@link ATTEMPTS} times. An error names the HTTP status and Cloudflare's error codes, never the token.
 *
 * @returns `{ body }` or `{ error }`.
 */
export async function snapshot(
  run,
  config,
  { token, accountId, fetchImpl = fetch, sleep = sleepMs },
) {
  const url = endpoint(accountId);
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(snapshotRequest(run, config)),
      });
    } catch (err) {
      if (attempt >= ATTEMPTS) return { error: `Browser Run unreachable: ${err?.name ?? "error"}` };
      await sleep(2000 * attempt);
      continue;
    }
    const body = await res.json().catch(() => ({}));
    if ((res.status === 429 || res.status >= 500) && attempt < ATTEMPTS) {
      const after = Number(res.headers?.get?.("retry-after"));
      await sleep(
        Math.min(Number.isFinite(after) && after > 0 ? after * 1000 : 2000 * attempt, 30000),
      );
      continue;
    }
    if (!res.ok || body?.success === false) {
      const why = (body?.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
      return { error: `Browser Run answered HTTP ${res.status}${why ? `: ${why}` : ""}` };
    }
    return { body };
  }
}

/**
 * Run the plan: snapshot every entry (at most `concurrency` at once), check it, write
 * `<out>/<name>--<viewport>.png` and `<out>/summary.json`.
 *
 * @returns `{ name, viewport, url, problems, screenshot }[]`.
 */
export async function runAll(runs, config, opts) {
  const out = resolve(opts.outDir);
  mkdirSync(out, { recursive: true });
  const results = Array.from({ length: runs.length });
  let next = 0;
  async function worker() {
    while (next < runs.length) {
      const i = next++;
      const run = runs[i];
      const { body, error } = await snapshot(run, config, opts);
      const problems = error ? [error] : checkSnapshot(run, body, config.refuse);
      let screenshot = null;
      if (body?.result?.screenshot) {
        screenshot = `${run.name}--${run.viewport}.png`;
        writeFileSync(join(out, screenshot), Buffer.from(body.result.screenshot, "base64"));
      }
      results[i] = { name: run.name, viewport: run.viewport, url: run.url, problems, screenshot };
    }
  }
  await Promise.all(Array.from({ length: Math.min(config.concurrency, runs.length) }, worker));
  writeFileSync(join(out, "summary.json"), `${JSON.stringify(results, null, 2)}\n`);
  return results;
}

/** The run as a Markdown table for the job summary. Addresses and problems only, nothing else. */
export function summaryMarkdown(envName, results) {
  const failed = results.filter((r) => r.problems.length).length;
  const lines = [
    `## Browser Run: ${envName}, ${results.length - failed} of ${results.length} passed`,
    "",
    "| Page | Viewport | Result |",
    "| --- | --- | --- |",
    ...results.map(
      (r) =>
        `| [${r.name}](${r.url}) | ${r.viewport} | ${r.problems.length ? r.problems.join("; ").replaceAll("|", "\\|") : "pass"} |`,
    ),
    "",
    "Screenshots: the run's `browser-run-<env>` artifact (7 days).",
  ];
  return `${lines.join("\n")}\n`;
}

/** Parse `<env> [--run] [--only a,b] [--url U] [--out dir]`. */
export function parseArgs(argv) {
  const opts = { env: argv[0], run: false, only: [], url: null, outDir: "browser-run-out" };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--run") opts.run = true;
    else if (a === "--only")
      opts.only = (argv[++i] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    else if (a === "--url") opts.url = argv[++i] || null;
    else if (a === "--out") opts.outDir = argv[++i] ?? opts.outDir;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!opts.env) throw new Error("name the environment: staging or prod");
  if (opts.url && opts.only.length) throw new Error("--url and --only do not go together");
  return opts;
}

/** One line on standard output. Never a token. */
const say = (line) => process.stdout.write(`${line}\n`);

async function main(argv) {
  const opts = parseArgs(argv);
  const config = loadConfig();
  const runs = plan(opts.env, config, opts);
  if (!opts.run) {
    for (const r of runs) say(`${r.name} ${r.viewport} ${r.url}`);
    say(
      `\nPlan: ${opts.env}, ${runs.length} snapshots. --run needs CLOUDFLARE_BROWSER_RUN_TOKEN and CLOUDFLARE_ACCOUNT_ID.`,
    );
    return 0;
  }
  const token = process.env.CLOUDFLARE_BROWSER_RUN_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_BROWSER_RUN_TOKEN is not set");
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
  endpoint(accountId);
  const results = await runAll(runs, config, { token, accountId, outDir: opts.outDir });
  const md = summaryMarkdown(opts.env, results);
  say(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  return results.some((r) => r.problems.length) ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    },
  );
}
