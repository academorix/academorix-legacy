import assert from "node:assert/strict";
import { test } from "node:test";

import { buildPlayerCard } from "@academorix/domain";

import { cardBackFacts, cardBackRows } from "../card-back-model.ts";

test("the back lists every stat of the front's view model", () => {
  const card = buildPlayerCard({
    sportKey: "football",
    values: {},
    athlete: { firstName: "Sam" },
  });
  const rows = cardBackRows(card);
  assert.ok(Array.isArray(rows));
  if (card.layout === "rating") assert.equal(rows.length, card.stats.length);
  for (const r of rows) assert.equal(typeof r.value, "string");
  assert.ok(Array.isArray(cardBackFacts(card)));
});
