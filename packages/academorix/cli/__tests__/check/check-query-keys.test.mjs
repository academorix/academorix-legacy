#!/usr/bin/env node
/* Tests for check-query-keys.mjs using node:test, temp dirs and a temp baseline. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-query-keys.script.mjs");
const repo = resolve(here, "../../../../..");

function setup(files, baseline) {
  const dir = mkdtempSync(join(tmpdir(), "query-keys-"));
  const src = join(dir, "src");
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(src, name)), { recursive: true });
    writeFileSync(join(src, name), body);
  }
  const baselinePath = join(dir, "baseline.json");
  const key = (name) => relative(repo, join(src, name));
  if (baseline)
    writeFileSync(
      baselinePath,
      JSON.stringify(Object.fromEntries(Object.entries(baseline).map(([n, c]) => [key(n), c]))),
    );
  return { src, baselinePath, key };
}

function run({ src, baselinePath }, ...extra) {
  const r = spawnSync(process.execPath, [script, src, ...extra], {
    encoding: "utf8",
    env: { ...process.env, QUERY_KEYS_BASELINE: baselinePath },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

test("passes when nothing is hand-written", () => {
  const r = run(setup({ "a.tsx": "useAthletes();\n" }));
  assert.equal(r.code, 0, r.out);
});

test("fails on a new inline queryKey, setQueryData or newIdempotencyKey()", () => {
  const r = run(
    setup({
      "a.tsx":
        'useQuery({ queryKey: ["athletes"] });\nqc.setQueryData<X>(["a"], x);\nconst k = newIdempotencyKey();\n',
    }),
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /a\.tsx: 3 hand-written/);
});

test("exempts generated code, tests and the helper itself", () => {
  const r = run(
    setup({
      "generated/hooks.ts": 'queryKey: ["x"]; newIdempotencyKey();\n',
      "a.test.ts": 'queryKey: ["x"]\n',
      "idempotency.ts": "export function newIdempotencyKey() {}\nnewIdempotencyKey();\n",
    }),
  );
  assert.equal(r.code, 0, r.out);
});

test("baselined sites pass; growth fails", () => {
  const files = { "a.tsx": 'queryKey: ["x"]\n' };
  assert.equal(run(setup(files, { "a.tsx": 1 })).code, 0);
  const r = run(setup({ "a.tsx": 'queryKey: ["x"]\nqueryKey: ["y"]\n' }, { "a.tsx": 1 }));
  assert.equal(r.code, 1, r.out);
});

test("a shrunk file asks for a lower baseline; --write records it", () => {
  const ctx = setup({ "a.tsx": "useX();\n" }, { "a.tsx": 2 });
  const r = run(ctx);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /lower the baseline/);
  assert.equal(run(ctx, "--write").code, 0);
  assert.deepEqual(JSON.parse(readFileSync(ctx.baselinePath, "utf8")), {});
  assert.equal(run(ctx).code, 0);
});
