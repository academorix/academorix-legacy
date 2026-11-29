import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ACCOUNT_ERASED_RETRY,
  ACCOUNT_ERASED_SUBSCRIPTIONS,
  ATTEMPT_ALLOWANCE_MS,
  durationMs,
  isLastAttempt,
  retryBudgetMs,
} from "./account-erased-retry";

/*
 * ACA-2557: every `account-erased` subscription retries on ACCOUNT_ERASED_RETRY (written out
 * literally, since Encore reads it from the source) and alerts on its last attempt, so the copies
 * of an erased account are gone well inside the 2-day margin before the 30-day deadline.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore", "dist", ".turbo"]);
const HOUR = 3_600_000;

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) sources(join(dir, e.name), out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(join(dir, e.name));
  }
  return out;
}

/** Each `new Subscription(accountErased, "<name>", { … });` in the services, with its config text. */
function subscriptions(): { file: string; name: string; config: string }[] {
  const out: { file: string; name: string; config: string }[] = [];
  for (const f of sources(ROOT)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(
      /new Subscription\(accountErased, "([a-z-]+)", \{([\s\S]*?)\n\}\);/g,
    ))
      out.push({
        file: relative(ROOT, f).split("\\").join("/"),
        name: m[1] ?? "",
        config: m[2] ?? "",
      });
  }
  return out;
}

const LITERAL = `retryPolicy: { minBackoff: "${ACCOUNT_ERASED_RETRY.minBackoff}", maxBackoff: "${ACCOUNT_ERASED_RETRY.maxBackoff}", maxRetries: ${ACCOUNT_ERASED_RETRY.maxRetries} }`;

describe("account-erased subscriptions (ACA-2557)", () => {
  const found = subscriptions();

  it("are exactly the listed thirteen", () => {
    expect(found.map((s) => s.name).sort()).toEqual([...ACCOUNT_ERASED_SUBSCRIPTIONS].sort());
  });

  it.each(found.map((s) => [s.name, s] as const))(
    "%s retries on ACCOUNT_ERASED_RETRY and alerts on its last attempt",
    (name, s) => {
      expect(s.config, s.file).toContain(LITERAL);
      expect(s.config, s.file).toContain(`alertOnLastAttempt("${name}",`);
    },
  );
});

describe("the retry budget", () => {
  it("reads Encore durations", () => {
    expect(durationMs("10s")).toBe(10_000);
    expect(durationMs("10m")).toBe(600_000);
    expect(durationMs("6h")).toBe(6 * HOUR);
    expect(() => durationMs("10d")).toThrow();
  });

  it("is bounded: every wait at the longest backoff, every attempt at the allowance", () => {
    expect(ATTEMPT_ALLOWANCE_MS).toBe(10 * 60_000);
    expect(retryBudgetMs(ACCOUNT_ERASED_RETRY)).toBe(20 * 10 * 60_000 + 21 * 10 * 60_000);
    expect(retryBudgetMs(ACCOUNT_ERASED_RETRY)).toBeLessThanOrEqual(7 * HOUR);
    // Encore's default (100 retries, to 10 minutes) would be far longer: why the policy is explicit.
    expect(retryBudgetMs({ maxBackoff: "10m", maxRetries: 100 })).toBeGreaterThan(24 * HOUR);
  });

  it("alerts only on the last attempt the policy allows", () => {
    expect(isLastAttempt(null, ACCOUNT_ERASED_RETRY)).toBe(false);
    expect(isLastAttempt(1, ACCOUNT_ERASED_RETRY)).toBe(false);
    expect(isLastAttempt(20, ACCOUNT_ERASED_RETRY)).toBe(false);
    expect(isLastAttempt(21, ACCOUNT_ERASED_RETRY)).toBe(true);
  });
});
