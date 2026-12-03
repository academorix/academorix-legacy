// `pnpm --filter @academorix/docs test`: the public build's import graph never reaches the internal documents (src/internal).
//   - the real app: no file reachable from src/app or source.config.ts is, imports or names an internal document,
//     an action catalogue (api/actions.json, endpoints.json) or a standards path (a comment travels in the source maps)
//   - the workspace packages the build bundles (@academorix/brand) name none either; a planted comment in one fails
//   - planted cases: a public page importing an internal file fails; so does a re-export, a dynamic import, an "@/" alias
//     import, a public comment naming a standards path, and a catalogue named in a string
//   - clean code and a file only a script reads (outside the entries) pass
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { graphLeaks, importGraph, packageLeaks } from "../scripts/public-build.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** A throwaway app folder: files relative to it. */
function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), "public-graph-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  return dir;
}

/** Runs `check` on a fixture and removes it. */
function withFixture(files, check) {
  const dir = fixture(files);
  try {
    check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const INTERNAL = {
  "src/internal/api/endpoints.json": '{"endpoints":[]}\n',
  "src/internal/standards/ui.md": "# UI standard\n",
};

test("the real app: nothing reachable from the public entries is, imports or names an internal document", () => {
  const reached = importGraph(app);
  assert.ok(reached.length > 50, "the graph walk found the app's code");
  assert.deepEqual(graphLeaks(app), []);
});

test("a public page importing an internal file fails", () => {
  withFixture(
    {
      ...INTERNAL,
      "src/app/page.tsx":
        'import endpoints from "../internal/api/endpoints.json";\nexport default () => endpoints;\n',
    },
    (dir) => {
      const files = graphLeaks(dir).map((l) => l.file);
      assert.ok(files.includes("src/internal/api/endpoints.json"));
      assert.ok(files.includes("src/app/page.tsx"));
    },
  );
});

test("an import through a component, a re-export, a dynamic import or the @/ alias still fails", () => {
  withFixture(
    {
      ...INTERNAL,
      "src/app/page.tsx": 'import { Card } from "../components/card";\nexport default Card;\n',
      "src/components/card.tsx": 'export * from "./deep";\n',
      "src/components/deep.ts":
        'export const load = () => import("@/src/internal/standards/ui.md");\n',
    },
    (dir) => {
      const files = graphLeaks(dir).map((l) => l.file);
      assert.ok(files.includes("src/components/deep.ts"));
      assert.ok(files.includes("src/internal/standards/ui.md"));
    },
  );
});

test("a public comment or string naming a standards path or a catalogue fails (it would ship in a source map)", () => {
  withFixture(
    {
      "src/app/page.tsx":
        'import { a } from "../functions/a";\nimport { b } from "../functions/b";\nexport default () => a + b;\n',
      "src/functions/a.ts":
        "/** See apps/academorix/docs/src/internal/standards/ui.md for the rules. */\nexport const a = 1;\n",
      "src/functions/b.ts": 'export const b = "endpoints.json";\n',
    },
    (dir) => {
      assert.deepEqual(
        graphLeaks(dir).map((l) => l.file),
        ["src/functions/a.ts", "src/functions/b.ts"],
      );
    },
  );
});

test("clean code passes, and an internal file only a script reads (outside the entries) is not in the graph", () => {
  withFixture(
    {
      ...INTERNAL,
      "src/app/page.tsx": 'import { t } from "../functions/t";\nexport default () => t;\n',
      "src/functions/t.ts": '/** The UI standard says so. */\nexport const t = "hello";\n',
      "scripts/read-standards.mjs":
        'import { readFileSync } from "node:fs";\nreadFileSync("src/internal/standards/ui.md");\n',
    },
    (dir) => {
      assert.deepEqual(graphLeaks(dir), []);
      assert.ok(!importGraph(dir).some((f) => f.includes("/scripts/")));
    },
  );
});

test("the workspace packages the docs build bundles name no internal document either", () => {
  const repo = resolve(app, "../../..");
  assert.deepEqual(packageLeaks(app, repo), []);
});

test("a comment in a bundled workspace package naming a standards path fails", () => {
  withFixture(
    {
      "apps/academorix/docs/package.json": JSON.stringify({
        dependencies: { "@acme/brand": "workspace:^" },
      }),
      "packages/acme/brand/package.json": JSON.stringify({ name: "@acme/brand" }),
      "packages/acme/brand/src/mark.ts":
        "/** Rule in apps/academorix/docs/src/internal/standards/ui.md. */\nexport const mark = 1;\n",
      "packages/acme/brand/src/clean.ts":
        "/** Rule in the UI standard. */\nexport const clean = 1;\n",
      "packages/acme/other/package.json": JSON.stringify({ name: "@acme/other" }),
      "packages/acme/other/src/x.ts": "// src/internal/standards/ui.md (not bundled by the app)\n",
    },
    (dir) => {
      assert.deepEqual(
        packageLeaks(join(dir, "apps/academorix/docs"), dir, ["@acme/brand"]).map((l) => l.file),
        ["packages/acme/brand/src/mark.ts"],
      );
    },
  );
});
