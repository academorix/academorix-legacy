import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const MOVE = new URL("../../src/core/scripts/structure/codemods/move.script.mjs", import.meta.url);

/** A tiny repository holding a copy of the move tool, so the tool's own root is the fixture. */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "move-tool-"));
  const put = (f, text) => {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  };
  mkdirSync(join(root, "packages/academorix/cli/src/core/scripts/structure/codemods"), {
    recursive: true,
  });
  copyFileSync(
    MOVE,
    join(root, "packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs"),
  );
  for (const [f, text] of Object.entries(files)) put(f, text);
  put("plan.json", JSON.stringify({ moves: [{ from: "apps/web", to: "apps/landing" }] }));
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x");
  return { root, git, read: (f) => readFileSync(join(root, f), "utf8") };
}

test("a file and a folder of the same name: a specifier keeps naming the file after the move", () => {
  const { root, read } = repo({
    "apps/web/schema/land.ts": "export type A = 1;\n",
    "apps/web/schema/land/index.ts": "export {};\n",
    "apps/web/schema/land/ai.ts":
      'import type { A } from "../land";\nimport type { B } from "../core";\n',
    "apps/web/schema/core.ts": "export type B = 2;\n",
    "apps/console/use.ts": 'import type { A } from "../web/schema/land";\n',
  });
  try {
    execFileSync(
      "node",
      ["packages/academorix/cli/src/core/scripts/structure/codemods/move.script.mjs", "plan.json"],
      { cwd: root },
    );
    // the importer moved with its target: the relative specifier is the same text as before
    assert.equal(
      read("apps/landing/schema/land/ai.ts"),
      'import type { A } from "../land";\nimport type { B } from "../core";\n',
    );
    // an importer that stayed follows the moved file
    assert.equal(read("apps/console/use.ts"), 'import type { A } from "../landing/schema/land";\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
