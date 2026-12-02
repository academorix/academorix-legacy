import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * The one-time code field is the shared code field (FS-1): a code typed or pasted with
 * Arabic-Indic or Persian digits is read, not dropped. The reading itself is tested in
 * `@academorix/logic` (`code-cells.test.ts`) and `code-field-model.test.ts`; this pins that the
 * sign-in field goes through them and that no Latin-only filter sits in front of them.
 */
const otp = readFileSync(new URL("../otp-field.tsx", import.meta.url), "utf8");
// The code field moved to `@academorix/web-ui/code-field` (ACA-2653 R2); the console keeps a re-export.
const field = readFileSync(
  new URL(
    "../../../../../../../packages/platform/web-ui/src/core/code-field/code-field.tsx",
    import.meta.url,
  ),
  "utf8",
);
const model = readFileSync(
  new URL(
    "../../../../../../../packages/platform/web-ui/src/core/code-field/code-field-model.ts",
    import.meta.url,
  ),
  "utf8",
);

describe("OtpField digits", () => {
  it("renders a TOTP through the shared CodeField", () => {
    assert.match(otp, /import \{ CodeField \} from "@\/components\/platform\/code-field";/);
    assert.match(otp, /<CodeField/);
  });

  it("the code field reads its cells through the shared digitCells", () => {
    assert.match(model, /import \{ digitCells \} from "@academorix\/logic";/);
    assert.match(model, /return digitCells\(input, length\);/);
    assert.match(field, /onChange=\{\(v\) => onChange\?\.\(normaliseCode\(v, length\)\)\}/);
  });

  it("no Latin-only pattern or hand-made \\D strip sits in front of it", () => {
    for (const source of [otp, field]) {
      assert.doesNotMatch(source, /REGEXP_ONLY_DIGITS/);
      assert.doesNotMatch(source, /replace\(\/\\D\/g/);
    }
  });
});
