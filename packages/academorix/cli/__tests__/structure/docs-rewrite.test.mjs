import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  applyDocs,
  pendingMoves,
  staleReferences,
} from "../../src/core/structure/functions/docs-apply.function.mjs";
import { SKIP_PATTERNS } from "../../src/config/structure/docs-homes.config.mjs";
import { buildDocsPlan } from "../../src/core/structure/functions/docs-plan.function.mjs";
import {
  makeMapper,
  rewriteReferences,
  treeOracle,
} from "../../src/core/structure/functions/docs-rewrite.function.mjs";

const cfg = {
  DOCS_ROOT: "docs",
  INTERNAL_ROOT: "apps/docs/src/internal",
  PUBLIC_ROOT: "apps/docs/content/docs",
  REMOVED_AT: "abc1234567",
  INTERNAL_COLLECTIONS: { adr: "decisions", runbooks: "procedures", standards: "rules" },
  DELETED: ["plans", "history"],
  RESCUES: [],
  MERGES: [{ from: "docs/runbooks/old.md", into: "docs/runbooks/ci.md", why: "a pointer" }],
  KEEP_OLD_PATHS: [{ path: "rule.mjs", keep: "live", why: "path classes" }],
  SKIP_PATTERNS: [/(^|\/)CHANGELOG\.md$/],
};

const tree = [
  "README.md",
  "apps/console/AGENTS.md",
  "apps/docs/content/docs/a.mdx",
  "services/x/code.ts",
  "docs/adr/0001-first.md",
  "docs/runbooks/ci.md",
  "docs/runbooks/old.md",
  "docs/standards/ui.md",
  "docs/plans/p.md",
];

const setup = (active) => {
  const plan = buildDocsPlan({ tracked: tree, cfg });
  return { plan, mapper: makeMapper(plan, active), exists: treeOracle(tree) };
};
const run = (text, file, opts = {}) => {
  const { plan, mapper, exists } = setup(opts.active);
  const newFile = opts.newFile ?? plan.files[file]?.to ?? file;
  return rewriteReferences({ text, file, newFile, exists, mapper, keep: opts.keep }).text;
};

test("a repo path moves to its collection; a sentence's full stop stays outside it", () => {
  assert.equal(
    run("Read docs/standards/ui.md. And `docs/adr/` too.", "services/x/code.ts"),
    "Read apps/docs/src/internal/standards/ui.md. And `apps/docs/src/internal/adr/` too.",
  );
});

test("the tail of another path, a URL host path and a word are not repo paths", () => {
  const text =
    "apps/docs/content/docs/a.mdx, ./content/docs/a.mdx, https://example.com/docs/adr/x, my-docs/adr/x";
  assert.equal(run(text, "services/x/code.ts"), text);
});

test("a repository URL's blob path is a repo path", () => {
  assert.equal(
    run("https://github.com/o/r/blob/main/docs/runbooks/ci.md", "README.md"),
    "https://github.com/o/r/blob/main/apps/docs/src/internal/runbooks/ci.md",
  );
});

test("a deleted document becomes <commit>:<path>, once (a second pass changes nothing)", () => {
  const once = run("Plan: docs/plans/p.md", "services/x/code.ts");
  assert.equal(once, "Plan: abc1234567:docs/plans/p.md");
  assert.equal(run(once, "services/x/code.ts"), once);
});

test("a merged file: every reference names the file kept", () => {
  assert.equal(
    run("See docs/runbooks/old.md", "README.md"),
    "See apps/docs/src/internal/runbooks/ci.md",
  );
});

test("a relative link from outside follows the target; a link inside the moved tree stays", () => {
  assert.equal(
    run("[ui](../../docs/standards/ui.md#tokens)", "apps/console/AGENTS.md"),
    "[ui](../docs/src/internal/standards/ui.md#tokens)",
  );
  assert.equal(
    run("[ui](../standards/ui.md) [ci](../runbooks/ci.md)", "docs/adr/0001-first.md"),
    "[ui](../standards/ui.md) [ci](../runbooks/ci.md)",
  );
});

test("a link from a moved file to a file that stays climbs from the new folder", () => {
  assert.equal(
    run("[code](../../services/x/code.ts) and `../../README.md`", "docs/adr/0001-first.md"),
    "[code](../../../../../services/x/code.ts) and `../../../../../README.md`",
  );
});

test("a link to a deleted document keeps its words and names where git keeps it", () => {
  assert.equal(
    run("Brief: [`docs/plans/p.md`](../plans/p.md) here", "docs/adr/0001-first.md"),
    "Brief: `abc1234567:docs/plans/p.md` here",
  );
  assert.equal(
    run("Brief: [the plan](../plans/p.md)", "docs/adr/0001-first.md"),
    "Brief: the plan (`abc1234567:docs/plans/p.md`)",
  );
});

