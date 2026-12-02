import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { academyAdminKeys } from "../academy-admin";

/*
 * ACA-183: the settings reads (sandbox, API keys, custom domains) and their writes are generated.
 * The reads keep the "admin" key root that the console's other writes refresh, and each write
 * refreshes that root again.
 */

const E = endpointSpecs.academyAdmin;
const src = readFileSync(new URL("../academy-admin.tsx", import.meta.url), "utf8");

describe("generated academy-admin hooks", () => {
  it("every read is keyed under the admin root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(5);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("admin");
  });

  it("the key objects are the generated keys, so a hand write that refreshes one reaches the read", () => {
    expect(academyAdminKeys.apiKeys).toEqual(endpointKey(E.apiKeys, {}));
    expect(academyAdminKeys.domains).toEqual(endpointKey(E.customDomains, {}));
    expect(academyAdminKeys.sandbox).toEqual(endpointKey(E.sandbox, {}));
  });

  it("a write refreshes its own resource and the admin root; a data export also the audit log", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(11);
    for (const w of writes.filter((x) => x !== E.copySandboxToLive))
      expect(invalidationKeys(w).map((k) => k[0])).toContain("admin");
    // Copying the sandbox onto the live academy may change anything: every read is refreshed.
    expect(invalidationKeys(E.copySandboxToLive)).toEqual([[]]);
    expect(invalidationKeys(E.athleteDataExport).map((k) => k[0])).toContain("audit");
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src.match(/useQuery\(/g)).toBeNull();
    expect(src.match(/useMutation\(/g)?.length).toBe(1);
  });
});
