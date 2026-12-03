// node --test packages/academorix/cli/__tests__/structure/stale-paths.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { test } from "node:test";
import { shimPaths } from "../../src/config/tools-map.config.mjs";
import {
  HISTORY_MENTIONS,
  PATH_REGISTRIES,
  isFrozenText,
  isHistoryMention,
  movedPaths,
  repairStaleReferences,
  shimFindings,
  stalePathFindings,
} from "../../src/core/structure/functions/stale-paths.function.mjs";

const PATHMAP =
  "packages/academorix/cli/src/config/structure/codemods/move-plans/window-b-pathmap.json";

/** A reader over a map of path -> text; files without text read as empty. */
const reader = (texts) => (p) => texts[p] ?? "";
const pathmap = (units, files = {}) => JSON.stringify({ units, files });

test("moved paths: the window path map, the tools plan, the services plan and the owner moves", () => {
  const moves = movedPaths({
    read: reader({
      [PATHMAP]: pathmap(
        [
          { from: "ci/scripts", to: "tools/ci" },
          { from: "tests", to: "apps/e2e" },
          { from: "REMAINING-TASKS.md", to: "docs/history/REMAINING-TASKS.md" },
        ],
        { "apps/web/a.ts": "apps/landing/a.ts" },
      ),
      ".generated/structure/tools.json": JSON.stringify({
        files: {
          "tools/scripts/x.mjs": { to: "packages/academorix/cli/src/scripts/x.script.mjs" },
        },
      }),
      ".generated/structure/services.json": JSON.stringify({
        services: [
          { service: "academy/people", moves: [["api.ts", "src/modules/people/actions/api.ts"]] },
        ],
      }),
    }),
  });
  assert.equal(moves.get("ci/scripts").to, "tools/ci");
  assert.equal(moves.get("apps/web/a.ts").source, "window path map");
  assert.equal(moves.get("REMAINING-TASKS.md").to, "docs/history/REMAINING-TASKS.md");
  assert.equal(moves.get("tools/scripts/x.mjs").source, "tools plan");
  assert.equal(
    moves.get("services/academy/people/api.ts").to,
    "services/academy/people/src/modules/people/actions/api.ts",
  );
  assert.equal(moves.get("apps/edge").to, "workers/platform/edge"); // an owner move, trusted
  assert.ok(!moves.has("tests"), "a single word of a derived map is not a path");
});

test("moved paths: the product map gives the place of an app or service not yet at <layer>/<product>/<unit>", () => {
  const moves = movedPaths({
    read: reader({}),
    productOf: new Map([
      ["apps/console", "academorix"],
      ["apps/e2e", "platform"],
      ["services/academy/people", "academorix"],
      ["services/care/safety", "care"],
      ["packages/figentra/db", "platform"],
      ["packages/academorix/brand", "platform"],
      ["services/lib", "platform"],
    ]),
  });
  assert.equal(moves.get("apps/console").to, "apps/academorix/console");
  assert.equal(moves.get("services/academy/people").to, "services/academorix/people");
  assert.equal(moves.get("packages/academorix/brand").to, "packages/platform/brand");
  assert.ok(!moves.has("apps/e2e"));
  assert.ok(!moves.has("services/care/safety"));
  assert.ok(!moves.has("packages/figentra/db"));
  assert.ok(!moves.has("services/lib"));
});

const find = (files, texts, productOf) =>
  stalePathFindings({ files, read: reader(texts), productOf });

test("stale-path: a file that names a moved path, by folder prefix, with the line of its first mention", () => {
  const files = ["README.md", "docs/guide.md", "tools/ci/run.mjs"];
  const f = find(files, {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]),
    "README.md": "# Title\n\nSee `ci/scripts/run.mjs` and ci/scripts/other.mjs.\n",
    "docs/guide.md": "nothing here\n",
  });
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, "stale-path");
  assert.equal(f[0].path, "README.md");
  assert.match(
    f[0].message,
    /^line 3 \(2 mentions\): `ci\/scripts` moved to `tools\/ci` \(window path map\)$/,
  );
});