test("a pilot: a moved file's link to a collection that has not moved yet climbs back to it", () => {
  const active = new Set(["docs/adr/0001-first.md"]);
  assert.equal(
    run("[ui](../standards/ui.md)", "docs/adr/0001-first.md", { active }),
    "[ui](../../../../../docs/standards/ui.md)",
  );
  assert.equal(run("docs/standards/ui.md", "README.md", { active }), "docs/standards/ui.md");
});

test("code: a climb read from the repository root, a regular expression and a path built from parts", () => {
  assert.equal(
    run('join(appDir, "../../docs/runbooks/ci.md")', "services/x/code.ts"),
    'join(appDir, "../../apps/docs/src/internal/runbooks/ci.md")',
  );
  assert.equal(
    run("/from docs\\/standards\\/ui\\.md/", "services/x/code.ts"),
    "/from apps\\/docs\\/src\\/internal\\/standards\\/ui\\.md/",
  );
  assert.equal(
    run('join(ROOT, "docs", "runbooks", "ci.md")', "services/x/code.ts"),
    'join(ROOT, "apps", "docs", "src", "internal", "runbooks", "ci.md")',
  );
});

test("keep live: moved paths follow, deleted documents stay as path classes", () => {
  assert.equal(
    run('["docs/plans/", "docs/standards/ui.md"]', "rule.mjs", { keep: "live" }),
    '["docs/plans/", "apps/docs/src/internal/standards/ui.md"]',
  );
});

test("a folder whose files went to different homes is left for a person", () => {
  const { mapper, exists } = setup();
  const r = rewriteReferences({ text: "everything in docs/**", file: "README.md", exists, mapper });
  assert.equal(r.text, "everything in docs/**");
  assert.equal(r.notes.length, 1);
});

/** A git repository holding `files`. */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "docs-move-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@t",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@t",
  };
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", env });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-q", "-m", "fixture");
  return { root, read: (f) => readFileSync(join(root, f), "utf8") };
}

