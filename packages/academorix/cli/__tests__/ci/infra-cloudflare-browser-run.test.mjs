#!/usr/bin/env node
/* ACA-2952 wave f3: Browser Run (infra/cloudflare/browser-run), screenshots and smoke checks of our public pages
   from CI. Pins: only our own public hosts, no sign-in, cookies, headers or injected script ever reach a request,
   no query string, the checks fail on a broken page, the token is never written or printed, a 429 is retried,
   and the workflow is inert without its token, has no pull_request trigger and reads inputs from the
   environment only. */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ATTEMPTS,
  checkConfig,
  checkSnapshot,
  checkUrl,
  endpoint,
  FORBIDDEN_FIELDS,
  loadConfig,
  parseArgs,
  plan,
  runAll,
  snapshotRequest,
  summaryMarkdown,
} from "../../../../../infra/cloudflare/browser-run/browser-run.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const config = loadConfig();
const clone = () => structuredClone(config);
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "test-token-not-real-0000";

/** A PNG's first bytes, padded, as Browser Run's base64. */
const PNG_B64 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(200),
]).toString("base64");

function goodBody(run) {
  const markers = run.page ? run.page.contains.join(" ") : "";
  return {
    success: true,
    result: {
      content: `<html lang="en" ${markers}><head><title>Academorix</title></head><body><form></form></body></html>`,
      screenshot: PNG_B64,
    },
    meta: { status: 200, title: "Academorix | Sports academy software" },
  };
}

const json = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: new Headers(headers),
  json: async () => body,
});

test("the config is valid and every page is on its environment's hosts", () => {
  checkConfig(config);
  for (const [name, env] of Object.entries(config.environments))
    for (const p of env.pages)
      assert.ok(env.hosts.includes(new URL(p.url).hostname), `${name}/${p.name}`);
});

test("only academorix.com hosts, and every host is one the edge serves publicly", () => {
  const edge = read("apps/academorix/docs/src/internal/runbooks/edge.md");
  for (const env of Object.values(config.environments))
    for (const h of env.hosts) {
      assert.match(h, /academorix\.com$/);
      assert.ok(
        edge.includes(`\`${h}\``) || edge.includes(`\`${h.split(".")[0]}.\``),
        `${h} is in the edge host table`,
      );
      assert.ok(
        !/^(ops|staging\.ops|oversight|pitch|investors)\b/.test(h),
        `${h} is an internal or invitation-only host`,
      );
    }
});

test("a page that would sign in, send data or change the page is refused", () => {
  for (const f of FORBIDDEN_FIELDS) {
    const c = clone();
    c.environments.staging.pages[0][f] = f === "cookies" ? [{ name: "s", value: "x" }] : "x";
    assert.throws(() => checkConfig(c), new RegExp(f));
  }
});

test("addresses: https, our hosts, no user, port, query or fragment", () => {
  const hosts = config.environments.prod.hosts;
  assert.equal(checkUrl("https://academorix.com/en/pricing", hosts).hostname, "academorix.com");
  for (const bad of [
    "http://academorix.com/en",
    "https://evil.example/en",
    "https://academorix.com.evil.com/",
    "https://user:pw@academorix.com/",
    "https://academorix.com:8443/",
    "https://academorix.com/en?email=a@b.c",
    "https://academorix.com/en#token",
    "https://staging.academorix.com/en",
    "not a url",
  ])
    assert.throws(() => checkUrl(bad, hosts), undefined, bad);
  const c = clone();
  c.environments.prod.hosts.push("example.com");
  assert.throws(() => checkConfig(c), /not an academorix\.com host/);
});

test("the plan: every page in every viewport, a subset, or one live shot", () => {
  const all = plan("staging", config);
  assert.equal(
    all.length,
    config.environments.staging.pages.length * Object.keys(config.viewports).length,
  );
  const one = plan("staging", config, { only: ["landing-en"] });
  assert.deepEqual(
    one.map((r) => r.viewport),
    Object.keys(config.viewports),
  );
  assert.throws(() => plan("staging", config, { only: ["nope"] }), /no page named/);
  const live = plan("prod", config, { url: "https://help.academorix.com/en/getting-started" });
  assert.ok(live.every((r) => r.name === "live-shot" && r.page === null));
  assert.throws(
    () => plan("prod", config, { url: "https://staging.help.academorix.com/" }),
    /not one of our public hosts/,
  );
  assert.throws(() => plan("dev", config), /environment must be/);
});

