#!/usr/bin/env node
// Page-cache bindings for the sites Worker (open-next.config.ts): find or create the KV
// namespace and the D1 database of one environment in the Cloudflare account, and write their
// ids into wrangler.jsonc of THIS checkout. packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh runs it before a
// sites deploy and restores the file afterwards, so nothing is committed.
//
//   node apps/sites/sites/scripts/cache-bindings.mjs <staging|staging-aws|prod>
//
// Needs CLOUDFLARE_API_TOKEN in the environment (Workers KV Storage + D1 edit; the deploy
// already has it) — read only here, never printed. Ids are not secrets. A binding that already
// carries an id in wrangler.jsonc is left alone (no API call for it).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const KV_BINDING = "NEXT_INC_CACHE_KV";
const D1_BINDING = "NEXT_TAG_CACHE_D1";

/** The Worker of each environment; its KV namespace is `<worker>-cache`. */
export const WORKERS = {
  prod: "academorix-sites",
  staging: "academorix-sites-staging",
  "staging-aws": "academorix-sites-staging-aws",
};

/**
 * The text of one environment's block: top level (prod) = before `"env"`, staging = from `"env"` to
 * the staging-aws key, staging-aws = from that key to the end. Joined in this order they are the
 * file again.
 */
export function splitConfig(text) {
  const at = text.search(/^\s*"env"\s*:/m);
  if (at < 0) throw new Error('wrangler.jsonc has no "env" block');
  const aws = text.search(/^\s*"staging-aws"\s*:/m);
  if (aws < at) throw new Error('wrangler.jsonc has no "staging-aws" block after "env"');
  return { prod: text.slice(0, at), staging: text.slice(at, aws), "staging-aws": text.slice(aws) };
}

/** What one environment's block still needs: `kv` (no id yet) and `d1` (name, no id yet). */
export function missingIn(block) {
  const kvBare = new RegExp(`\\{\\s*"binding":\\s*"${KV_BINDING}"\\s*,?\\s*\\}`).test(block);
  const d1 = new RegExp(
    `\\{\\s*"binding":\\s*"${D1_BINDING}"\\s*,\\s*"database_name":\\s*"([^"]+)"\\s*,?\\s*\\}`,
  ).exec(block);
  return { kv: kvBare, d1Name: d1 ? d1[1] : null };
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
  const env = process.argv[2];
  if (!Object.hasOwn(WORKERS, env ?? ""))
    throw new Error("usage: cache-bindings.mjs <staging|staging-aws|prod>");
  const file = join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.jsonc");
  const text = readFileSync(file, "utf8");
  const blocks = splitConfig(text);
  const block = blocks[env];
  const need = missingIn(block);
  if (!need.kv && !need.d1Name) {
    console.log(`sites cache bindings (${env}): ids already in wrangler.jsonc`);
    return;
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set");
  const account = /"account_id":\s*"([0-9a-f]{32})"/.exec(text)?.[1];
  if (!account) throw new Error("wrangler.jsonc has no account_id");
  const worker = WORKERS[env];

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
  writeFileSync(
    file,
    Object.keys(WORKERS)
      .map((k) => (k === env ? patched : blocks[k]))
      .join(""),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`sites cache bindings: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
}
