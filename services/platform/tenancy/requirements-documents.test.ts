import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LEGAL_DOCUMENTS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * An in-app acceptance (ACA-2165) records the SHA-256 of the exact text the signer was shown. The
 * hashes live in `@academorix/domain` (LEGAL_DOCUMENTS); this keeps them equal to the approved source
 * files, so an edit of a legal text without a new hash (or a new version) fails here.
 */
const LEGAL = join(__dirname, "../../../docs/legal/v1.0");
const FILE = { terms: "terms", dpa: "dpa", privacy_notice: "privacy" } as const;

describe("the legal documents an acceptance names", () => {
  it("each hash is the SHA-256 of the approved source file", () => {
    const checked = LEGAL_DOCUMENTS.filter((d) => d.kind !== "founding_agreement");
    expect(checked.length).toBe(6);
    for (const d of checked) {
      const bytes = readFileSync(
        join(LEGAL, `${FILE[d.kind as keyof typeof FILE]}.${d.locale}.md`),
      );
      expect(createHash("sha256").update(bytes).digest("hex"), `${d.kind}.${d.locale}`).toBe(
        d.sha256,
      );
    }
  });
});
