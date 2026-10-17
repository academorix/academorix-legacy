import assert from "node:assert/strict";
import { test } from "node:test";

import { matchesAcademy } from "./filter.ts";

const academy = { name: "Étoile Academy", slug: "etoile-fc" };

test("an empty search matches every academy", () => {
  assert.equal(matchesAcademy("  ", academy), true);
});

test("matches name or address, ignoring case and accents", () => {
  assert.equal(matchesAcademy("etoile", academy), true);
  assert.equal(matchesAcademy("FC", academy), true);
  assert.equal(matchesAcademy("kouta", academy), false);
});
