#!/usr/bin/env node
// Academorix file contract:
// Purpose: lists every Encore resource the backend declares under services/ (SQL databases, Pub/Sub topics and subscriptions, buckets, cache clusters, secret names, cron jobs) into src/generated/encore-resources.json, the one input of the self-hosted production CDK app (ACA-3137 part B) and of CRONS-PROD.md.
// Boundary: reads source text only; never connects to anything, never reads a secret value (only the literal name in `secret("Name")`). Resource declarations must stay literal for Encore, so only string literals are counted.
// Runtime: node
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
/**
 * Usage (from the repository root or anywhere):
 *
 *   node infra/selfhost/scripts/encore-resources.mjs          # rewrite the JSON
 *   node infra/selfhost/scripts/encore-resources.mjs --check  # exit 1 when the JSON is stale
 *
 * The JSON is committed so `cdk synth` needs neither the Encore daemon nor AWS. Run it after any
 * change to a `new SQLDatabase`, `new Topic`, `new Subscription`, `new Bucket`, `new CacheCluster`,
 * `secret(` or `new CronJob` in services/.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const out = join(here, "../src/generated/encore-resources.json");
const SKIP = new Set(["node_modules", "encore.gen", ".encore", "__tests__"]);

/** Every non-test TypeScript source file under services/. */
function sourceFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry) || entry.startsWith(".")) continue;
      const path = join(dir, entry);
      let info;
      try {
        info = statSync(path);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry) && !/\.(test|spec|d)\.tsx?$/.test(entry)) files.push(path);
    }
  };
  walk(join(repo, "services"));
  return files.sort();
}

/** The `{ ... }` object literal that starts at `open` (index of "{"), braces balanced. */
function objectAt(text, open) {
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    if (text[k] === "{") depth++;
    else if (text[k] === "}" && --depth === 0) return text.slice(open, k + 1);
  }
  return "";
}

const first = (re, text) => re.exec(text)?.[1];
/** Strips line and block comments so a commented example never counts. */
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const files = sourceFiles();
const text = new Map(files.map((f) => [f, code(readFileSync(f, "utf8"))]));
const rel = (f) => relative(repo, f);
/** services/<area>/<service> of a file. */
const serviceDir = (f) => rel(f).split("/").slice(0, 3).join("/");

