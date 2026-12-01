import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatRegion } from "../format-region";

describe("formatRegion", () => {
  it("an English UI takes the region of the browser's first English entry", () => {
    assert.equal(formatRegion("en", ["en-GB", "en-US"]), "GB");
    assert.equal(formatRegion("en", ["fr-FR", "en-au"]), "AU");
    assert.equal(formatRegion("en", ["en_GB"]), "GB");
  });

  it("no English entry with a region leaves the language's own default", () => {
    assert.equal(formatRegion("en", ["en"]), null);
    assert.equal(formatRegion("en", ["fr-FR", "de-DE"]), null);
    assert.equal(formatRegion("en", []), null);
  });

  it("other languages keep their tag (a region could change their calendar)", () => {
    assert.equal(formatRegion("ar", ["ar-SA", "en-GB"]), null);
    assert.equal(formatRegion("ru", ["ru-RU"]), null);
  });

  it("a UI tag that already names a region keeps it", () => {
    assert.equal(formatRegion("en-XA", ["en-GB"]), null);
  });
});
