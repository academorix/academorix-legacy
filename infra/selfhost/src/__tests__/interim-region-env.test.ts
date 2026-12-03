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
  // development's region model (config.ts INTERIM_REGIONS: eu-south-1) and the domain's SIGNED interim
  // entries (INTERIM_REGION_REGISTRY cloudRegion with `signed: true`) name the same regions, so a stack
  // there reports its true place and holds residency.interimEu on (wave h2). ACA-3982 waves r6, r7: every
  // unsigned domain entry (eu-west-3) is in the gate this stack refuses (UNSIGNED_REGIONS, which also
  // holds me-south-1, no interim entry).
  const { INTERIM_REGIONS, GCC_REGIONS, UNSIGNED_REGIONS } = await import("../config.ts");
  const domain = read("../../../../packages/academorix/domain/src/core/platform/data-regions.ts");
  const signed = registryRegions(domain, "INTERIM_REGION_REGISTRY", true);
  const unsigned = registryRegions(domain, "INTERIM_REGION_REGISTRY", false);
  assert.deepEqual([...signed].sort(), [...INTERIM_REGIONS].sort());
  assert.deepEqual([...INTERIM_REGIONS], ["eu-south-1"]);
  assert.deepEqual([...unsigned], ["eu-west-3"]);
  for (const r of unsigned)
    assert.ok(UNSIGNED_REGIONS.includes(r), `${r} is in the unsigned-region gate`);
  for (const gcc of GCC_REGIONS) {
    assert.ok(!signed.includes(gcc), `${gcc} is no interim place`);
    assert.ok(!unsigned.includes(gcc), `${gcc} is no interim place`);
  }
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

/**
 * The `cloudRegion` values of one `export const <name>` array in data-regions.ts (up to its closing
 * `];`); with `signed`, only the entries whose `signed:` is that value (ACA-3982 wave r6).
 */
function registryRegions(domain: string, name: string, signed?: boolean): string[] {
  const start = domain.indexOf(`export const ${name}`);
  assert.ok(start >= 0, name);
  const body = domain.slice(start, domain.indexOf("\n];\n", start));
  // One chunk per top-level entry (`  {` at two spaces of indent).
  const entries = body.split(/\n {2}\{\n/).slice(1);
  return entries
    .filter((e) => signed === undefined || new RegExp(`\n {4}signed: ${signed},`).test(e))
    .flatMap((e) => [...e.matchAll(/cloudRegion: "([a-z0-9-]+)"/g)].map((m) => m[1] ?? ""));
}
