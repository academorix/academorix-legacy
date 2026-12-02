import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ACCOUNT_ERASED_DEAD_LETTER_LOG,
  ACCOUNT_ERASED_RETRY,
  ACCOUNT_ERASED_SUBSCRIPTIONS,
  ALERT_MARGIN_RETRIES,
  ATTEMPT_ALLOWANCE_MS,
  alertFromAttempt,
  durationMs,
  retryBudgetMs,
  shouldAlert,
} from "../account-erased-policy";

/*
 * ACA-2557: every `account-erased` subscription retries on ACCOUNT_ERASED_RETRY (written out
 * literally, since Encore reads it from the source) and alerts on every failure of its last
 * attempts, so the copies of an erased account are gone well inside the 2-day margin before the
 * 30-day deadline. It imports the pure policy (account-erased-policy.ts), so plain vitest runs it.
 */
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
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

/**
 * Each `account-erased` subscription in the services, with its config text, in either shape the
 * formatter writes: `new Subscription(accountErased, "<name>", {` … `\n});` when it fits on one
 * line, or `new Subscription(\n  accountErased,\n  "<name>",\n  {` … `\n  },\n);` when the name
 * makes it too long.
 */
const SUBSCRIPTION =
  /new Subscription\(\s*accountErased,\s*"([a-z-]+)",\s*\{([\s\S]*?)\n(?:\}|  \},\n)\);/g;

/** Every `new Subscription(` whose topic is `accountErased`, counted without reading the config. */
const SUBSCRIPTION_START = /new Subscription\(\s*accountErased\s*,/g;

function subscriptions(): { file: string; name: string; config: string }[] {
  const out: { file: string; name: string; config: string }[] = [];
  for (const f of sources(ROOT)) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(SUBSCRIPTION))
      out.push({
        file: relative(ROOT, f).split("\\").join("/"),
        name: m[1] ?? "",
        config: m[2] ?? "",
      });
  }
  return out;
}

/** An independent count: every `new Subscription(accountErased,` start, whatever follows it. */
function subscriptionStarts(): number {
  let n = 0;
  for (const f of sources(ROOT))
    n += [...readFileSync(f, "utf8").matchAll(SUBSCRIPTION_START)].length;
  return n;
}

const LITERAL = `retryPolicy: { minBackoff: "${ACCOUNT_ERASED_RETRY.minBackoff}", maxBackoff: "${ACCOUNT_ERASED_RETRY.maxBackoff}", maxRetries: ${ACCOUNT_ERASED_RETRY.maxRetries} }`;

describe("account-erased subscriptions (ACA-2557)", () => {
  const found = subscriptions();

  it("are exactly the listed twenty-two", () => {
    expect(ACCOUNT_ERASED_SUBSCRIPTIONS).toHaveLength(22);
    expect(found.map((s) => s.name).sort()).toEqual([...ACCOUNT_ERASED_SUBSCRIPTIONS].sort());
  });

  it("the parse misses none: an independent count of subscription starts agrees", () => {
    // A shape the parse can't read would be counted here and missing above.
    expect(subscriptionStarts()).toBe(ACCOUNT_ERASED_SUBSCRIPTIONS.length);
    expect(found).toHaveLength(subscriptionStarts());
  });

  it("reads both formatter shapes", () => {
    const oneLine = `new Subscription(accountErased, "a-erased", {\n  handler: async (m) => {\n    await f({\n      x: 1,\n    });\n  },\n  ${LITERAL},\n});`;
    const split = `new Subscription(\n  accountErased,\n  "b-erased",\n  {\n    handler: async (m) => {\n      await f(m);\n    },\n    ${LITERAL},\n  },\n);`;
    const got = [...`${oneLine}\n${split}`.matchAll(SUBSCRIPTION)].map((m) => [m[1], m[2]]);
    expect(got.map(([n]) => n)).toEqual(["a-erased", "b-erased"]);
    for (const [, config] of got) expect(config).toContain(LITERAL);
  });

  it.each(found.map((s) => [s.name, s] as const))(
    "%s retries on ACCOUNT_ERASED_RETRY and alerts on its last attempts",
    (name, s) => {
      expect(s.config, s.file).toContain(LITERAL);
      expect(s.config, s.file).toContain(`alertOnLastAttempt("${name}",`);
    },
  );
});

describe("the dead-letter alert (ACA-2557)", () => {
  const field = (o: unknown, k: string): unknown =>
    typeof o === "object" && o !== null && k in o ? Reflect.get(o, k) : undefined;

  it("is a Better Stack log alert on the line alertOnLastAttempt logs, in production and staging", () => {
    const cfg: unknown = JSON.parse(
      readFileSync(join(ROOT, "..", "infra", "platform", "config", "betterstack.json"), "utf8"),
    );
    const alerts: unknown[] = [field(cfg, "logAlerts")].flat();
    const ours = alerts.filter((a) => field(a, "message") === ACCOUNT_ERASED_DEAD_LETTER_LOG);
    expect(
      ours.map((a) => `${String(field(a, "env"))}/${String(field(a, "level"))}`).sort(),
    ).toEqual(["prod/error", "staging/error"]);
  });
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
});

describe("when a failing attempt alerts", () => {
  it("every failure from attempt 18 of 21 alerts, the last one included; 17 and earlier do not", () => {
    expect(alertFromAttempt(ACCOUNT_ERASED_RETRY)).toBe(18);
    expect(shouldAlert(null, ACCOUNT_ERASED_RETRY)).toBe(false);
    for (const attempt of [1, 2, 16, 17])
      expect(shouldAlert(attempt, ACCOUNT_ERASED_RETRY)).toBe(false);
    for (const attempt of [18, 19, 20, 21])
      expect(shouldAlert(attempt, ACCOUNT_ERASED_RETRY)).toBe(true);
  });

  it("the threshold follows maxRetries: maxRetries - ALERT_MARGIN_RETRIES, never a fixed number", () => {
    expect(ALERT_MARGIN_RETRIES).toBe(2);
    for (const maxRetries of [5, 10, 20, 40]) {
      const policy = { maxRetries };
      expect(alertFromAttempt(policy)).toBe(maxRetries - 2);
      expect(shouldAlert(maxRetries - 3, policy)).toBe(false);
      expect(shouldAlert(maxRetries - 2, policy)).toBe(true);
      expect(shouldAlert(maxRetries + 1, policy)).toBe(true);
    }
    // Moving maxRetries moves the threshold: 18 alerts on 20 retries, not on 30.
    expect(shouldAlert(18, { maxRetries: 30 })).toBe(false);
    expect(shouldAlert(28, { maxRetries: 30 })).toBe(true);
  });
});
