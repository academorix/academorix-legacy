import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { CONNECTORS } from "./registry";

const locale = (l: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../../../packages/figentra/i18n/locales/${l}.json`, import.meta.url),
      "utf8",
    ),
  );

describe("connector permissions (row 12.8)", () => {
  it("every connectable app says what data it can access; `soon` ones say nothing yet", () => {
    for (const c of CONNECTORS) {
      if (c.soon) assert.equal(c.access, undefined, c.id);
      else assert.ok(c.access && c.access.length > 0, c.id);
    }
  });

  it("every access line is translated in en, ar and ru", () => {
    const keys = CONNECTORS.flatMap((c) => c.access ?? []);
    for (const l of ["en", "ar", "ru"]) {
      const dict = locale(l);
      for (const k of keys) assert.ok(dict[k], `${l}: ${k}`);
    }
  });
});
