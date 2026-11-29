import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ERASURE_SERVICES } from "../functions/erasure-services";

/*
 * Every service that reports a tenant-erasure receipt is on the list tenancy waits for, and the
 * list names no service that never reports: an academy flips `erasing` -> `erased` only once
 * each listed service has a receipt, and a receipt from an unlisted service is ignored (so its
 * data could still be there when the academy reads "erased").
 */

const servicesDir = fileURLToPath(new URL("../../../../../support/src/module", import.meta.url));
const SKIP = new Set(["node_modules", "encore.gen", ".encore", "scripts"]);
const CALL =
  /(?:handleTenantErasure|reportErasureHandled)\(\s*(?:\([^)]*\)\s*=>\s*[\w.]+\([^)]*\)|[\w.]+)\s*,\s*"([a-z-]+)"/g;

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

describe("ERASURE_SERVICES", () => {
  it("lists exactly the services that report a tenant-erasure receipt", () => {
    const reporting = new Set<string>();
    for (const file of sources(servicesDir)) {
      if (relative(servicesDir, file) === join("lib", "tenant-erasure.ts")) continue;
      for (const m of readFileSync(file, "utf8").matchAll(CALL)) reporting.add(m[1]!);
    }
    expect(reporting.has("community")).toBe(true);
    expect([...reporting].sort()).toEqual([...ERASURE_SERVICES].sort());
  });
});
