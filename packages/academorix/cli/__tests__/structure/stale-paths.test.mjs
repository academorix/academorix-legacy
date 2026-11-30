// node --test packages/academorix/cli/__tests__/structure/stale-paths.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { test } from "node:test";
import { shimPaths } from "../../src/config/tools-map.config.mjs";
import {
  PATH_REGISTRIES,
  movedPaths,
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
          { from: "REMAINING-TASKS.md", to: "cbc6fc6270:docs/history/REMAINING-TASKS.md" },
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
  assert.equal(moves.get("REMAINING-TASKS.md").to, "cbc6fc6270:docs/history/REMAINING-TASKS.md");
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
  const files = ["cbc6fc6270:docs/history/audit.md"];
  const texts = {
    [PATHMAP]: pathmap([{ from: "ci/scripts", to: "tools/ci" }]),
    "cbc6fc6270:docs/history/audit.md":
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
  const texts = {
    "AGENTS.md":
      "Read apps/academorix/docs/src/internal/standards/ui.md and apps/console/src/main.tsx.\n",
  };
  const withDocs = find(
    ["AGENTS.md", "apps/academorix/docs/src/internal/standards/ui.md", "apps/console/src/main.tsx"],
    texts,
  );
  assert.deepEqual(withDocs, []);
  const moved = find(
    ["AGENTS.md", "apps/academorix/console/src/main.tsx"],
    texts,
    new Map([["apps/console", "academorix"]]),
  );
  assert.deepEqual(
    moved.map((x) => x.message.replace(/^line \d+: /, "")),
    [
      "`docs` moved to `apps/docs/src/internal` (owner move (owner rule (a): no root docs/; the internal documents live in the docs app))",
      "`apps/console` moved to `apps/academorix/console` (product map)",
    ],
  );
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
