import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { denied } from "./support/denylist";
import { IDS_FILE, test } from "./support/fixtures";
import { isWrite, loadInventory } from "./support/inventory";
import type { IdPool } from "./support/synth";

/*
 * Walks every exposed, authenticated GET with no required input as the owner, and collects the
 * public ids (`ath_…`, `tea_…`) in the responses. The sweeps use them so a "valid" request names
 * a real record, and so the cross-tenant check has real ids to ask for from the other academy.
 */
const PUBLIC_ID = /^([a-z]{2,5})_[0-9a-z]{26}$/;

function collect(v: unknown, pool: Record<string, Set<string>>, depth = 0): void {
  if (depth > 8) return;
  if (typeof v === "string") {
    const m = PUBLIC_ID.exec(v);
    if (m?.[1]) (pool[m[1]] ??= new Set()).add(v);
  } else if (Array.isArray(v)) v.slice(0, 20).forEach((x) => collect(x, pool, depth + 1));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => collect(x, pool, depth + 1));
}

test("harvest public ids from the seeded world", async ({ sweepOwner }) => {
  test.setTimeout(300_000);
  const pool: Record<string, Set<string>> = {};
  const targets = loadInventory().endpoints.filter(
    (e) =>
      e.expose &&
      e.auth &&
      !e.raw &&
      !isWrite(e) &&
      !denied(e) &&
      e.fields.every((f) => !f.required),
  );
  for (const e of targets) {
    const res = await sweepOwner.get(e.path.replace(/[:*][A-Za-z0-9_]+/g, "e2e"), {
      timeoutMs: 20_000,
    });
    if (res.ok) collect(res.json, pool);
  }
  const out: IdPool = Object.fromEntries(
    Object.entries(pool).map(([k, v]) => [k, [...v].slice(0, 5)]),
  );
  mkdirSync(dirname(IDS_FILE), { recursive: true });
  writeFileSync(IDS_FILE, JSON.stringify(out, null, 1));
  test.info().annotations.push({ type: "prefixes", description: Object.keys(out).join(",") });
  test
    .expect(
      Object.keys(out).length,
      "the seeded world yields public ids (run POST /dev/seed first)",
    )
    .toBeGreaterThan(0);
});
