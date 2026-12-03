import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { reportKeys } from "../reports";

/*
 * ACA-183: the reports reads and the saved-report writes are generated. A money write refreshes
 * the whole "reports" root (reports-refresh.ts), so every read keeps its place under it.
 */

const E = endpointSpecs.reports;
const src = readFileSync(new URL("../reports.tsx", import.meta.url), "utf8");

describe("generated reports hooks", () => {
  it("every read sits under the reports root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(13);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("reports");
  });

  it("reportKeys.all reaches every read, generated or hand-written", () => {
    const all = reportKeys.all();
    for (const s of Object.values(E).filter((ep) => ep.method === "GET"))
      expect(endpointKey(s, {})[0]).toBe(all[0]);
    for (const key of [reportKeys.digest("sch_1"), reportKeys.analytics("development")])
      expect(key[0]).toBe(all[0]);
  });

  it("the saved-report writes refresh reports and the audit log", () => {
    for (const w of [E.saveReport, E.removeSavedReport, E.saveReportSchedule]) {
      expect(invalidationKeys(w)).toEqual([["reports"], ["audit"]]);
    }
  });

  it("the report export is a generated write over a resource with no read: it refreshes nothing it did not change", () => {
    expect(invalidationKeys(E.exportReport)).toEqual([["reportExports"]]);
    expect(Object.values(E).filter((s) => s.resource === "reportExports")).toEqual([
      E.exportReport,
    ]);
    // the screen adds only the job it follows in the notification centre
    expect(src).toContain("useExportReportMutation({");
    expect(src).not.toContain("api.exportReport");
  });

  it("the hand file keeps only the reads that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    // + the saved report summary: no endpoint registry entry yet (G7 in
    // hand-written-hooks.registry.ts);
    // stale since the structure transplant b7bd9e3c13 merged development's hooks
    expect(src.match(/useQuery\(/g)?.length).toBe(6);
  });
});
