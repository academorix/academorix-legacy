#!/usr/bin/env node
/* Tests for check-ai-deps.mjs (node:test, temp directories and the real tree). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  bannedReason,
  packageJsonDeps,
  pythonDeps,
} from "../../src/core/scripts/check/check-ai-deps.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-ai-deps.script.mjs");
const repo = join(here, "..", "..", "..", "..", "..");

const run = (root) => {
  const r = spawnSync(process.execPath, [script, "--root", root], { encoding: "utf8" });
  return { code: r.status, out: r.stderr + r.stdout };
};

const tree = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "ai-deps-"));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
  return dir;
};

const clean = {
  "package.json": JSON.stringify({ name: "x", devDependencies: { vitest: "^4" } }),
  "services/package.json": JSON.stringify({
    dependencies: { "@ai-sdk/anthropic": "4.0.0", zod: "4" },
  }),
  "workers/vision/video-analysis/pyproject.toml":
    '[project]\nname = "w"\ndependencies = [\n  "numpy>=2.1,<3",\n  "pydantic>=2.9",\n]\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
};

test("passes on the repository tree", () => {
  const r = run(repo);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /check-ai-deps: ok \(\d+ manifests scanned\)/);
});

test("passes on a clean temp tree", () => {
  const r = run(tree(clean));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /3 manifests scanned/);
});

test("fails on a planted langchain dependency", () => {
  const r = run(
    tree({
      ...clean,
      "apps/x/package.json": JSON.stringify({ dependencies: { langchain: "^0.3" } }),
    }),
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /apps\/x\/package\.json: langchain — LangChain/);
});

test("fails on @langchain/langgraph and kafkajs in devDependencies", () => {
  const r = run(
    tree({
      ...clean,
      "packages/y/package.json": JSON.stringify({
        devDependencies: { "@langchain/langgraph": "1", kafkajs: "2" },
      }),
    }),
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /@langchain\/langgraph/);
  assert.match(r.out, /kafkajs — Kafka/);
  assert.match(r.out, /2 banned dependencies/);
});

test("fails on a planted ultralytics in the worker's pyproject", () => {
  const r = run(
    tree({
      ...clean,
      "workers/vision/video-analysis/pyproject.toml":
        '[project]\ndependencies = [\n  "numpy",\n  "ultralytics==8.3.0",\n]\n',
    }),
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /ultralytics — Ultralytics YOLO is AGPL-3\.0/);
});

test("fails on BoxMOT, neo4j and vllm in requirements files", () => {
  const r = run(
    tree({ ...clean, "workers/w/requirements-gpu.txt": "boxmot==10\nneo4j>=5 # graph\nvllm\n" }),
  );
  assert.equal(r.code, 1, r.out);
  for (const n of ["boxmot", "neo4j", "vllm"]) assert.match(r.out, new RegExp(`${n} —`));
});

test("fails on Milvus clients in requirements files and package.json (ADR 0080)", () => {
  const r = run(
    tree({
      ...clean,
      "workers/w/requirements-cpu.txt": "duckdb==1.4.2\npymilvus==2.5\npyarrow==22.0.0\n",
      "package.json": JSON.stringify({ dependencies: { "@zilliz/milvus2-sdk-node": "2" } }),
    }),
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /pymilvus — Milvus/);
  assert.match(r.out, /@zilliz\/milvus2-sdk-node — Milvus/);
  assert.doesNotMatch(r.out, /duckdb —|pyarrow —/);
});

test("node_modules and virtualenvs are not scanned", () => {
  const r = run(
    tree({
      ...clean,
      "node_modules/langchain/package.json": JSON.stringify({ dependencies: { kafkajs: "1" } }),
      "workers/w/.venv/lib/requirements.txt": "ultralytics\n",
    }),
  );
  assert.equal(r.code, 0, r.out);
});

test("name rules", () => {
  assert.ok(bannedReason("LangChain-Community"));
  assert.ok(bannedReason("langchain_core"));
  assert.ok(bannedReason("neo4j-driver"));
  assert.ok(bannedReason("@confluentinc/kafka-javascript"));
  assert.equal(bannedReason("@ai-sdk/anthropic"), null);
  assert.equal(bannedReason("trackers"), null);
  assert.equal(bannedReason("numpy"), null);
  assert.equal(bannedReason("duckdb"), null);
  assert.equal(bannedReason("pyarrow"), null);
  assert.ok(bannedReason("pymilvus"));
  assert.deepEqual(
    packageJsonDeps(JSON.stringify({ peerDependencies: { a: "1" }, overrides: { b: "2" } })).sort(),
    ["a", "b"],
  );
  assert.deepEqual(pythonDeps("dependencies = [\n 'Ultralytics>=8',\n]\n", "pyproject"), [
    "Ultralytics",
  ]);
});
