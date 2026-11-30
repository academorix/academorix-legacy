/** The console build keeps only the mobile / operator strings console code can reach. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  dropSameAsSource,
  pruneCatalog,
  reachableForeign,
} from "../../src/build/catalog-prune.plugin.ts";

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

test("prose that mentions mobile is no key; a bare-prefix template keeps everything", () => {
  const prose = pruneCatalog(catalog, reachableForeign(["/** Tried to sign in on mobile. */"]));
  assert.equal(
    Object.keys(prose).some((k) => k.startsWith("mobile.")),
    false,
  );
  const all = pruneCatalog(catalog, reachableForeign(["t(`mobile.${key}`)"]));
  assert.equal(Object.keys(all).filter((k) => k.startsWith("mobile.")).length, 7);
});

test("the console's own keys are never pruned", () => {
  const out = pruneCatalog(catalog, reachableForeign([]));
  assert.deepEqual(Object.keys(out).sort(), ["console.a", "help.b"]);
});

test("a translation drops only what is word for word the English text", () => {
  const en = { "a.sms": "SMS", "a.save": "Save", "a.only": "Only in English" };
  const ar = { "a.sms": "SMS", "a.save": "حفظ" };
  assert.deepEqual(dropSameAsSource(ar, en), { "a.save": "حفظ" });
});
