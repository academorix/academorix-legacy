import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const dir = new URL("../../../../../../packages/figentra/i18n/assets/lang/", import.meta.url);

describe("membership plan copy", () => {
  for (const l of ["en", "ar", "ru"]) {
    it(`${l}: no page sends people to a plan editor that does not exist`, () => {
      const c = JSON.parse(readFileSync(new URL(`${l}.json`, dir), "utf8")) as Record<
        string,
        string
      >;
      assert.ok(!c["console.finance.memberships.description"]?.includes("{settings}"));
      assert.equal(c["console.finance.memberships.descriptionSettings"], undefined);
      assert.equal(c["console.commerce.settings.memberships.catalogue.open"], undefined);
    });
  }
});