test("apply: a pilot, then the rest; idempotent; stale references added later are fixed", () => {
  const { root, read } = repo({
    "README.md": "Rules: docs/standards/ui.md; decisions in docs/adr/.\n",
    "CHANGELOG.md": "- moved docs/standards/ui.md\n",
    "docs/adr/0001-first.md":
      "# First\n\nSee [ui](../standards/ui.md) and [plan](../plans/p.md).\n",
    "docs/runbooks/ci.md": "# CI\n",
    "docs/runbooks/old.md": "Moved: [ci](ci.md)\n",
    "docs/standards/ui.md": "# UI\n\nUp: [readme](../../README.md)\n",
    "docs/plans/p.md": "# Plan\n",
  });
  const fixups = [
    { file: "README.md", from: "decisions in", to: "decisions (internal) in", note: "x" },
  ];
  try {
    const plan = buildDocsPlan({ tracked: gitFiles(root), cfg });
    const pilot = applyDocs(root, plan, { only: "adr", cfg, fixups });
    assert.equal(pilot.moved, 1);
    assert.equal(
      read("apps/docs/src/internal/adr/0001-first.md"),
      "# First\n\nSee [ui](../../../../../docs/standards/ui.md) and [plan](../../../../../docs/plans/p.md).\n",
    );
    assert.equal(
      read("README.md"),
      "Rules: docs/standards/ui.md; decisions in apps/docs/src/internal/adr/.\n",
    );
    const rest = applyDocs(root, plan, { cfg, fixups });
    assert.equal(rest.moved, 2);
    assert.equal(rest.removed, 2);
    assert.equal(rest.fixups, 1);
    assert.equal(
      read("apps/docs/src/internal/adr/0001-first.md"),
      "# First\n\nSee [ui](../standards/ui.md) and plan (`abc1234567:docs/plans/p.md`).\n",
    );
    assert.equal(
      read("apps/docs/src/internal/standards/ui.md"),
      "# UI\n\nUp: [readme](../../../../../README.md)\n",
    );
    assert.equal(
      read("README.md"),
      "Rules: apps/docs/src/internal/standards/ui.md; decisions (internal) in apps/docs/src/internal/adr/.\n",
    );
    assert.equal(read("CHANGELOG.md"), "- moved docs/standards/ui.md\n");
    assert.ok(existsSync(join(root, "apps/docs/src/internal/README.md")));
    assert.equal(existsSync(join(root, "docs")), false);
    assert.deepEqual(pendingMoves(root, plan), []);
    assert.deepEqual(staleReferences(root, plan, cfg), []);
    // idempotent
    const again = applyDocs(root, plan, { cfg, fixups });
    assert.deepEqual([again.moved, again.removed, again.rewritten, again.fixups], [0, 0, 0, 0]);
    // a branch merged later still names the old path: --check sees it, --apply fixes it
    writeFileSync(join(root, "late.md"), "New: docs/runbooks/ci.md\n");
    execFileSync("git", ["add", "late.md"], { cwd: root });
    assert.deepEqual(staleReferences(root, plan, cfg), ["late.md"]);
    applyDocs(root, plan, { cfg, fixups });
    assert.equal(read("late.md"), "New: apps/docs/src/internal/runbooks/ci.md\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function gitFiles(root) {
  return execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

test("apply: ADRs an earlier map left at docs/adr move with a later one; links and references follow, a shell-pattern fixup is written as it is, and a second run changes nothing", () => {
  // The tree before any move, and the map of an earlier apply that left the ADRs where they were.
  const before = buildDocsPlan({
    tracked: [
      "README.md",
      ".github/previews.yml",
      "docs/adr/0001-first.md",
      "docs/runbooks/ci.md",
      "docs/standards/ui.md",
      "docs/plans/p.md",
    ],
    cfg,
  });
  const earlier = {
    ...before,
    files: Object.fromEntries(
      Object.entries(before.files).filter(([f]) => !f.startsWith("docs/adr/")),
    ),
  };
  // The tree that earlier apply left: the ADR still at docs/adr, its links climbing to the moved files.
  const { root, read } = repo({
    "README.md": "Decisions: docs/adr/0001-first.md\n",
    ".github/previews.yml":
      "if grep -qvE '^(docs/|apps/docs/src/internal/|\\.claude/)|\\.md$' <<<\"$files\"; then x; fi\n",
    "docs/adr/0001-first.md":
      "# First\n\nSee [ui](../../apps/docs/src/internal/standards/ui.md) and [ci](../../apps/docs/src/internal/runbooks/ci.md).\n",
    "apps/docs/src/internal/runbooks/ci.md":
      "# CI\n\nDecision: [first](../../../../../docs/adr/0001-first.md)\n",
    "apps/docs/src/internal/standards/ui.md": "# UI\n",
  });
  const fixups = [
    {
      file: ".github/previews.yml",
      from: "'^(docs/|apps/docs/src/internal/|\\.claude/)|\\.md$'",
      to: "'^(apps/docs/src/internal/|\\.claude/)|\\.md$'",
      note: "a replacement text that holds $'",
    },
  ];
  try {
    const plan = buildDocsPlan({ tracked: gitFiles(root), committed: earlier, cfg });
    assert.deepEqual(plan, before, "the same map as from the tree before any move");
    const done = applyDocs(root, plan, { cfg, fixups });
    assert.deepEqual([done.moved, done.removed, done.fixups], [1, 0, 1]);
    assert.equal(existsSync(join(root, "docs")), false, "no root docs/ folder is left");
    assert.equal(
      read("apps/docs/src/internal/adr/0001-first.md"),
      "# First\n\nSee [ui](../standards/ui.md) and [ci](../runbooks/ci.md).\n",
    );
    assert.equal(
      read("apps/docs/src/internal/runbooks/ci.md"),
      "# CI\n\nDecision: [first](../adr/0001-first.md)\n",
    );
    assert.equal(read("README.md"), "Decisions: apps/docs/src/internal/adr/0001-first.md\n");
    assert.equal(
      read(".github/previews.yml"),
      "if grep -qvE '^(apps/docs/src/internal/|\\.claude/)|\\.md$' <<<\"$files\"; then x; fi\n",
    );
    assert.deepEqual(pendingMoves(root, plan), []);
    assert.deepEqual(staleReferences(root, plan, cfg), []);
    const again = applyDocs(root, plan, { cfg, fixups });
    assert.deepEqual([again.moved, again.removed, again.rewritten, again.fixups], [0, 0, 0, 0]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a relative-looking token that names nothing in the old tree is left alone (a package's export subpaths in a table)", () => {
  const table = "| @academorix/identity | . ./better-auth ./web ./native/live ./server |\n";
  assert.equal(
    run(table, "docs/plans/p.md", { newFile: "apps/docs/src/internal/standards/p.md" }),
    table,
  );
});

test("a bare ./ or ../ (the start of a glob such as ./*) is not a reference", () => {
  const text = "| @academorix/backend-kit | . ./* | and ../ and ./ alone |\n";
  assert.equal(
    run(text, "docs/plans/p.md", { newFile: "apps/docs/src/internal/standards/p.md" }),
    text,
  );
});

test("the replay records are never rewritten: they hold each step's exact text, old paths included", () => {
  const record = "packages/academorix/cli/src/config/structure/codemods/replay/m1-replay.json";
  assert.ok(SKIP_PATTERNS.some((re) => re.test(record)));
  assert.ok(
    !SKIP_PATTERNS.some((re) =>
      re.test("packages/academorix/cli/src/config/structure/layout-rules.config.mjs"),
    ),
  );
});

test("a gitleaks fingerprint pinned to a commit keeps its historical docs path; the comment above it moves", () => {
  const fp = `${"c3".repeat(20)}:docs/standards/ui.md:generic-api-key:12`;
  assert.equal(
    run(`# docs/standards/ui.md\n${fp}\n`, ".gitleaksignore"),
    `# apps/docs/src/internal/standards/ui.md\n${fp}\n`,
  );
});
