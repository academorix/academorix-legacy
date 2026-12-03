// Purpose: the production-selfhost app container is told its region (ACA-3137, interim EU hosting): academorix-up
// passes ACADEMORIX_SELFHOST_REGION="$REGION" (the stack's region) and the backend reads the same name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), "utf8");

test("academorix-up runs the app with the stack's region in ACADEMORIX_SELFHOST_REGION", () => {
  const stack = read("../app-stack.ts");
  assert.match(stack, /export const SELFHOST_REGION_ENV = "ACADEMORIX_SELFHOST_REGION";/);
  // the shell's $REGION (set at the top of academorix-up from the stack's region), quoted
  assert.match(
    stack,
    /docker run -d --name academorix-app [^`]*-e \$\{SELFHOST_REGION_ENV\}="\$REGION" [^`]*"\$REPO:\$TAG"`/,
  );
  assert.match(stack, /`REGION=\$\{region\}`/);
});

test("the backend reads the same variable name", () => {
  const kit = read("../../../../services/platform/service-kit/selfhost-region.ts");
  assert.match(kit, /export const SELFHOST_REGION_ENV = "ACADEMORIX_SELFHOST_REGION";/);
  assert.match(kit, /process\.env\[SELFHOST_REGION_ENV\]/);
});

test("every interim EU region the stack accepts reports an interim place in the backend", async () => {
  // development's region model (config.ts INTERIM_REGIONS: eu-south-1 Milan, eu-west-3 Paris) and the
  // domain's interim entries (INTERIM_REGION_REGISTRY cloudRegion) name the same regions, so a stack in
  // either reports its true place and holds residency.interimEu on (wave h2).
  const { INTERIM_REGIONS, GCC_REGIONS } = await import("../config.ts");
  const domain = read("../../../../packages/academorix/domain/src/core/platform/data-regions.ts");
  const entries = registryRegions(domain, "INTERIM_REGION_REGISTRY");
  assert.deepEqual([...entries].sort(), [...INTERIM_REGIONS].sort());
  assert.deepEqual([...INTERIM_REGIONS], ["eu-south-1", "eu-west-3"]);
  for (const gcc of GCC_REGIONS) assert.ok(!entries.includes(gcc), `${gcc} is no interim place`);
});

test("the staging place (eu-north-1, wave h4) is no region a production stack accepts", async () => {
  // The domain's STAGING_REGION_REGISTRY labels the staging box (test data); production-selfhost can
  // never be synthesised there: parseRegion refuses it with and without -c interimEu=true.
  const { INTERIM_REGIONS, GCC_REGIONS, parseRegion } = await import("../config.ts");
  const domain = read("../../../../packages/academorix/domain/src/core/platform/data-regions.ts");
  const staging = registryRegions(domain, "STAGING_REGION_REGISTRY");
  assert.deepEqual(staging, ["eu-north-1"]);
  for (const r of staging) {
    assert.ok(!(INTERIM_REGIONS as readonly string[]).includes(r), r);
    assert.ok(!(GCC_REGIONS as readonly string[]).includes(r), r);
    assert.throws(() => parseRegion(r), r);
    assert.throws(() => parseRegion(r, true), r);
  }
});

/** The `cloudRegion` values of one `export const <name>` array in data-regions.ts (up to its closing `];`). */
function registryRegions(domain: string, name: string): string[] {
  const start = domain.indexOf(`export const ${name}`);
  assert.ok(start >= 0, name);
  const body = domain.slice(start, domain.indexOf("\n];\n", start));
  return [...body.matchAll(/cloudRegion: "([a-z0-9-]+)"/g)].map((m) => m[1] ?? "");
}
