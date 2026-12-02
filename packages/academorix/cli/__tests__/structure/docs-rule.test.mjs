// node --test packages/academorix/cli/__tests__/structure/docs-rule.test.mjs  (pnpm academorix test structure)
// The WB-6 docs-homes rule (src/core/structure/codemods/rules/docs.function.mjs) reads an ADR as a record wherever it
// lives: at docs/adr, and at apps/docs/src/internal/adr since the docs move (ACA-2841).
import assert from "node:assert/strict";
import { test } from "node:test";
import { rewriteText } from "../../src/core/structure/codemods/rules/functions/docs.function.mjs";

test("an ADR at either home keeps its body: only its header lines follow the WB-6 moves", () => {
  const adr = "# 0099 x\n\n- **Standard:** docs/AI.md\n\nThe body names docs/AI.md as it stood.\n";
  const want =
    "# 0099 x\n\n- **Standard:** docs/standards/AI.md\n\nThe body names docs/AI.md as it stood.\n";
  for (const home of ["docs/adr", "apps/docs/src/internal/adr"])
    assert.equal(rewriteText(adr, `${home}/0099-x.md`), want, home);
  assert.equal(rewriteText("See docs/AI.md.", "README.md"), "See docs/standards/AI.md.");
});
