import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LEGAL_DOCUMENTS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * An in-app acceptance (ACA-2165) records the SHA-256 of the exact text the signer was shown. The
 * hashes live in `@academorix/domain` (LEGAL_DOCUMENTS), for every version (v1.0, v1.0.1, v1.0.2 and
 * v1.0.3 frozen, v1.0.4 current); this keeps each equal to its version's approved source file, so an edit of a legal text
 * without a new hash (or a new version) fails here.
 */
const LEGAL = join(__dirname, "../../../../../apps/academorix/docs/src/internal/policies/legal");
const FILE = { terms: "terms", dpa: "dpa", privacy_notice: "privacy" } as const;
const fileOf = (kind: string): string | null =>
  kind === "terms" || kind === "dpa" || kind === "privacy_notice" ? FILE[kind] : null;

describe("the legal documents an acceptance names", () => {
  it("each hash is the SHA-256 of its version's approved source file", () => {
    const checked = LEGAL_DOCUMENTS.filter((d) => d.kind !== "founding_agreement");
    expect(checked.length).toBe(30);
    expect([...new Set(checked.map((d) => d.version))]).toEqual([
      "1.0",
      "1.0.1",
      "1.0.2",
      "1.0.3",
      "1.0.4",
    ]);
    for (const d of checked) {
      const file = fileOf(d.kind);
      if (file === null) throw new Error(`no approved source file for ${d.kind}`);
      const bytes = readFileSync(join(LEGAL, `v${d.version}`, `${file}.${d.locale}.md`));
      expect(
        createHash("sha256").update(bytes).digest("hex"),
        `v${d.version} ${d.kind}.${d.locale}`,
      ).toBe(d.sha256);
    }
  });
});
