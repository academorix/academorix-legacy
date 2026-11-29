// node tools/scripts/package-families.test.mjs  (pnpm structure:test)
import assert from "node:assert/strict";
import { familyOf, isAcademorixSpecifier, productLiterals } from "./package-families.mjs";

assert.equal(familyOf("packages/iam"), "figentra");
assert.equal(familyOf("packages/figentra/iam"), "figentra");
assert.equal(familyOf("packages/domain"), "academorix");
assert.equal(familyOf("packages/academorix/brand"), "academorix");
assert.equal(familyOf("apps/landing"), null);
assert.equal(isAcademorixSpecifier("@academorix/domain"), true);
assert.equal(isAcademorixSpecifier("@academorix/domain-care"), true);
assert.equal(isAcademorixSpecifier("@academorix/iam"), true);
assert.equal(isAcademorixSpecifier("@academorix/iam-core"), false);
assert.deepEqual(productLiterals(`import x from "@academorix/db"`), []);
assert.deepEqual(productLiterals(`const u = "https://academorix.com"; // Academorix`), [
  "academorix.com",
  "Academorix",
]);
console.log("package-families: ok");