test("stale-path: a fragment after a placeholder or an absolute path is not repo-relative; a workspace expansion is", () => {
  const files = ["README.md"];
  const f = find(files, {
    [PATHMAP]: pathmap([{ from: "tests/e2e", to: "apps/e2e" }]),
    "README.md":
      '- `<member>/tests/e2e/` and /srv/tests/e2e and "/tests/e2e" are not ours.\nrun: cd ${{ github.workspace }}/tests/e2e\n',
  });
  assert.equal(f.length, 1);
  assert.match(f[0].message, /^line 2:/);
});

test("stale-path: a moved folder that is one plain word is a path only with a path below it or as a glob", () => {
  const files = ["README.md", "src/a.test.ts", "apps/academorix/docs/src/internal/standards/ui.md"];
  const texts = {
    "README.md":
      "Answer from the docs. Read docs/standards/ui.md; no root docs/ folder is left.\npaths: [docs/**]\n",
    "src/a.test.ts": "const key = `${mine}/docs/${id}`;\n",
  };
  assert.deepEqual(
    find(files, texts).map((x) => [x.path, x.message.replace(/ \(owner move.*$/, "")]),
    [["README.md", "line 1 (2 mentions): `docs` moved to `apps/academorix/docs/src/internal`"]],
  );
  assert.deepEqual(repairStaleReferences({ files, read: reader(texts) }), [
    {
      path: "README.md",
      text: "Answer from the docs. Read apps/academorix/docs/src/internal/standards/ui.md; no root docs/ folder is left.\npaths: [apps/academorix/docs/src/internal/**]\n",
    },
  ]);
});

test("stale-path: installed skills and retired specs are not read", () => {
  const files = [
    ".agents/skills/pnpm/SKILL.md",
    ".agents/specs/.retired/009/design.md",
    ".agents/ROLES.md",
  ];
  const f = find(files, {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]),
    ".agents/skills/pnpm/SKILL.md": "ci/scripts",
    ".agents/specs/.retired/009/design.md": "ci/scripts",
    ".agents/ROLES.md": "ci/scripts",
  });
  assert.deepEqual(
    f.map((x) => x.path),
    [".agents/ROLES.md"],
  );
});

test("stale-path: a path that still exists, a longer name and a relative path are not references", () => {
  const files = ["ci/scripts/a.mjs", "README.md"];
  assert.deepEqual(
    find(files, {
      [PATHMAP]: pathmap([
        { from: "ci/scripts", to: "tools/ci" },
        { from: "apps/edge", to: "workers/platform/edge" },
      ]),
      "README.md":
        "ci/scripts/a.mjs is still here; apps/edge-cache and ../apps/edge/src are other things; https://x.test/apps/edge.\n",
    }),
    [],
  );
});

test("stale-path: a reference pinned to a commit is a citation", () => {
  const files = ["docs/history/audit.md"];
  const texts = {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]),
    "docs/history/audit.md":
      "Read cbc6fc6270:ci/scripts/run.mjs at the old pin.\nBut ci/scripts/run.mjs is stale.\n",
  };
  const f = find(files, texts);
  assert.equal(f.length, 1);
  assert.match(f[0].message, /^line 2:/);
});

test("stale-path: the registries, the structure toolbox, binary files and a text with a null byte are never read", () => {
  const files = [
    PATHMAP,
    ".generated/structure/tools.json",
    "packages/academorix/cli/__tests__/structure/some.test.mjs",
    "apps/academorix/console/public/logo.png",
    "apps/academorix/console/public/blob.dat",
    "apps/academorix/console/src/a.ts",
  ];
  const f = find(files, {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]),
    ".generated/structure/tools.json": "ci/scripts",
    "packages/academorix/cli/__tests__/structure/some.test.mjs": "ci/scripts",
    "apps/academorix/console/public/logo.png": "ci/scripts",
    "apps/academorix/console/public/blob.dat": "ci/scripts\0",
    "apps/academorix/console/src/a.ts": "// ci/scripts\n",
  });
  assert.deepEqual(
    f.map((x) => x.path),
    ["apps/academorix/console/src/a.ts"],
  );
  assert.ok(PATH_REGISTRIES.includes(PATHMAP));
});

