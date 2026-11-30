import assert from "node:assert/strict";
import { test } from "node:test";
import { formattable } from "../../src/core/structure/docs-apply.function.mjs";
import { buildDocsPlan, entryFor } from "../../src/core/structure/docs-plan.function.mjs";
import { makeMapper } from "../../src/core/structure/docs-rewrite.function.mjs";

/** A small configuration in the shape of docs-homes.config.mjs. */
const cfg = {
  DOCS_ROOT: "docs",
  INTERNAL_ROOT: "apps/docs/src/internal",
  PUBLIC_ROOT: "apps/docs/content/docs",
  REMOVED_AT: "abc1234567",
  INTERNAL_COLLECTIONS: { adr: "decisions", runbooks: "procedures", blueprints: "how-tos" },
  DELETED: ["plans", "history"],
  RESCUES: [
    { from: "docs/plans/maps", to: "packages/cli/config/maps", why: "tool data" },
    {
      from: "docs/plans/standard.md",
      to: "apps/docs/src/internal/adr/standard.md",
      why: "a standard",
    },
  ],
  MERGES: [{ from: "docs/runbooks/old.md", into: "docs/blueprints/new.md", why: "a pointer" }],
};

const tree = [
  "README.md",
  "docs/adr/0001-first.md",
  "docs/runbooks/ci.md",
  "docs/runbooks/old.md",
  "docs/blueprints/new.md",
  "docs/plans/a.md",
  "docs/plans/maps/x.json",
  "docs/plans/standard.md",
  "docs/history/old/notes.md",
];

test("every docs file gets one decision", () => {
  assert.deepEqual(entryFor("docs/adr/0001-first.md", cfg), {
    to: "apps/docs/src/internal/adr/0001-first.md",
  });
  assert.deepEqual(entryFor("docs/plans/a.md", cfg), { delete: true });
  assert.deepEqual(entryFor("docs/history/old/notes.md", cfg), { delete: true });
  assert.deepEqual(entryFor("docs/plans/maps/x.json", cfg), {
    to: "packages/cli/config/maps/x.json",
  });
  assert.deepEqual(entryFor("docs/runbooks/old.md", cfg), { mergeInto: "docs/blueprints/new.md" });
  assert.equal(entryFor("docs/loose.md", cfg), null);
  assert.equal(entryFor("docs/unknown/x.md", cfg), null);
});

test("an unclassified folder stops the planner with the file named", () => {
  assert.throws(
    () => buildDocsPlan({ tracked: [...tree, "docs/sales/deck.md"], cfg }),
    /unclassified \(add its folder to docs-homes\.config\.mjs\): docs\/sales\/deck\.md/,
  );
});

test("the map counts every collection and is stable before, during and after the move", () => {
  const before = buildDocsPlan({ tracked: tree, cfg });
  assert.deepEqual(before.summary, { files: 8, moved: 3, rescued: 2, merged: 1, deleted: 2 });
  assert.equal(before.collections.plans.kind, "deleted");
  assert.equal(before.collections.plans.rescued, 2);
  assert.equal(before.collections.adr.home, "apps/docs/src/internal/adr");
  // half way: adr moved; the committed decision is the record of where it went
  const half = tree
    .filter((f) => f !== "docs/adr/0001-first.md")
    .concat("apps/docs/src/internal/adr/0001-first.md");
  assert.deepEqual(buildDocsPlan({ tracked: half, committed: before, cfg }), before);
  // after: nothing is left under docs/
  const after = ["README.md", "apps/docs/src/internal/adr/0001-first.md"];
  assert.deepEqual(buildDocsPlan({ tracked: after, committed: before, cfg }), before);
});

test("collisions are refused, also by letter case", () => {
  const clash = {
    ...cfg,
    RESCUES: [
      { from: "docs/plans/a.md", to: "apps/docs/src/internal/ADR/0001-first.md", why: "x" },
    ],
  };
  assert.throws(
    () => buildDocsPlan({ tracked: tree, cfg: clash }),
    /two files move to apps\/docs\/src\/internal\/(ADR|adr)\/0001-first\.md/,
  );
});

test("a merge into a file that does not move is refused", () => {
  const bad = { ...cfg, MERGES: [{ from: "docs/runbooks/old.md", into: "README.md", why: "x" }] };
  assert.throws(
    () => buildDocsPlan({ tracked: tree, cfg: bad }),
    /merge target is not a moved file/,
  );
});

test("the mapper: files, merges, deleted documents and folders", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  const { map } = makeMapper(plan);
  assert.equal(map("docs/adr/0001-first.md"), "apps/docs/src/internal/adr/0001-first.md");
  assert.equal(map("docs/runbooks/old.md"), "apps/docs/src/internal/blueprints/new.md");
  assert.equal(map("docs/plans/a.md"), "abc1234567:docs/plans/a.md");
  assert.equal(map("docs/adr"), "apps/docs/src/internal/adr");
  // the merged file does not decide where its folder went
  assert.equal(map("docs/runbooks"), "apps/docs/src/internal/runbooks");
  // a deleted folder is a removed document even though a part of it was rescued
  assert.equal(map("docs/plans"), "abc1234567:docs/plans");
  assert.equal(map("docs/plans/maps"), "packages/cli/config/maps");
  assert.equal(map("docs"), null);
  assert.equal(map("README.md"), undefined);
});

test("the mapper of a pilot moves only the active collection", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  const { map } = makeMapper(plan, new Set(["docs/adr/0001-first.md"]));
  assert.equal(map("docs/adr"), "apps/docs/src/internal/adr");
  assert.equal(map("docs/runbooks/ci.md"), undefined);
  assert.equal(map("docs/runbooks"), null);
});

test("the apply formats what it wrote with the files the pre-commit oxfmt job checks, once each", () => {
  assert.deepEqual(
    formattable([
      "apps/landing/scripts/company-name.test.mjs",
      "packages/domain/src/processors.ts",
      "apps/docs/src/internal/adr/0011-uae-pass.md",
      "apps/docs/src/internal/api/actions.json",
      "packages/domain/src/processors.ts",
      "apps/docs/public/logo.png",
      "Makefile",
    ]),
    [
      "apps/docs/src/internal/adr/0011-uae-pass.md",
      "apps/docs/src/internal/api/actions.json",
      "apps/landing/scripts/company-name.test.mjs",
      "packages/domain/src/processors.ts",
    ],
  );
});
