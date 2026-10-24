/** The console build keeps only the mobile / operator strings console code can reach. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { pruneCatalog, reachableForeign } from "../build/catalog-prune.ts";

const catalog = {
  "console.a": "A",
  "help.b": "B",
  "mobile.tab.goals": "Goals",
  "mobile.tab.home": "Home",
  "mobile.safety.stage.ended": "Ended",
  "mobile.sport.terms.football.mvp": "MVP",
  "mobile.sport.terms.generic.mvp": "MVP",
  "mobile.messages.report": "Report",
  "mobile.messages.report.reason": "Why",
  "ops.app.title": "Ops",
};

test("literal and template references keep their keys; the rest of mobile / ops goes", () => {
  const reach = reachableForeign([
    'page("mobile.tab.goals", <Goals />)',
    "t(`mobile.sport.terms.${sport}.mvp`)",
    't("mobile.messages.report")',
  ]);
  assert.deepEqual(Object.keys(pruneCatalog(catalog, reach)).sort(), [
    "console.a",
    "help.b",
    "mobile.messages.report",
    "mobile.messages.report.reason",
    "mobile.sport.terms.football.mvp",
    "mobile.sport.terms.generic.mvp",
    "mobile.tab.goals",
  ]);
});

test("the console's own keys are never pruned", () => {
  const out = pruneCatalog(catalog, reachableForeign([]));
  assert.deepEqual(Object.keys(out).sort(), ["console.a", "help.b"]);
});
