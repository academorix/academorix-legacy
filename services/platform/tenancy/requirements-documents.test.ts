import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LEGAL_DOCUMENTS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * An in-app acceptance (ACA-2165) records the SHA-256 of the exact text the signer was shown. The
 * hashes live in `@academorix/domain` (LEGAL_DOCUMENTS); this keeps them equal to the approved source
 * files of each version (`docs/legal/v<version>/`: v1.0 as production published it, v1.0.1 with the
 * company's registered name corrected), so an edit of a legal text without a new hash (or a new
 * version) fails here.
 */
const LEGAL = join(__dirname, "../../../docs/legal");
/** The source file's stem per agreement kind (the founding agreement is not in the repository). */
const FILE: Readonly<Record<string, string>> = {
  terms: "terms",
  dpa: "dpa",
  privacy_notice: "privacy",
};

describe("the legal documents an acceptance names", () => {
  it("each hash is the SHA-256 of the approved source file of its version", () => {
    const checked = LEGAL_DOCUMENTS.filter((d) => d.kind !== "founding_agreement");
    expect(checked.length).toBe(12);
    expect([...new Set(checked.map((d) => d.version))].sort()).toEqual(["1.0", "1.0.1"]);
    for (const d of checked) {
      const bytes = readFileSync(
        join(LEGAL, `v${d.version}`, `${FILE[d.kind] ?? d.kind}.${d.locale}.md`),
      );
      expect(
        createHash("sha256").update(bytes).digest("hex"),
        `v${d.version} ${d.kind}.${d.locale}`,
      ).toBe(d.sha256);
    }
  });
});
