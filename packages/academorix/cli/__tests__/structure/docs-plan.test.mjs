import assert from "node:assert/strict";
import { test } from "node:test";
import * as realConfig from "../../src/config/structure/docs-homes.config.mjs";
import { formattable } from "../../src/core/structure/functions/docs-apply.function.mjs";
import { buildDocsPlan, entryFor } from "../../src/core/structure/functions/docs-plan.function.mjs";
import { makeMapper } from "../../src/core/structure/functions/docs-rewrite.function.mjs";

/** A small configuration in the shape of docs-homes.config.mjs. */
const cfg = {
  DOCS_ROOT: "docs",
  INTERNAL_ROOT: "apps/docs/src/internal",
  PUBLIC_ROOT: "apps/docs/content/docs",
  REMOVED_AT: "abc1234567",
  INTERNAL_COLLECTIONS: { adr: "decisions", runbooks: "procedures", blueprints: "how-tos" },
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

test("every docs file gets one decision, the ADRs too: nothing stays at the root", () => {
  assert.deepEqual(entryFor("docs/adr/0001-first.md", cfg), {
    to: "apps/docs/src/internal/adr/0001-first.md",
  });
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

test("an unclassified folder or a loose docs file stops the planner with the file named: nothing stays", () => {
  assert.throws(
    () => buildDocsPlan({ tracked: [...tree, "docs/sales/deck.md"], cfg }),
    /unclassified \(add its folder to docs-homes\.config\.mjs\): docs\/sales\/deck\.md/,
  );
  assert.throws(
    () => buildDocsPlan({ tracked: [...tree, "docs/README.md"], cfg }),
    /unclassified \(add its folder to docs-homes\.config\.mjs\): docs\/README\.md/,
  );
});

test("the map moves the ADRs into the internal collection and records who references each kept file", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  assert.deepEqual(plan.files["docs/adr/0001-first.md"], {
    to: "apps/docs/src/internal/adr/0001-first.md",
  });
  assert.equal(plan.collections.adr.home, "apps/docs/src/internal/adr");
  assert.equal(Object.hasOwn(plan, "stays"), false);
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
  assert.deepEqual(before.summary, { files: 8, moved: 3, rescued: 2, merged: 1, deleted: 2 });
  assert.equal(before.collections.plans.kind, "deleted");
  assert.equal(before.collections.plans.rescued, 2);
  assert.equal(before.collections.runbooks.home, "apps/docs/src/internal/runbooks");
  // half way: one runbook moved; the committed decision is the record of where it went
  const half = tree
    .filter((f) => f !== "docs/runbooks/ci.md")
    .concat("apps/docs/src/internal/runbooks/ci.md");
  assert.deepEqual(buildDocsPlan({ tracked: half, committed: before, cfg }), before);
  // after: nothing is left under docs/
  const after = [
    "README.md",
    "apps/docs/src/internal/adr/0001-first.md",
    "apps/docs/src/internal/runbooks/ci.md",
    "apps/docs/src/internal/blueprints/new.md",
  ];
  assert.deepEqual(buildDocsPlan({ tracked: after, committed: before, cfg }), before);
});

test("a tree an earlier map left with the ADRs at docs/adr plans the same map as the tree before any move", () => {
  const full = buildDocsPlan({ tracked: tree, cfg });
  const earlier = {
    ...full,
    files: Object.fromEntries(
      Object.entries(full.files).filter(([f]) => !f.startsWith("docs/adr/")),
    ),
  };
  const halfway = [
    "README.md",
    "docs/adr/0001-first.md",
    "apps/docs/src/internal/runbooks/ci.md",
    "apps/docs/src/internal/blueprints/new.md",
  ];
  assert.deepEqual(buildDocsPlan({ tracked: halfway, committed: earlier, cfg }), full);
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

test("a merge into an ADR follows the ADR to its new home", () => {
  const into = {
    ...cfg,
    MERGES: [{ from: "docs/runbooks/old.md", into: "docs/adr/0001-first.md", why: "x" }],
  };
  const { map } = makeMapper(buildDocsPlan({ tracked: tree, cfg: into }));
  assert.equal(map("docs/runbooks/old.md"), "apps/docs/src/internal/adr/0001-first.md");
});

test("the mapper: files, merges, deleted documents and folders, the ADRs among them", () => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  const { map } = makeMapper(plan);
  assert.equal(map("docs/adr/0001-first.md"), "apps/docs/src/internal/adr/0001-first.md");
  assert.equal(map("docs/adr"), "apps/docs/src/internal/adr");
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

test("the real configuration: the ADRs are an internal collection, nothing stays, every kept plan file names who references it", () => {
  assert.equal("STAYS" in realConfig, false);
  assert.equal(realConfig.INTERNAL_COLLECTIONS.adr, "the architecture decision records");
  for (const r of realConfig.RESCUES) {
    assert.ok(r.referencedBy.length > 0, `${r.from} has no referencer`);
    assert.ok(
      r.to.startsWith(`${realConfig.INTERNAL_ROOT}/`),
      `${r.from} is kept outside the internal collection`,
    );
  }
});
