#!/usr/bin/env node
// Page-cache bindings (OpenNext: KV incremental cache + D1 tag cache) for one named wrangler
// environment of an app: find or create the KV namespace `<worker>-cache` and the D1 database the
// block names, and write their ids into that block of `<app>/wrangler.jsonc` in THIS checkout.
// packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh runs it before a dev or preview deploy of the landing and
// restores the file afterwards, so nothing is committed (the same approach as
// apps/sites/renderer/scripts/cache-bindings.mjs, for any `env.<name>` block).
//
//   node packages/academorix/cli/bin/academorix.mjs deploy cf-cache-bindings apps/academorix/landing dev
//   node packages/academorix/cli/bin/academorix.mjs deploy cf-cache-bindings apps/academorix/landing preview
//
// Needs CLOUDFLARE_API_TOKEN (Workers KV Storage + D1 edit; the deploy already has it), read only
// here and never printed. Ids are not secrets. A binding that already carries an id is left alone.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const KV_BINDING = "NEXT_INC_CACHE_KV";
const D1_BINDING = "NEXT_TAG_CACHE_D1";

/**
 * Walk JSONC from `from`, calling `visit(i, depth, token)` for every string token outside comments
 * (`token` is its raw text) and every brace (`token` is "{" / "}"), with the depth BEFORE it.
 * `visit` returning true stops the walk at that index.
 */
function walk(text, from, visit) {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i);
      if (i < 0) return -1;
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
      if (i <= 0) return -1;
    } else if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      if (visit(i, depth, text.slice(i, j + 1))) return i;
      i = j;
    } else if (c === "{" || c === "[") {
      if (visit(i, depth, c)) return i;
      depth++;
    } else if (c === "}" || c === "]") {
      depth--;
      if (visit(i, depth, c)) return i;
    }
  }
  return -1;
}

/** The object value that follows the key at `keyAt`: [start of "{", index after "}"], or null. */
function objectAfter(text, keyAt) {
  const open = /^"[^"]*"\s*:\s*\{/.exec(text.slice(keyAt));
  if (!open) return null;
  const start = keyAt + open[0].length - 1;
  const end = walk(text, start, (i, depth, t) => t === "}" && depth === 0);
  return end < 0 ? null : [start, end + 1];
}

/** `[start, end)` of the `env.<name>` object in a wrangler.jsonc text, or null. */
export function envBlockRange(text, name) {
  let envAt = -1;
  walk(text, 0, (i, depth, t) => {
    if (depth === 1 && t === '"env"') {
      envAt = i;
      return true;
    }
    return false;
  });
  if (envAt < 0) return null;
  const env = objectAfter(text, envAt);
  if (!env) return null;
  let keyAt = -1;
  walk(text.slice(0, env[1]), env[0], (i, depth, t) => {
    if (depth === 1 && t === `"${name}"`) {
      keyAt = i;
      return true;
    }
    return false;
  });
  return keyAt < 0 ? null : objectAfter(text, keyAt);
}

/** What a block still needs: `kv` (binding without an id) and `d1Name` (database without an id). */
export function missingIn(block) {
  const kv = new RegExp(`\\{\\s*"binding":\\s*"${KV_BINDING}"\\s*,?\\s*\\}`).test(block);
  const d1 = new RegExp(
    `\\{\\s*"binding":\\s*"${D1_BINDING}"\\s*,\\s*"database_name":\\s*"([^"]+)"\\s*,?\\s*\\}`,
  ).exec(block);
  return { kv, d1Name: d1 ? d1[1] : null };
}

/** `block` with the ids written next to their bindings (pure). */
export function withIds(block, { kvId, d1Id }) {
  let out = block;
  if (kvId)
    out = out.replace(
      new RegExp(`\\{\\s*"binding":\\s*"${KV_BINDING}"\\s*,?\\s*\\}`),
      `{ "binding": "${KV_BINDING}", "id": "${kvId}" }`,
    );
  if (d1Id)
    out = out.replace(
      new RegExp(
        `("binding":\\s*"${D1_BINDING}"\\s*,\\s*"database_name":\\s*"[^"]+")(\\s*,?\\s*\\})`,
      ),
      `$1, "database_id": "${d1Id}"$2`,
    );
  return out;
}

/** The block's own Worker name (`"name": "…"`). */
export function workerName(block) {
  return /"name":\s*"([^"]+)"/.exec(block)?.[1] ?? null;
}

async function cf(token, method, path, body) {
  const init = {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(30_000),
  };
  if (body) init.body = JSON.stringify(body);
  const res = await fetch(`${API}${path}`, init);
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const why = (json?.errors ?? []).map((e) => e.message).join("; ") || `HTTP ${res.status}`;
    throw new Error(`Cloudflare ${method} ${path.split("?")[0]}: ${why}`);
  }
  return json;
}

async function kvNamespace(token, account, title) {
  for (let page = 1; page <= 50; page++) {
    const { result } = await cf(
      token,
      "GET",
      `/accounts/${account}/storage/kv/namespaces?per_page=100&page=${page}`,
    );
    const hit = result.find((n) => n.title === title);
    if (hit) return { id: hit.id, created: false };
    if (result.length < 100) break;
  }
  const { result } = await cf(token, "POST", `/accounts/${account}/storage/kv/namespaces`, {
    title,
  });
  return { id: result.id, created: true };
}

async function d1Database(token, account, name) {
  const { result } = await cf(
    token,
    "GET",
    `/accounts/${account}/d1/database?name=${encodeURIComponent(name)}&per_page=100`,
  );
  const hit = result.find((d) => d.name === name);
  if (hit) return { id: hit.uuid, created: false };
  const made = await cf(token, "POST", `/accounts/${account}/d1/database`, { name });
  return { id: made.result.uuid, created: true };
}

async function main() {
  const [app, env] = process.argv.slice(2);
  if (!app || !env || !/^[a-z][a-z0-9-]*$/.test(env))
    throw new Error("usage: cf-cache-bindings.mjs <app-dir> <env>");
  const file = join(app, "wrangler.jsonc");
  const text = readFileSync(file, "utf8");
  const range = envBlockRange(text, env);
  if (!range) throw new Error(`${file} has no env.${env} block`);
  const block = text.slice(...range);
  const need = missingIn(block);
  if (!need.kv && !need.d1Name) {
    console.log(`cache bindings (${app} ${env}): ids already in wrangler.jsonc`);
    return;
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set");
  const account = /"account_id":\s*"([0-9a-f]{32})"/.exec(text)?.[1];
  if (!account) throw new Error("wrangler.jsonc has no account_id");
  const worker = workerName(block);
  if (!worker) throw new Error(`env.${env} has no "name"`);
  const ids = {};
  if (need.kv) {
    const kv = await kvNamespace(token, account, `${worker}-cache`);
    ids.kvId = kv.id;
    console.log(`KV  ${worker}-cache  ${kv.id}${kv.created ? "  (created)" : ""}`);
  }
  if (need.d1Name) {
    const d1 = await d1Database(token, account, need.d1Name);
    ids.d1Id = d1.id;
    console.log(`D1  ${need.d1Name}  ${d1.id}${d1.created ? "  (created)" : ""}`);
  }
  const patched = withIds(block, ids);
  const after = missingIn(patched);
  if (after.kv || after.d1Name) throw new Error("could not write the ids into wrangler.jsonc");
  writeFileSync(file, text.slice(0, range[0]) + patched + text.slice(range[1]));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`cache bindings: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
