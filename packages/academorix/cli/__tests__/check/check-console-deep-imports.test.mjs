import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import {
  deepTarget,
  importSpecifiers,
  scan,
} from "../../src/core/scripts/check/check-console-deep-imports.script.mjs";

describe("check-console-deep-imports (ACA-168)", () => {
  it("finds static, re-export, type and dynamic import specifiers with their line", () => {
    const src = [
      'import { a } from "../crud";',
      "import type {",
      "  B,",
      '} from "../crud/types";',
      'export { c } from "./x";',
      'const L = () => import("../drawer/route-overlay");',
    ].join("\n");
    assert.deepEqual(importSpecifiers(src), [
      { spec: "../crud", line: 1 },
      { spec: "../crud/types", line: 2 },
      { spec: "./x", line: 5 },
      { spec: "../drawer/route-overlay", line: 6 },
    ]);
  });

  it("a file inside a folder, the index, and other modules are not deep", () => {
    const screen = "components/dashboard/teams/teams-view.tsx";
    assert.equal(deepTarget(screen, "../crud"), null);
    assert.equal(deepTarget(screen, "../crud/index"), null);
    assert.equal(deepTarget(screen, "../flows"), null);
    assert.equal(deepTarget(screen, "react"), null);
    assert.equal(deepTarget("components/dashboard/crud/resource-table.tsx", "./types"), null);
  });

  it("a relative or @/ import of a file inside a folder is deep", () => {
    const screen = "components/dashboard/teams/teams-view.tsx";
    assert.equal(deepTarget(screen, "../crud/types"), "crud");
    assert.equal(deepTarget(screen, "../pickers/select-field.tsx"), "pickers");
    assert.equal(deepTarget("routes/x.tsx", "@/components/dashboard/drawer/sizes"), "drawer");
    assert.equal(deepTarget("components/dashboard/crud/table.tsx", "../refine/use-can"), "refine");
  });

  it("scans a console tree and never counts tests", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "deep-imports-"));
    const dash = path.join(root, "apps/academorix/console/src/components/dashboard");
    fs.mkdirSync(path.join(dash, "crud"), { recursive: true });
    fs.mkdirSync(path.join(dash, "teams"), { recursive: true });
    fs.writeFileSync(path.join(dash, "crud/index.ts"), 'export * from "./types";\n');
    fs.writeFileSync(path.join(dash, "crud/types.ts"), "export type A = 1;\n");
    fs.writeFileSync(path.join(dash, "teams/ok.tsx"), 'import type { A } from "../crud";\n');
    fs.writeFileSync(
      path.join(dash, "teams/deep.tsx"),
      '\nimport type { A } from "../crud/types";\n',
    );
    fs.writeFileSync(
      path.join(dash, "teams/deep.test.ts"),
      'import type { A } from "../crud/types";\n',
    );
    assert.deepEqual(scan(root), [
      {
        file: "apps/academorix/console/src/components/dashboard/teams/deep.tsx",
        line: 2,
        spec: "../crud/types",
        folder: "crud",
      },
    ]);
  });
});
