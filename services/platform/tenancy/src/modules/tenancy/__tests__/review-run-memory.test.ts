import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { collectGarbage } from "../../../../../../lib/seed/breathe";
import type { DemoRunState } from "../../../database/seeders/demo-run-types";
import { reviewStepNames, runReviewStep } from "../actions/review-run";

/*
 * Memory budget of the App Store review run (opt-in, REVIEW_SEED=1 — it seeds through every
 * service). Production runs all 41 services in ONE 512 MiB instance next to live traffic.
 *
 * RSS is sampled every 25 ms while each step runs and its events drain. The first run is the
 * warm-up and is only reported: in `encore test` a service's modules load on its first call
 * (vite-node then also keeps their source and source maps, ~70 MB measured 2026-10-25), which
 * production pays at boot. The second run — the refresh production performs on a warm
 * instance: purge, rebuild, history, passwords — must stay under the budget over its own start.
 */

const BUDGET_MB = 100;
const ROOT = path.resolve(import.meta.dirname, "../../../../../support/src/module");
const SKIP = new Set(["node_modules", "encore.gen", "lib", "scripts"]);
const MB = (n: number) => Math.round(n / 1_048_576);
const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

function subscriptionModules(dir = ROOT): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith("..")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...subscriptionModules(full));
    else if (
      name.endsWith(".ts") &&
      !name.endsWith(".test.ts") &&
      readFileSync(full, "utf8").includes("new Subscription(")
    )
      out.push(full);
  }
  return out.sort();
}

describe.skipIf(!process.env.REVIEW_SEED)("review academy run — memory", () => {
  it(`a warm refresh stays under ${BUDGET_MB} MB of RSS growth`, async () => {
    for (const m of subscriptionModules()) await import(m);
    const source = { password: "review-test-password-1", useDemoPasswordSecret: false };
    let peak = 0;
    const timer = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 25);
    const run = async () => {
      collectGarbage();
      const start = process.memoryUsage().rss;
      peak = start;
      const steps: { step: string; peakMB: number; ok: boolean }[] = [];
      let state: DemoRunState | null = null;
      for (const name of reviewStepNames()) {
        state = await runReviewStep(name, state, source);
        await settle(1_500); // the step's events drain
        steps.push({ step: name, peakMB: MB(peak - start), ok: state.steps.at(-1)?.ok ?? false });
      }
      return { peakMB: MB(peak - start), steps };
    };
    try {
      const cold = await run();
      const warm = await run();
      console.log(JSON.stringify({ cold, warm }));
      expect([...cold.steps, ...warm.steps].filter((s) => !s.ok)).toEqual([]);
      expect(warm.peakMB).toBeLessThan(BUDGET_MB);
    } finally {
      clearInterval(timer);
    }
  }, 900_000);
});