// --- service names (encore.service.ts) ------------------------------------------------------------
const serviceName = new Map();
for (const [f, t] of text) {
  if (!f.endsWith("encore.service.ts")) continue;
  const name = first(/new\s+Service\(\s*"([\w-]+)"/, t);
  if (name) serviceName.set(serviceDir(f), name);
}

// --- databases -----------------------------------------------------------------------------------
const databases = new Map();
for (const [f, t] of text)
  for (const m of t.matchAll(/new\s+SQLDatabase\s*\(\s*"([\w-]+)"/g))
    if (!databases.has(m[1]))
      databases.set(m[1], { name: m[1], service: serviceName.get(serviceDir(f)) ?? null });

// --- topics --------------------------------------------------------------------------------------
const topics = new Map();
/** identifier → topic names declared under it, per file (for import resolution). */
const topicByFileIdent = new Map();
const topicByIdent = new Map();
for (const [f, t] of text) {
  for (const m of t.matchAll(
    /(?:export\s+)?const\s+(\w+)\s*(?::[^=]+)?=\s*new\s+Topic\s*<[\s\S]*?>\s*\(\s*"([\w-]+)"\s*,\s*\{/g,
  )) {
    const opts = objectAt(t, m.index + m[0].length - 1);
    topics.set(m[2], {
      name: m[2],
      service: serviceName.get(serviceDir(f)) ?? null,
      deliveryGuarantee: first(/deliveryGuarantee:\s*"([\w-]+)"/, opts) ?? "at-least-once",
      ordered: /orderingAttribute/.test(opts),
    });
    topicByFileIdent.set(`${f}#${m[1]}`, m[2]);
    topicByIdent.set(m[1], [...(topicByIdent.get(m[1]) ?? []), m[2]]);
  }
}

/** Resolves the topic a subscription's first argument names, following one relative import. */
function resolveTopic(file, ident) {
  const local = topicByFileIdent.get(`${file}#${ident}`);
  if (local) return local;
  const t = text.get(file);
  for (const m of t.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const names = m[1].split(",").map((s) => s.trim().split(/\s+as\s+/));
    const hit = names.find((n) => (n[1] ?? n[0]) === ident);
    if (!hit || !m[2].startsWith(".")) continue;
    const base = resolve(dirname(file), m[2]);
    for (const cand of [`${base}.ts`, join(base, "index.ts"), base]) {
      const found = topicByFileIdent.get(`${cand}#${hit[0]}`);
      if (found) return found;
    }
  }
  const global = topicByIdent.get(ident) ?? [];
  return global.length === 1 ? global[0] : null;
}

// --- subscriptions -------------------------------------------------------------------------------
const subscriptions = [];
const unresolved = [];
for (const [f, t] of text) {
  for (const m of t.matchAll(/new\s+Subscription\s*\(\s*(\w+)\s*,\s*"([\w-]+)"\s*,\s*\{/g)) {
    const opts = objectAt(t, m.index + m[0].length - 1);
    const topic = resolveTopic(f, m[1]);
    if (!topic) {
      unresolved.push(`${rel(f)}: ${m[1]} → ${m[2]}`);
      continue;
    }
    const ack = first(/ackDeadline:\s*"(\d+)([smh])"/, opts);
    const ackUnit = first(/ackDeadline:\s*"\d+([smh])"/, opts);
    const ackSeconds = ack ? Number(ack) * { s: 1, m: 60, h: 3600 }[ackUnit] : 30;
    const maxRetries = Number(first(/maxRetries:\s*(\d+)/, opts) ?? 100);
    subscriptions.push({
      topic,
      name: m[2],
      service: serviceName.get(serviceDir(f)) ?? null,
      ackDeadlineSeconds: ackSeconds,
      maxRetries,
    });
  }
}
if (unresolved.length) {
  console.error(`could not resolve the topic of ${unresolved.length} subscription(s):`);
  for (const u of unresolved) console.error(`  ${u}`);
  process.exit(1);
}

// --- buckets, caches, secrets --------------------------------------------------------------------
const buckets = new Map();
const caches = new Map();
const secrets = new Map();
for (const [f, t] of text) {
  for (const m of t.matchAll(/new\s+Bucket\s*\(\s*"([\w-]+)"\s*(?:,\s*\{)?/g)) {
    const opts = m[0].endsWith("{") ? objectAt(t, m.index + m[0].length - 1) : "";
    buckets.set(m[1], {
      name: m[1],
      service: serviceName.get(serviceDir(f)) ?? null,
      public: /public:\s*true/.test(opts),
    });
  }
  for (const m of t.matchAll(/new\s+CacheCluster\s*\(\s*"([\w-]+)"\s*(?:,\s*\{)?/g)) {
    const opts = m[0].endsWith("{") ? objectAt(t, m.index + m[0].length - 1) : "";
    caches.set(m[1], {
      name: m[1],
      evictionPolicy: first(/evictionPolicy:\s*"([\w-]+)"/, opts) ?? "allkeys-lru",
    });
  }
  for (const m of t.matchAll(/\bsecret\s*\(\s*"(\w+)"\s*\)/g)) {
    const svc = serviceName.get(serviceDir(f)) ?? serviceDir(f);
    secrets.set(m[1], [...new Set([...(secrets.get(m[1]) ?? []), svc])].sort());
  }
}

// --- crons ---------------------------------------------------------------------------------------
/** Finds `const <name> = api({ ... }` inside the cron's service folder. */
function endpointOptions(dir, name) {
  for (const [f, t] of text) {
    if (serviceDir(f) !== dir) continue;
    const m = new RegExp(
      `const\\s+${name}\\s*=\\s*api(\\.raw)?\\s*(?:<[^>]*>)?\\s*\\(\\s*\\{`,
    ).exec(t);
    if (!m) continue;
    const o = objectAt(t, m.index + m[0].length - 1);
    return {
      file: rel(f),
      expose: /expose:\s*true/.test(o),
      auth: /auth:\s*true/.test(o),
      method: first(/method:\s*"([A-Z*]+)"/, o) ?? "POST",
      path: first(/path:\s*"([^"]+)"/, o) ?? null,
    };
  }
  return null;
}
const crons = [];
for (const [f, t] of text) {
  for (const m of t.matchAll(/new\s+CronJob\s*\(\s*"([\w-]+)"\s*,\s*\{/g)) {
    const opts = objectAt(t, m.index + m[0].length - 1);
    const endpoint =
      first(/endpoint:\s*([\w$.]+)/, opts)
        ?.split(".")
        .pop() ?? null;
    const dir = serviceDir(f);
    const service = serviceName.get(dir) ?? null;
    const api = endpoint ? endpointOptions(dir, endpoint) : null;
    const every = first(/every:\s*"([^"]+)"/, opts);
    crons.push({
      name: m[1],
      title: first(/title:\s*\n?\s*"([^"]+)"/, opts) ?? null,
      schedule: every ? `every ${every}` : (first(/schedule:\s*"([^"]+)"/, opts) ?? null),
      service,
      endpoint,
      // Encore's default path for an endpoint without `path` is /<service>.<endpoint>.
      path: api?.path ?? (service && endpoint ? `/${service}.${endpoint}` : null),
      expose: api?.expose ?? false,
      auth: api?.auth ?? false,
      declaredIn: rel(f),
    });
  }
}

const byName = (a, b) => a.name.localeCompare(b.name);
const result = {
  $comment:
    "GENERATED by infra/selfhost/scripts/encore-resources.mjs from services/. Do not edit; run the script.",
  databases: [...databases.values()].sort(byName),
  topics: [...topics.values()].sort(byName),
  subscriptions: subscriptions.sort(
    (a, b) => a.topic.localeCompare(b.topic) || a.name.localeCompare(b.name),
  ),
  buckets: [...buckets.values()].sort(byName),
  caches: [...caches.values()].sort(byName),
  secrets: [...secrets].map(([name, services]) => ({ name, services })).sort(byName),
  crons: crons.sort(byName),
};
const json = `${JSON.stringify(result, null, 2)}\n`;

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(out, "utf8");
  } catch {
    // missing counts as stale
  }
  if (current !== json) {
    console.error(`${rel(out)} is stale: run node infra/selfhost/scripts/encore-resources.mjs`);
    process.exit(1);
  }
  console.log(`${rel(out)} is current`);
} else {
  writeFileSync(out, json);
  console.log(
    `${rel(out)}: ${result.databases.length} databases, ${result.topics.length} topics, ${result.subscriptions.length} subscriptions, ${result.buckets.length} buckets, ${result.caches.length} caches, ${result.secrets.length} secret names, ${result.crons.length} crons`,
  );
}
