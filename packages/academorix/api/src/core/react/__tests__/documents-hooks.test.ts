import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { documentsKeys } from "../documents";

/*
 * ACA-183: the documents reads and the plain writes are generated. A write refreshes "documents"
 * and the roots it refreshed before (a record's state moved: athlete reads, the approvals inbox,
 * the front desk, the family, the audit log, notifications).
 */

const E = endpointSpecs.documents;
const src = readFileSync(new URL("../documents.tsx", import.meta.url), "utf8");

describe("generated documents hooks", () => {
  it("every read sits under the documents root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(6);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("documents");
  });

  it("every write refreshes documents and the roots it refreshed before", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(8);
    for (const w of writes) {
      expect(invalidationKeys(w)).toEqual(
        ["documents", "athlete", "admin", "frontDesk", "family", "audit", "notifications"].map(
          (r) => [r],
        ),
      );
    }
  });

  it("the console's own queue key stays under the documents root", () => {
    expect(documentsKeys.queue("all", true, "")[0]).toBe("documents");
    expect(documentsKeys.queue()[0]).toBe(endpointKey(E.documentQueue, {})[0]);
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    // the one write under useAttachDocumentFile is on the shared useIdempotentWrite (ACA-1813)
    // ACA-3225: opening a child's document, reason first, is a GET taken on a press (useOpenDocument)
    expect(src.match(/useMutation\(/g)?.length).toBe(1);
    expect(src).toContain("export const useOpenDocument");
    expect(src.match(/useIdempotentWrite\(/g)?.length).toBe(1);
    expect(src.match(/useQuery\(/g)).toBeNull();
  });
});
