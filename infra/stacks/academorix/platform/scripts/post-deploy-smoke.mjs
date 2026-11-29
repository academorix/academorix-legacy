#!/usr/bin/env node
// Post-deploy smoke (ACA-8): after a deploy, probe every Better Stack monitor of that environment
// once, exactly as the monitor checks it (infra/stacks/academorix/platform/config/betterstack.json), so a deploy that
// would turn the monitors red fails its own workflow run instead of paging the on-call later.
//
//   node infra/stacks/academorix/platform/scripts/post-deploy-smoke.mjs prod                     # every prod monitor
//   node infra/stacks/academorix/platform/scripts/post-deploy-smoke.mjs prod --surface api       # the backend's only
//   node infra/stacks/academorix/platform/scripts/post-deploy-smoke.mjs staging --surface web,console --attempts 3
//
// GET requests only, no credentials, no writes; each failing check is retried (a new Worker version
// or Encore revision can take a minute to reach every edge). Exit 1 when any check still fails.
// Prints a Markdown table to $GITHUB_STEP_SUMMARY when that is set.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { judgeProbe, loadMonitoring, smokeTargets, validateMonitoring } from "./monitoring.mjs";

/** `prod --surface api,web --attempts 3 --delay 5` → options. */
export function parseArgs(argv) {
  const [env, ...rest] = argv;
  const o = { env, surfaces: [], attempts: 5, delaySeconds: 15 };
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    const v = rest[i + 1] ?? "";
    if (flag === "--surface") {
      o.surfaces = v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (flag === "--attempts") {
      o.attempts = Math.max(1, Number(v) || 1);
    } else if (flag === "--delay") {
      o.delaySeconds = Math.max(0, Number(v) || 0);
    } else {
      throw new Error(`unknown argument ${flag}`);
    }
  }
  return o;
}

async function probe(m, timeoutSeconds) {
  try {
    const res = await fetch(m.url, {
      redirect: "follow",
      headers: { "user-agent": "academorix-post-deploy-smoke", "cache-control": "no-cache" },
      signal: AbortSignal.timeout(timeoutSeconds * 1000),
    });
    const body = m.type === "keyword" ? await res.text() : (await res.arrayBuffer(), "");
    return judgeProbe(m, res.status, body);
  } catch (e) {
    return e?.name === "TimeoutError"
      ? `no answer within ${timeoutSeconds} s`
      : `request failed (${e?.cause?.code ?? e?.name ?? "error"})`;
  }
}

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const cfg = loadMonitoring();
  const problems = validateMonitoring(cfg);
  if (problems.length) throw new Error(`betterstack.json: ${problems.join("; ")}`);
  const targets = smokeTargets(cfg, o.env, o.surfaces);
  if (!targets.length) throw new Error("no monitors match");

  const results = [];
  for (const m of targets) {
    let why = null;
    for (let attempt = 1; attempt <= o.attempts; attempt++) {
      why = await probe(m, cfg.alertPolicy.requestTimeout);
      if (!why || attempt === o.attempts) break;
      console.log(`retry ${m.name}: ${why} (attempt ${attempt}/${o.attempts})`);
      await sleep(o.delaySeconds);
    }
    console.log(`${why ? "FAIL" : "PASS"} ${m.name} ${m.url}${why ? ` — ${why}` : ""}`);
    results.push({ m, why });
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = results.map(
      ({ m, why }) => `| ${why ? "FAIL" : "PASS"} | ${m.name} | ${m.url} | ${why ?? ""} |`,
    );
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      [
        `### Post-deploy smoke (${o.env})`,
        "",
        "| | Check | URL | Why |",
        "| --- | --- | --- | --- |",
        ...rows,
        "",
      ].join("\n") + "\n",
    );
  }
  const failed = results.filter((r) => r.why).length;
  console.log(
    failed ? `${failed} of ${results.length} checks failed` : `all ${results.length} checks passed`,
  );
  if (failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((e) => {
    console.error(`post-deploy smoke: ${e.message}`);
    process.exit(1);
  });
