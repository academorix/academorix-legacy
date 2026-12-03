import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";

/*
 * ACA-183: the website words, policies and templates, and the website asks (coaches, the 18+
 * declaration, quotes, add-ons, hub domains), are generated. The reads keep the "marketing" and
 * "tenancy" key roots; a write refreshes its resource and those roots.
 */

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated website words and asks hooks", () => {
  it("each read keeps its key root, under its own name", () => {
    for (const resource of ["websiteWords", "websiteAsks"] as const) {
      const E = endpointSpecs[resource];
      const reads = Object.values(E).filter((s) => s.method === "GET");
      const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
      expect(new Set(prefixes).size).toBe(prefixes.length);
      for (const s of reads) expect(["marketing", "tenancy"]).toContain(endpointKey(s, {})[0]);
    }
    expect(endpointKey(endpointSpecs.websiteAsks.academyAddOns, {}).slice(0, 2)).toEqual([
      "tenancy",
      "add-ons",
    ]);
  });

  it("every write refreshes its resource and the roots its reads keep", () => {
    const cases: ReadonlyArray<readonly ["websiteWords" | "websiteAsks", string[][]]> = [
      ["websiteWords", [["websiteWords"], ["marketing"]]],
      ["websiteAsks", [["websiteAsks"], ["marketing"], ["tenancy"]]],
    ];
    for (const [resource, roots] of cases) {
      const writes = Object.values(endpointSpecs[resource]).filter((s) => s.method !== "GET");
      expect(writes.length).toBeGreaterThan(8);
      for (const w of writes) expect(invalidationKeys(w)).toEqual(expect.arrayContaining(roots));
    }
  });

  it("the reads that went idle on a missing id or kind still do", () => {
    const gen = read("../../generated/hooks/website-words.ts");
    expect(gen).toContain("enabled: kind != null");
    expect(gen).toContain("enabled: params != null");
    expect(read("../../generated/hooks/website-asks.ts")).toContain(
      "enabled: organizationId != null",
    );
  });

  it("the hand file keeps the preview wrapper, and the asks file is only re-exports", () => {
    expect(read("../website-words.tsx")).toContain("export function useSiteTemplatePreview");
    expect(read("../website-asks.tsx")).not.toContain("useMutation");
    expect(read("../website-asks.tsx")).not.toContain("useQuery");
  });
});
