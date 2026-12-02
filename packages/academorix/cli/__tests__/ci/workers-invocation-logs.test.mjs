#!/usr/bin/env node
/* ACA-2952 R2 (CTO 1 Dec 2026, privacy; ACA-2998 F30 adds the console and Oversight Workers, which
 * serve the legacy credential paths): the website and academy-sites Workers keep their own log
 * lines in Workers Logs, but never the invocation log. That per-request record keeps the full request
 * URL, which an older credential link (/delete-account/<token>, /join/<token>, /auth/magic?token=)
 * or a capability address (/pay, /s, /c, /~preview) carries. This pins `logs.invocation_logs: false`
 * on every block of apps/academorix/landing/wrangler.jsonc, apps/sites/sites/wrangler.jsonc,
 * apps/academorix/console/wrangler.jsonc and apps/oversight/oversight/wrangler.jsonc that turns observability
 * on (the last two set it in every env block, as wrangler does not inherit it), so a later edit that turns it back on fails here. Old records age out; nothing is deleted. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parseJsonc } from "../../src/core/scripts/deploy/cf-edge-bindings.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

/** The Workers whose request URLs can carry a credential or a capability token. */
const WORKERS = [
  "apps/academorix/landing/wrangler.jsonc",
  "apps/sites/sites/wrangler.jsonc",
  "apps/academorix/console/wrangler.jsonc",
  "apps/oversight/oversight/wrangler.jsonc",
];

/** The Workers that pin it in every env block too (wrangler does not inherit `observability`). */
const PINNED_IN_EVERY_ENV = [
  "apps/academorix/console/wrangler.jsonc",
  "apps/oversight/oversight/wrangler.jsonc",
];

/**
 * Every place an `observability` block can sit: the top level (production) and each `env` block
 * (wrangler does not inherit `observability` into an env, so an env that sets it is checked on its own).
 * Returns `[where, observability | undefined]`.
 */
export function observabilityBlocks(config) {
  const out = [["top level", config.observability]];
  for (const [name, env] of Object.entries(config.env ?? {}))
    out.push([`env.${name}`, env?.observability]);
  return out;
}

/** The problems of one block: logging on with invocation logs not explicitly off. */
export function invocationLogProblems(where, observability) {
  if (!observability || observability.enabled === false) return [];
  const logsOn = observability.logs?.enabled !== false;
  if (logsOn && observability.logs?.invocation_logs !== false)
    return [`${where}: observability is on, so logs.invocation_logs must be false`];
  return [];
}

for (const file of WORKERS)
  test(`${file}: invocation logs are off wherever observability is on`, () => {
    const config = parseJsonc(readFileSync(join(repo, file), "utf8"));
    const blocks = observabilityBlocks(config);
    const problems = blocks.flatMap(([where, o]) => invocationLogProblems(where, o));
    assert.deepEqual(problems, []);
    // Production keeps the Worker's own log lines (the point of the ruling: no blind spot).
    assert.equal(config.observability?.enabled, true, `${file}: production keeps its log lines`);
    assert.equal(config.observability?.logs?.invocation_logs, false);
  });

for (const file of PINNED_IN_EVERY_ENV)
  test(`${file}: every env block pins observability with invocation logs off`, () => {
    const config = parseJsonc(readFileSync(join(repo, file), "utf8"));
    const missing = Object.entries(config.env ?? {})
      .filter(([, env]) => env?.observability?.logs?.invocation_logs !== false)
      .map(([name]) => `env.${name}`);
    assert.deepEqual(missing, []);
  });

test("the rule: an observability block that logs invocations fails, one that is off or drops them passes", () => {
  assert.deepEqual(invocationLogProblems("x", { enabled: true }), [
    "x: observability is on, so logs.invocation_logs must be false",
  ]);
  assert.deepEqual(
    invocationLogProblems("x", { enabled: true, logs: { invocation_logs: true } }).length,
    1,
  );
  assert.deepEqual(
    invocationLogProblems("x", { enabled: true, logs: { invocation_logs: false } }),
    [],
  );
  assert.deepEqual(invocationLogProblems("x", { enabled: false }), []);
  assert.deepEqual(invocationLogProblems("x", { enabled: true, logs: { enabled: false } }), []);
  assert.deepEqual(invocationLogProblems("x", undefined), []);
  assert.deepEqual(
    observabilityBlocks({
      observability: { enabled: true },
      env: { staging: { observability: { enabled: true } }, dev: {} },
    }).map(([w]) => w),
    ["top level", "env.staging", "env.dev"],
  );
});
