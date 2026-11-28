import assert from "node:assert/strict";
import { test } from "node:test";

import { scopeLineWords } from "./scope-line-model.ts";

/* ACA-2645: "Editing <academy> · all branches", in the academy's own level words. */

test("at All: the academy's word for all its branches, mid-sentence", () => {
  const w = scopeLineWords({
    academy: "Elite",
    node: null,
    allBranches: "All campuses",
    locale: "en",
  });
  assert.deepEqual(w, { academy: "Elite", where: null, all: "all campuses" });
});

test("at a node: its name and the academy's level word", () => {
  const w = scopeLineWords({
    academy: "Elite",
    node: { name: "Marina", level: "Campus" },
    allBranches: "All campuses",
    locale: "en",
  });
  assert.deepEqual(w.where, { name: "Marina", level: "campus" });
});

test("a script without case keeps its words as they are", () => {
  const w = scopeLineWords({
    academy: "النخبة",
    node: null,
    allBranches: "كل الفروع",
    locale: "ar",
  });
  assert.equal(w.all, "كل الفروع");
});