test("stale-path: an owner move is found once its old folder is gone, and the product map names the place", () => {
  const texts = { "AGENTS.md": "Read docs/standards/ui.md and apps/console/src/main.tsx.\n" };
  const withDocs = find(["AGENTS.md", "docs/standards/ui.md", "apps/console/src/main.tsx"], texts);
  assert.deepEqual(withDocs, []);
  const moved = find(
    ["AGENTS.md", "apps/academorix/console/src/main.tsx"],
    texts,
    new Map([["apps/console", "academorix"]]),
  );
  assert.deepEqual(
    moved.map((x) => x.message.replace(/^line \d+: /, "")),
    [
      "`docs` moved to `apps/academorix/docs/src/internal` (owner move (owner rule (a): no root docs/; the internal documents live in the docs app))",
      "`apps/console` moved to `apps/academorix/console` (product map)",
    ],
  );
});

test("stale-path: a frozen text (an ADR, a policy or a legal version, a migration) is never read, wherever it sits", () => {
  const frozen = [
    "apps/academorix/docs/src/internal/adr/0014-tenant-hint.md",
    "apps/academorix/docs/src/internal/policies/dpia-stylised-avatars.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md",
    "services/academorix/people/src/database/migrations/12_people.up.sql",
    "apps/academorix/cms/migrations/rename-field/index.ts",
  ];
  const live = [
    "apps/academorix/docs/src/internal/runbooks/deploy.md",
    "apps/academorix/docs/src/internal/standards/adr-guide.md",
    "packages/academorix/cli/src/core/scripts/gen/policies-index.script.mjs",
  ];
  for (const f of frozen) assert.ok(isFrozenText(f), f);
  for (const f of live) assert.ok(!isFrozenText(f), f);
  const texts = { [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]) };
  for (const f of [...frozen, ...live]) texts[f] = "Run ci/scripts/run.mjs first.\n";
  assert.deepEqual(
    find([...frozen, ...live], texts).map((x) => x.path),
    live,
  );
});

test("repair: the live references follow their move, a frozen text and a registry stay as written", () => {
  const files = [
    "apps/academorix/docs/src/internal/runbooks/deploy.md",
    "apps/academorix/docs/src/internal/adr/0001-layout.md",
    "apps/academorix/docs/src/internal/policies/legal/v9.9/CHANGES.md",
    "services/academorix/people/src/database/migrations/3_a.up.sql",
    "tools/ci/run.mjs",
    PATHMAP,
  ];
  const texts = {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]),
    "apps/academorix/docs/src/internal/runbooks/deploy.md":
      "Run `ci/scripts/run.mjs`, then ci/scripts.\n",
    "apps/academorix/docs/src/internal/adr/0001-layout.md": "We keep ci/scripts/run.mjs.\n",
    "apps/academorix/docs/src/internal/policies/legal/v9.9/CHANGES.md": "ci/scripts/run.mjs\n",
    "services/academorix/people/src/database/migrations/3_a.up.sql": "-- ci/scripts/run.mjs\n",
  };
  assert.deepEqual(repairStaleReferences({ files, read: reader(texts) }), [
    {
      path: "apps/academorix/docs/src/internal/runbooks/deploy.md",
      text: "Run `tools/ci/run.mjs`, then tools/ci.\n",
    },
  ]);
});

test("repair: the longest moved prefix wins, a deleted document is cited at its commit, a merged one follows its home", () => {
  const files = [
    "README.md",
    "apps/academorix/docs/src/internal/runbooks/mobile-release.md",
    "tools/ci/a.mjs",
  ];
  const texts = {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }], {
      "ci/scripts/old.mjs": "tools/ci/a.mjs",
    }),
    ".generated/structure/docs.json": JSON.stringify({
      removedAt: "cbc6fc6270",
      files: {
        "docs/runbooks/mobile-release.md": {
          to: "apps/academorix/docs/src/internal/runbooks/mobile-release.md",
        },
        "docs/history/MOBILE-RELEASE.md": { mergeInto: "docs/runbooks/mobile-release.md" },
        "docs/plans/kyc.md": { delete: true },
      },
    }),
    "README.md": "See ci/scripts/old.mjs, docs/history/MOBILE-RELEASE.md and docs/plans/kyc.md.\n",
  };
  assert.deepEqual(repairStaleReferences({ files, read: reader(texts) }), [
    {
      path: "README.md",
      text: "See tools/ci/a.mjs, apps/academorix/docs/src/internal/runbooks/mobile-release.md and cbc6fc6270:docs/plans/kyc.md.\n",
    },
  ]);
});

