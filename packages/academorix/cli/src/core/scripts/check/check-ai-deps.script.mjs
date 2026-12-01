#!/usr/bin/env node
// AI and video infrastructure guard (plan ai-full-scope §18, ADR 0041 rule 8, ADR 0042).
//
//   node packages/academorix/cli/bin/academorix.mjs check ai-deps [--root <dir>]
//
// Fails when any package.json (dependencies of every kind) or a Python manifest under workers/
// (pyproject.toml, requirements*.txt) names a dependency the infrastructure decisions rule out:
//
//   - LangChain / LangGraph: the language side has its own audited agent loop (AI SDK).
//   - Kafka clients: Encore pub/sub and an AWS Batch queue instead.
//   - Graph database drivers: the data is relational in Postgres.
//   - Milvus clients: search is pgvector (HNSW) in the service's own Postgres (ADR 0080).
//   - vLLM / self-hosted LLM serving: language runs on the Claude API.
//   - Ultralytics (AGPL-3.0) and BoxMOT (AGPL-3.0): an Apache-2.0 detector and tracker instead.
//
// Exit 0 when clean, 1 when a banned dependency is found. Wired into `@academorix/backend lint`.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** [pattern on the normalised package name, why]. Names are lower-cased; `_` reads as `-`. */
export const BANNED = [
  [/^langchain($|-)/, "LangChain: no agent framework (plan §18; ADR 0041 rule 8)"],
  [/^@langchain\//, "LangChain: no agent framework (plan §18; ADR 0041 rule 8)"],
  [/^langgraph($|-)/, "LangGraph: no agent framework (plan §18; ADR 0041 rule 8)"],
  [/^@langgraph/, "LangGraph: no agent framework (plan §18; ADR 0041 rule 8)"],
  [/^kafkajs$/, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^node-rdkafka$/, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^@confluentinc\//, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^@platformatic\/kafka$/, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^kafka-python(-ng)?$/, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^confluent-kafka$/, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^aiokafka$/, "Kafka: Encore pub/sub and AWS Batch instead (plan §18)"],
  [/^neo4j(-driver)?($|-)/, "Graph database: the data is relational (plan §18)"],
  [/^@neo4j\//, "Graph database: the data is relational (plan §18)"],
  [/^py2neo$/, "Graph database: the data is relational (plan §18)"],
  [/^gremlin(python)?$/, "Graph database: the data is relational (plan §18)"],
  [/^arangojs$|^python-arango$/, "Graph database: the data is relational (plan §18)"],
  [/^dgraph-js(-http)?$|^pydgraph$/, "Graph database: the data is relational (plan §18)"],
  [/^@memgraph\/|^memgraph$/, "Graph database: the data is relational (plan §18)"],
  [/^pymilvus($|-)/, "Milvus: search is pgvector in the service's Postgres (ADR 0080)"],
  [/^@zilliz\//, "Milvus: search is pgvector in the service's Postgres (ADR 0080)"],
  [/^milvus($|-)/, "Milvus: search is pgvector in the service's Postgres (ADR 0080)"],
  [/^vllm($|-)/, "vLLM: language on the Claude API, no self-hosted LLM (plan §18)"],
  [/^ultralytics($|-)/, "Ultralytics YOLO is AGPL-3.0: Apache-2.0 detector only (ADR 0042)"],
  [/^boxmot$/, "BoxMOT is AGPL-3.0: ByteTrack from Roboflow trackers instead (ADR 0041)"],
];

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".venv",
  "venv",
  "dist",
  "build",
  ".turbo",
  ".expo",
  ".next",
  "encore.gen",
  ".claude",
  "__pycache__",
  "target",
]);

export const normalise = (name) => name.trim().toLowerCase().replace(/_/g, "-");

export function bannedReason(name) {
  const n = normalise(name);
  for (const [re, why] of BANNED) if (re.test(n)) return why;
  return null;
}

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e)) continue;
    const p = join(dir, e);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) yield* walk(p);
    else yield p;
  }
}

const DEP_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "bundleDependencies",
  "bundledDependencies",
];

/** Dependency names a package.json declares (any field, plus overrides / pnpm overrides). */
export function packageJsonDeps(text) {
  const pkg = JSON.parse(text);
  const out = new Set();
  for (const f of DEP_FIELDS) {
    const v = pkg[f];
    if (Array.isArray(v)) v.forEach((n) => out.add(n));
    else if (v && typeof v === "object") Object.keys(v).forEach((n) => out.add(n));
  }
  for (const o of [pkg.overrides, pkg.pnpm?.overrides, pkg.resolutions])
    if (o && typeof o === "object")
      Object.keys(o).forEach((n) => out.add(n.replace(/@[^@/]*$/, "") || n));
  return [...out];
}

/** Requirement names from a pyproject.toml (`dependencies = [...]` arrays) or a requirements file. */
export function pythonDeps(text, kind) {
  const names = new Set();
  const take = (spec) => {
    const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(spec);
    if (m) names.add(m[1]);
  };
  if (kind === "requirements") {
    for (const line of text.split(/\r?\n/)) {
      const l = line.replace(/#.*/, "").trim();
      if (l && !l.startsWith("-")) take(l);
    }
    return [...names];
  }
  // pyproject: every quoted string inside a `... = [ ... ]` array under a dependency key.
  const arrays = text.matchAll(/^\s*([A-Za-z0-9_.-]+)\s*=\s*\[([\s\S]*?)\]/gm);
  for (const [, key, body] of arrays) {
    if (!/dependencies|requires|^[a-z0-9_-]+$/i.test(key)) continue;
    if (/^(testpaths|pythonpath|include|exclude|addopts|packages)$/i.test(key)) continue;
    for (const [, s] of body.matchAll(/["']([^"']+)["']/g)) take(s);
  }
  return [...names];
}

export function scan(root) {
  const findings = [];
  let files = 0;
  for (const p of walk(root)) {
    const base = p.split(/[\\/]/).pop();
    let deps = null;
    try {
      if (base === "package.json") deps = packageJsonDeps(readFileSync(p, "utf8"));
      else if (base === "pyproject.toml") deps = pythonDeps(readFileSync(p, "utf8"), "pyproject");
      else if (/^requirements.*\.txt$/.test(base))
        deps = pythonDeps(readFileSync(p, "utf8"), "requirements");
    } catch (e) {
      findings.push({ file: relative(root, p), name: "(unreadable)", why: String(e.message ?? e) });
      continue;
    }
    if (!deps) continue;
    files++;
    for (const name of deps) {
      const why = bannedReason(name);
      if (why) findings.push({ file: relative(root, p), name, why });
    }
  }
  return { files, findings };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({ options: { root: { type: "string" } }, strict: false });
  const root = resolve(
    typeof values.root === "string"
      ? values.root
      : join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "..", ".."),
  );
  if (!existsSync(root)) {
    console.error(`check-ai-deps: no such directory ${root}`);
    process.exit(2);
  }
  const { files, findings } = scan(root);
  if (findings.length) {
    for (const f of findings) console.error(`check-ai-deps: ${f.file}: ${f.name} — ${f.why}`);
    console.error(
      `check-ai-deps: ${findings.length} banned dependenc${findings.length === 1 ? "y" : "ies"}`,
    );
    process.exit(1);
  }
  console.log(`check-ai-deps: ok (${files} manifests scanned)`);
}
