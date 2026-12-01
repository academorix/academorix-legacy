import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  HEAVY,
  scan,
  staticHeavyImports,
} from "../../src/core/scripts/check/check-lazy-imports.script.mjs";

test("flags a static import of a heavy package, with its line", () => {
  const src = `import { a } from "./a";\nimport sharp from "sharp";\n`;
  assert.deepEqual(staticHeavyImports(src), [{ pkg: "sharp", line: 2 }]);
});

test("flags multi-line named imports, side-effect imports and re-exports", () => {
  const src = [
    `import {`,
    `  Document,`,
    `  Page,`,
    `} from "@react-pdf/renderer";`,
    `import "heic-decode";`,
    `export { render } from "@react-email/components";`,
    `export * from "qrcode";`,
  ].join("\n");
  assert.deepEqual(
    staticHeavyImports(src).map((f) => f.pkg),
    ["@react-pdf/renderer", "heic-decode", "@react-email/components", "qrcode"],
  );
});

test("flags a sub-path of a heavy package", () => {
  assert.deepEqual(
    staticHeavyImports(`import x from "@ai-sdk/anthropic/internal";`).map((f) => f.pkg),
    ["@ai-sdk/anthropic"],
  );
});

test("lets type-only imports, dynamic imports and other packages through", () => {
  const src = [
    `import type { LanguageModel } from "ai";`,
    `import type * as Sdk from "@ai-sdk/anthropic";`,
    `import { type A, type B } from "ai";`,
    `const m = await import("sharp");`,
    `const x = lazyRequire("node-forge");`,
    `import { z } from "zod";`,
    `import airplane from "ai-tools";`,
  ].join("\n");
  assert.deepEqual(staticHeavyImports(src), []);
});

test("every entry names where to load it lazily", () => {
  for (const [pkg, how] of Object.entries(HEAVY)) assert.ok(how.length > 10, pkg);
});

test("scan reads services and package sources, skipping tests and node_modules", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-"));
  const put = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  put("services/a/bad.ts", `import sharp from "sharp";`);
  put("services/a/bad.test.ts", `import sharp from "sharp";`);
  put("services/node_modules/x/index.ts", `import sharp from "sharp";`);
  put("packages/acme/p/src/bad.tsx", `import { Text } from "@react-pdf/renderer";`);
  put("packages/acme/p/src/ok.ts", `import type { Text } from "@react-pdf/renderer";`);
  assert.deepEqual(
    scan(root)
      .map((f) => f.file)
      .sort(),
    [path.join("packages/acme/p/src/bad.tsx"), path.join("services/a/bad.ts")].sort(),
  );
});

test("the repository itself has no static import of a heavy package", async () => {
  const root = path.resolve(import.meta.dirname, "../../../../..");
  assert.deepEqual(scan(root), []);
});