test("a request carries only the address, the formats, the viewport and the waits", () => {
  for (const run of [...plan("staging", config), ...plan("prod", config)]) {
    const body = snapshotRequest(run, config);
    assert.deepEqual(Object.keys(body).sort(), [
      "formats",
      "gotoOptions",
      "screenshotOptions",
      "url",
      "viewport",
    ]);
    for (const f of FORBIDDEN_FIELDS) assert.ok(!(f in body));
  }
  assert.equal(
    endpoint(ACCOUNT),
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/browser-run/snapshot`,
  );
  assert.throws(() => endpoint("../zones"), /not a Cloudflare account id/);
});

test("smoke checks pass a good page and fail a broken one", () => {
  const [run] = plan("staging", config, { only: ["landing-ar"] });
  assert.deepEqual(checkSnapshot(run, goodBody(run), config.refuse), []);
  const broken = goodBody(run);
  broken.meta.status = 500;
  broken.result.content += "Internal Server Error";
  broken.result.screenshot = "";
  const p = checkSnapshot(run, broken, config.refuse).join("\n");
  assert.match(p, /page answered 500/);
  assert.match(p, /Internal Server Error/);
  assert.match(p, /not a PNG/);
  const noMarker = goodBody({ page: { contains: [] } });
  noMarker.meta.title = "Something else";
  const q = checkSnapshot(run, noMarker, config.refuse).join("\n");
  assert.match(q, /marker dir="rtl" is missing/);
  assert.match(q, /does not match/);
});

test("a run writes the screenshots and a summary, retries a 429 and never writes the token", async () => {
  const out = mkdtempSync(join(process.env.TMPDIR ?? repo, "browser-run-test-"));
  try {
    const runs = plan("staging", config, { only: ["landing-en", "console-sign-in"] });
    let calls = 0;
    let limited = false;
    const seen = [];
    const fetchImpl = async (url, init) => {
      calls++;
      seen.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
      if (!limited) {
        limited = true;
        return json(
          429,
          { success: false, errors: [{ code: 2001, message: "rate limited" }] },
          { "retry-after": "1" },
        );
      }
      const run = runs.find((r) => r.url === JSON.parse(init.body).url && r.viewport);
      return json(200, goodBody(run));
    };
    const waits = [];
    const results = await runAll(runs, config, {
      token: TOKEN,
      accountId: ACCOUNT,
      outDir: out,
      fetchImpl,
      sleep: async (ms) => waits.push(ms),
    });
    assert.equal(calls, runs.length + 1);
    assert.deepEqual(waits, [1000]);
    assert.ok(
      results.every((r) => r.problems.length === 0),
      JSON.stringify(results),
    );
    assert.ok(seen.every((s) => s.auth === `Bearer ${TOKEN}` && s.url === endpoint(ACCOUNT)));
    const files = readdirSync(out).sort();
    assert.ok(files.includes("summary.json") && files.includes("landing-en--desktop.png"));
    for (const f of files)
      assert.ok(!readFileSync(join(out, f)).toString("latin1").includes(TOKEN), f);
    const md = summaryMarkdown("staging", results);
    assert.match(md, /4 of 4 passed/);
    assert.ok(!md.includes(TOKEN));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("Browser Run errors become problems after the last attempt, without the token", async () => {
  const out = mkdtempSync(join(process.env.TMPDIR ?? repo, "browser-run-test-"));
  try {
    const runs = plan("prod", config, { only: ["help-centre"] }).slice(0, 1);
    let calls = 0;
    const results = await runAll(runs, config, {
      token: TOKEN,
      accountId: ACCOUNT,
      outDir: out,
      fetchImpl: async () => {
        calls++;
        return json(503, { success: false, errors: [{ code: 10000, message: "unavailable" }] });
      },
      sleep: async () => {},
    });
    assert.equal(calls, ATTEMPTS);
    assert.match(results[0].problems[0], /HTTP 503: 10000 unavailable/);
    assert.ok(!results[0].problems[0].includes(TOKEN));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("arguments", () => {
  assert.deepEqual(parseArgs(["staging"]), {
    env: "staging",
    run: false,
    only: [],
    url: null,
    outDir: "browser-run-out",
  });
  assert.deepEqual(parseArgs(["prod", "--run", "--only", "a, b", "--out", "x"]).only, ["a", "b"]);
  assert.throws(
    () => parseArgs(["prod", "--url", "https://academorix.com/", "--only", "a"]),
    /do not go together/,
  );
  assert.throws(() => parseArgs([]), /name the environment/);
  assert.throws(() => parseArgs(["prod", "--apply"]), /unknown argument/);
});

test("the workflow: inert without its token, no pull_request, inputs through the environment", () => {
  const wf = read(".github/workflows/browser-run.yml");
  assert.doesNotMatch(wf, /^\s*pull_request(_target)?:/m);
  assert.match(wf, /^permissions:\n {2}contents: read$/m);
  assert.match(
    wf,
    /CLOUDFLARE_BROWSER_RUN_TOKEN: \$\{\{ secrets\.CLOUDFLARE_BROWSER_RUN_TOKEN \}\}/,
  );
  assert.match(wf, /if: steps\.guard\.outputs\.ok == 'true'\n\s+name: Snapshots and smoke checks/);
  assert.match(wf, /persist-credentials: false/);
  assert.match(wf, /retention-days: 7/);
  for (const line of wf.split("\n").filter((l) => /^\s+(run:|node |\[ )/.test(l)))
    assert.doesNotMatch(
      line,
      /\$\{\{\s*inputs\./,
      `inputs pasted into a shell line: ${line.trim()}`,
    );
  // The scheduled run is staging only.
  assert.match(wf, /RUN_ENV: \$\{\{ inputs\.env \|\| 'staging' \}\}/);
});

test("no token value, account id or Cloudflare secret in the f3 files", () => {
  for (const p of [
    "infra/cloudflare/browser-run/browser-run.json",
    "infra/cloudflare/browser-run/browser-run.mjs",
    ".github/workflows/browser-run.yml",
  ]) {
    const s = read(p);
    assert.doesNotMatch(s, /\b[0-9a-f]{32}\b/, `${p}: an account id or key`);
    assert.doesNotMatch(s, /\b[A-Za-z0-9_-]{40}\b/, `${p}: a token-shaped value`);
  }
});
