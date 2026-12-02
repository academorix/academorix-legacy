#!/usr/bin/env node
// Provider smoke test (row 15.39): after a staging rollout, does the API answer and are the
// sign-in providers whose secrets should be set actually enabled? A provider is enabled only when
// its secret is set (identity/secrets.ts), so a missing one means a secret is unset or broken.
//
//   API_URL=https://staging.api.academorix.com SMOKE_PROVIDERS=google,apple \
//     node packages/academorix/cli/bin/academorix.mjs deploy provider-smoke
//
// Two requests, no writes, no credentials: GET /config/bootstrap and POST /identity/lookup with a
// reserved example.com address (the answer is the same whether or not it exists). Exit 1 on a failure.
import { pathToFileURL } from "node:url";

/** Expected providers missing from the enabled list. */
export function missingProviders(expected, enabled) {
  const on = new Set(enabled);
  return expected.filter((p) => !on.has(p));
}

/** "google, apple" → ["google", "apple"] */
export function parseList(v = "") {
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main() {
  const base = (process.env.API_URL ?? "https://staging.api.academorix.com").replace(/\/$/, "");
  const expected = parseList(process.env.SMOKE_PROVIDERS);
  let ok = true;

  const boot = await fetch(`${base}/config/bootstrap?platform=web&version=1.0.0`);
  await boot.arrayBuffer();
  console.log(`${boot.ok ? "PASS" : "FAIL"} GET /config/bootstrap ${boot.status}`);
  ok &&= boot.ok;

  const res = await fetch(`${base}/identity/lookup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "provider-smoke@example.com" }),
  });
  const body = res.ok ? await res.json() : undefined;
  const enabled = body?.socialProviders ?? [];
  const missing = missingProviders(expected, enabled);
  const pass = res.ok && missing.length === 0;
  console.log(
    `${pass ? "PASS" : "FAIL"} sign-in providers: enabled [${enabled.join(", ")}]` +
      (res.ok ? "" : ` (lookup answered ${res.status})`) +
      (missing.length ? `; expected but off: ${missing.join(", ")} — check their secrets` : ""),
  );
  ok &&= pass;
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