test("repair: a ./ path is read from its file's folder, a brace fragment is no path, and a move with no home in the tree is left", () => {
  const files = [
    "README.md",
    "apps/academorix/landing/src/content/index.ts",
    "apps/academorix/landing/src/content/docs/land.ts",
    "apps/academorix/docs/src/internal/runbooks/a.md",
  ];
  const texts = {
    "README.md": "Run ./docs/runbooks/a.md, not docs/runbooks/gone.md.\n",
    "apps/academorix/landing/src/content/index.ts":
      'export * from "./docs/land";\n// content/{local.ts,docs/*}\n',
  };
  assert.deepEqual(repairStaleReferences({ files, read: reader(texts) }), [
    {
      path: "README.md",
      text: "Run ./apps/academorix/docs/src/internal/runbooks/a.md, not docs/runbooks/gone.md.\n",
    },
  ]);
  assert.deepEqual(
    find(files, texts).map((x) => x.path),
    ["README.md"],
  );
});

test("stale-path: below the old root docs/, only a path the docs plan knew is read; a collection is a folder", () => {
  const files = [
    "README.md",
    "apps/academorix/docs/src/internal/runbooks/a.md",
    "apps/academorix/landing/src/content/docs/land/ai.ts",
  ];
  const texts = {
    ".generated/structure/docs.json": JSON.stringify({
      removedAt: "cbc6fc6270",
      collections: {
        runbooks: { kind: "internal", home: "apps/academorix/docs/src/internal/runbooks" },
        plans: { kind: "deleted", home: null },
      },
      files: {
        "docs/runbooks/a.md": { to: "apps/academorix/docs/src/internal/runbooks/a.md" },
        "docs/plans/p.md": { delete: true },
      },
    }),
    "README.md":
      "See docs/runbooks/, docs/plans/ and docs/land/ai.ts (the landing's own docs folder).\n",
  };
  assert.deepEqual(
    find(files, texts).map((x) => x.message.replace(/ \(.*$/, "")),
    [
      "line 1: `docs/runbooks` moved to `apps/academorix/docs/src/internal/runbooks`",
      "line 1: `docs/plans` moved to `cbc6fc6270:docs/plans`",
    ],
  );
});

test("moved paths: a folder whose files a plan moved into one folder moved with them; two targets make no folder move", () => {
  const moves = movedPaths({
    read: reader({
      ".generated/structure/apps.json": JSON.stringify({
        apps: {
          mobile: {
            moves: [
              { from: "app/_layout.tsx", to: "src/app/_layout.tsx" },
              { from: "app/index.tsx", to: "src/app/index.tsx" },
              { from: "lib/a.ts", to: "src/functions/a.function.ts" },
              { from: "lib/b.ts", to: "src/stores/b.store.ts" },
            ],
          },
        },
      }),
    }),
  });
  assert.equal(moves.get("apps/mobile/app").to, "apps/mobile/src/app");
  assert.equal(moves.get("apps/mobile/app").source, "folder of a plan");
  assert.ok(!moves.has("apps/mobile/lib"));
});

test("repair: a placement into a folder of its own is followed for the paths below the old folder that are gone", () => {
  const products = "packages/academorix/cli/src/config/structure/apps-products.json";
  const files = [
    "README.md",
    "apps/oversight/oversight/src/functions/backend.ts",
    "apps/oversight/oversight/package.json",
  ];
  const texts = {
    [products]: JSON.stringify({
      placements: [{ from: "apps/oversight", to: "apps/oversight/oversight" }],
    }),
    "README.md":
      "Only apps/oversight/src/functions/backend.ts imports it; apps/oversight/src/gone.ts is gone.\n",
  };
  assert.deepEqual(
    find(files, texts).map((x) => x.message),
    [
      "line 1: `apps/oversight` moved to `apps/oversight/oversight` (apps products plan (into a folder of its own))",
    ],
  );
  assert.deepEqual(repairStaleReferences({ files, read: reader(texts) }), [
    {
      path: "README.md",
      text: "Only apps/oversight/oversight/src/functions/backend.ts imports it; apps/oversight/src/gone.ts is gone.\n",
    },
  ]);
});

test("stale-path: an old path a file names on purpose (HISTORY_MENTIONS) is neither reported nor repaired there", () => {
  const files = [
    ".gitleaks.toml",
    "README.md",
    "apps/e2e/run.mjs",
    "tools/ci/gitleaks-allowlist.test.mjs",
  ];
  const texts = {
    [PATHMAP]: pathmap([
      { from: "ci/scripts", to: "tools/ci" },
      { from: "tests/e2e", to: "apps/e2e" },
    ]),
    ".gitleaks.toml":
      "# before Window B it sat at ci/scripts/gitleaks-allowlist.test.mjs\n# and tests/e2e/run.mjs is stale\n",
    "README.md": "See ci/scripts/gitleaks-allowlist.test.mjs.\n",
  };
  assert.deepEqual(
    find(files, texts).map((x) => [x.path, x.message.replace(/ \(window path map\)$/, "")]),
    [
      [".gitleaks.toml", "line 2: `tests/e2e` moved to `apps/e2e`"],
      ["README.md", "line 1: `ci/scripts` moved to `tools/ci`"],
    ],
  );
  const repaired = repairStaleReferences({ files, read: reader(texts) });
  assert.deepEqual(
    repaired.map((r) => r.path),
    [".gitleaks.toml", "README.md"],
  );
  assert.match(repaired[0].text, /ci\/scripts\/gitleaks-allowlist\.test\.mjs/);
  assert.doesNotMatch(repaired[0].text, /tests\/e2e/);
  assert.equal(repaired[1].text, "See tools/ci/gitleaks-allowlist.test.mjs.\n");
});

test("history mentions: only the listed file and that path (or a path below it) are exempt", () => {
  assert.equal(isHistoryMention(".gitleaks.toml", "ci/scripts"), true);
  assert.equal(isHistoryMention(".gitleaks.toml", "ci/scripts/x.mjs"), true);
  assert.equal(isHistoryMention(".gitleaks.toml", "ci/scriptsx"), false);
  assert.equal(isHistoryMention("README.md", "ci/scripts"), false);
  assert.equal(isHistoryMention(".github/workflows/release.yml", "tests/e2e"), true);
  for (const m of HISTORY_MENTIONS) {
    assert.ok(m.file && m.from && m.why, `${m.file}: file, from and why`);
  }
});

test("stale-path: no reader, no scan", () => {
  assert.deepEqual(stalePathFindings({ files: ["a.md"], read: null }), []);
});

test("shim: a tracked file at a listed shim path, or one that says it is a temporary shim", () => {
  const files = [
    "tools/scripts/full-checks.sh",
    "scripts/old.sh",
    "scripts/new.sh",
    "scripts/mention.sh",
    "apps/academorix/console/src/a.ts",
  ];
  const f = shimFindings({
    files,
    paths: ["tools/scripts/full-checks.sh", "tools/box/academorix-deploy"],
    read: reader({
      "scripts/old.sh":
        "#!/bin/sh\n# Temporary shim: forwards to the CLI until the box cutover.\nexec x\n",
      "scripts/new.sh": "#!/bin/sh\n# temporary shims are listed in the config\nexec x\n",
      "scripts/mention.sh": "#!/bin/sh\n# Purpose: a gate: no temporary shim is left\nexec x\n",
      "apps/academorix/console/src/a.ts": "// ordinary file\n",
    }),
  });
  assert.deepEqual(
    f.map((x) => x.path),
    ["tools/scripts/full-checks.sh", "scripts/old.sh"],
  );
  assert.ok(f.every((x) => x.rule === "shim"));
});

test("shim: the real list names the six shims of the 29 Nov ruling, and none is tracked", () => {
  assert.equal(shimPaths.length, 6);
  assert.deepEqual(shimFindings({ files: ["README.md"] }), []);
  assert.deepEqual(
    shimFindings({ files: [...shimPaths] }).map((x) => x.path),
    [...shimPaths],
  );
});
