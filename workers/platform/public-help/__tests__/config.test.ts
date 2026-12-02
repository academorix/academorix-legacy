/**
 * The Worker's wrangler config (ACA-2942 S4, ADR 0083 section 6): it stays dark (no route, no
 * workers.dev, no preview URLs) and carries the Cloudflare resources the CTO created on 1 Dec 2026
 * (the flag-mirror KV namespaces and the AI Gateways) and the owner's public Turnstile site keys
 * (1 Dec 2026). No placeholder is left. Reads the file only; nothing here calls Cloudflare.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Parse JSONC: drop line and block comments outside strings and trailing commas, then JSON.
 *
 * @param text - the JSONC text.
 * @returns the parsed value.
 */
function parseJsonc(text: string): unknown {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inString) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i < 0) throw new Error("unclosed block comment");
      i++;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/** Every string value in a parsed config, with its dotted path. */
function strings(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  return [];
}

interface WorkerConfig {
  workers_dev: boolean;
  preview_urls: boolean;
  routes: unknown[];
  vars: Record<string, string>;
  kv_namespaces: Array<{ binding: string; id: string }>;
  ai_search: Array<{ binding: string; instance_name: string }>;
}

const config = parseJsonc(readFileSync(join(pkg, "wrangler.jsonc"), "utf8")) as WorkerConfig & {
  env: { staging: WorkerConfig };
};
const ACCOUNT = "8c6048c0174bc3ae148c88792e7db5a9";

/** Each environment and what the CTO created for it on 1 Dec 2026. */
const ENVS = [
  {
    name: "production",
    cfg: config,
    kv: "8c4285e915a543b8b9483d0af3a5517b",
    gateway: "academorix-public-help",
    search: "academorix-public-help",
  },
  {
    name: "staging",
    cfg: config.env.staging,
    kv: "a44abeae17224c0f9dfe90b0b94c3786",
    gateway: "academorix-public-help-staging",
    search: "academorix-public-help-staging",
  },
] as const;

test("the JSONC reader keeps URLs inside strings and drops comments and trailing commas", () => {
  assert.deepEqual(parseJsonc('{ "a": "https://x/y", // c\n /* b */ "b": [1, 2,], }'), {
    a: "https://x/y",
    b: [1, 2],
  });
});

test("no placeholder is left", () => {
  const placeholders = strings(config)
    .filter(([, v]) => /PLACEHOLDER|^0{20,}\d*$/i.test(v))
    .map(([p]) => p)
    .sort();
  assert.deepEqual(placeholders, []);
});

test("each environment has its own public Turnstile site key", () => {
  const prod = config.vars.TURNSTILE_SITE_KEY;
  const staging = config.env.staging.vars.TURNSTILE_SITE_KEY;
  for (const key of [prod, staging]) assert.match(key ?? "", /^0x4[A-Za-z0-9_-]{20,}$/);
  assert.notEqual(prod, staging);
});

for (const env of ENVS) {
  test(`${env.name}: dark (no route, no workers.dev, no preview URLs)`, () => {
    assert.equal(env.cfg.workers_dev, false);
    assert.equal(env.cfg.preview_urls, false);
    assert.deepEqual(env.cfg.routes, []);
  });

  test(`${env.name}: the flag KV namespace, the AI Gateway and the AI Search instance`, () => {
    assert.deepEqual(env.cfg.kv_namespaces, [{ binding: "FLAGS", id: env.kv }]);
    assert.equal(
      env.cfg.vars.AI_GATEWAY_URL,
      `https://gateway.ai.cloudflare.com/v1/${ACCOUNT}/${env.gateway}/anthropic`,
    );
    assert.deepEqual(env.cfg.ai_search, [{ binding: "SEARCH", instance_name: env.search }]);
  });
}
