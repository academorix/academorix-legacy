import assert from "node:assert/strict";
import { test } from "node:test";
import * as realConfig from "../../src/config/structure/docs-homes.config.mjs";
import { formattable } from "../../src/core/structure/docs-apply.function.mjs";
import { buildDocsPlan, entryFor, staysPut } from "../../src/core/structure/docs-plan.function.mjs";
import { makeMapper } from "../../src/core/structure/docs-rewrite.function.mjs";

/** A small configuration in the shape of docs-homes.config.mjs. */
const cfg = {
  DOCS_ROOT: "docs",
  INTERNAL_ROOT: "apps/docs/src/internal",
  PUBLIC_ROOT: "apps/docs/content/docs",
  REMOVED_AT: "abc1234567",
  INTERNAL_COLLECTIONS: { runbooks: "procedures", blueprints: "how-tos" },
  STAYS: { adr: "decisions cited by path" },
  DELETED: ["plans", "history"],
  RESCUES: [
    {
      from: "docs/plans/maps",
      to: "apps/docs/src/internal/standards/maps",
      why: "tool data",
      referencedBy: ["packages/cli/check.mjs"],
    },
    {
      from: "docs/plans/standard.md",
      to: "apps/docs/src/internal/standards/standard.md",
      why: "a standard",
      referencedBy: ["AGENTS.md"],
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

test("every docs file gets one decision, and the ADRs have none: they stay", () => {
  assert.equal(entryFor("docs/adr/0001-first.md", cfg), null);
  assert.equal(staysPut("docs/adr/0001-first.md", cfg), true);
  assert.equal(staysPut("docs/runbooks/ci.md", cfg), false);
  assert.deepEqual(entryFor("docs/runbooks/ci.md", cfg), {
    to: "apps/docs/src/internal/runbooks/ci.md",
  });
  assert.deepEqual(entryFor("docs/plans/a.md", cfg), { delete: true });
  assert.deepEqual(entryFor("docs/history/old/notes.md", cfg), { delete: true });
  assert.deepEqual(entryFor("docs/plans/maps/x.json", cfg), {
    to: "apps/docs/src/internal/standards/maps/x.json",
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

test("the map leaves the ADRs out, records that they stay and who references each kept file", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  assert.ok(!Object.keys(plan.files).some((f) => f.startsWith("docs/adr/")));
  assert.equal(plan.collections.adr, undefined);
  assert.deepEqual(plan.stays, [{ folder: "docs/adr", why: "decisions cited by path" }]);
  assert.deepEqual(
    plan.rescues.map((r) => [r.from, r.referencedBy]),
    [
      ["docs/plans/maps", ["packages/cli/check.mjs"]],
      ["docs/plans/standard.md", ["AGENTS.md"]],
    ],
  );
});

test("the map counts every collection and is stable before, during and after the move", () => {
  const before = buildDocsPlan({ tracked: tree, cfg });
  assert.deepEqual(before.summary, { files: 7, moved: 2, rescued: 2, merged: 1, deleted: 2 });
  assert.equal(before.collections.plans.kind, "deleted");
  assert.equal(before.collections.plans.rescued, 2);
  assert.equal(before.collections.runbooks.home, "apps/docs/src/internal/runbooks");
  // half way: one runbook moved; the committed decision is the record of where it went
  const half = tree
    .filter((f) => f !== "docs/runbooks/ci.md")
    .concat("apps/docs/src/internal/runbooks/ci.md");
  assert.deepEqual(buildDocsPlan({ tracked: half, committed: before, cfg }), before);
  // after: only the ADRs are left under docs/
  const after = [
    "README.md",
    "docs/adr/0001-first.md",
    "apps/docs/src/internal/runbooks/ci.md",
    "apps/docs/src/internal/blueprints/new.md",
  ];
  assert.deepEqual(buildDocsPlan({ tracked: after, committed: before, cfg }), before);
});

test("collisions are refused, also by letter case", () => {
  const clash = {
    ...cfg,
    RESCUES: [{ from: "docs/plans/a.md", to: "apps/docs/src/internal/RUNBOOKS/ci.md", why: "x" }],
  };
  assert.throws(
    () => buildDocsPlan({ tracked: tree, cfg: clash }),
    /two files move to apps\/docs\/src\/internal\/(RUNBOOKS|runbooks)\/ci\.md/,
  );
});

test("a merge into a file that does not move is refused", () => {
  const bad = { ...cfg, MERGES: [{ from: "docs/runbooks/old.md", into: "README.md", why: "x" }] };
  assert.throws(
    () => buildDocsPlan({ tracked: tree, cfg: bad }),
    /merge target is not a moved file/,
  );
});

test("a merge into an ADR is refused: the ADRs do not move", () => {
  const bad = {
    ...cfg,
    MERGES: [{ from: "docs/runbooks/old.md", into: "docs/adr/0001-first.md", why: "x" }],
  };
  assert.throws(
    () => buildDocsPlan({ tracked: tree, cfg: bad }),
    /merge target is not a moved file/,
  );
});

test("the mapper: files, merges, deleted documents and folders; an ADR maps to nothing", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  const { map } = makeMapper(plan);
  assert.equal(map("docs/adr/0001-first.md"), undefined);
  assert.equal(map("docs/adr"), undefined);
  assert.equal(map("docs/runbooks/ci.md"), "apps/docs/src/internal/runbooks/ci.md");
  assert.equal(map("docs/runbooks/old.md"), "apps/docs/src/internal/blueprints/new.md");
  assert.equal(map("docs/plans/a.md"), "abc1234567:docs/plans/a.md");
  // the merged file does not decide where its folder went
  assert.equal(map("docs/runbooks"), "apps/docs/src/internal/runbooks");
  // a deleted folder is a removed document even though a part of it was kept
  assert.equal(map("docs/plans"), "abc1234567:docs/plans");
  assert.equal(map("docs/plans/maps"), "apps/docs/src/internal/standards/maps");
  assert.equal(map("docs"), null);
  assert.equal(map("README.md"), undefined);
});

test("the mapper of a pilot moves only the active collection", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  const { map } = makeMapper(plan, new Set(["docs/runbooks/ci.md"]));
  assert.equal(map("docs/runbooks"), "apps/docs/src/internal/runbooks");
  assert.equal(map("docs/blueprints/new.md"), undefined);
  assert.equal(map("docs/blueprints"), null);
});

test("the apply formats what it wrote with the files the pre-commit oxfmt job checks, once each", () => {
  assert.deepEqual(
    formattable([
      "apps/landing/scripts/company-name.test.mjs",
      "packages/domain/src/processors.ts",
      "apps/docs/src/internal/runbooks/ci.md",
      "apps/docs/src/internal/api/actions.json",
      "packages/domain/src/processors.ts",
      "apps/docs/public/logo.png",
      "Makefile",
    ]),
    [
      "apps/docs/src/internal/api/actions.json",
      "apps/docs/src/internal/runbooks/ci.md",
      "apps/landing/scripts/company-name.test.mjs",
      "packages/domain/src/processors.ts",
    ],
  );
});

test("the real configuration: the ADRs stay, every kept plan file names who references it", () => {
  assert.deepEqual(Object.keys(realConfig.STAYS), ["adr"]);
  assert.equal(Object.hasOwn(realConfig.INTERNAL_COLLECTIONS, "adr"), false);
  for (const r of realConfig.RESCUES) {
    assert.ok(r.referencedBy.length > 0, `${r.from} has no referencer`);
    assert.ok(
      r.to.startsWith(`${realConfig.INTERNAL_ROOT}/`),
      `${r.from} is kept outside the internal collection`,
    );
  }
});
