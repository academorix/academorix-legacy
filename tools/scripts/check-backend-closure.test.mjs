import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { run } from "./checks/backend-closure.mjs";
import { CHECKS } from "./repo-check.mjs";
import {
  EXTRA_ROOTS,
  importsOf,
  isUiPackage,
  packageNameOf,
  scanBackendClosure,
} from "./lib/backend-closure.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** A scratch repo: `files` maps a repo-relative path to its text (an object is written as JSON). */
function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "backend-closure-"));
  for (const [rel, text] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, typeof text === "string" ? text : JSON.stringify(text));
  }
  return root;
}
const pkg = (name, dependencies = {}, extra = {}) => ({
  name,
  version: "0.1.0",
  exports: { ".": { "academorix-source": "./src/index.ts", default: "./dist/index.mjs" } },
  dependencies,
  ...extra,
});

// The two imports commit 96b694a86b put in front of the backend, replayed as they were on 85e4a38109.
const OFFENDING = {
  "services/package.json": pkg("@academorix/backend", {
    "@academorix/emails": "workspace:^",
    react: "catalog:",
    "react-dom": "catalog:",
  }),
  "services/care/safety/mail.ts": `import { Title } from "@academorix/emails";\nexport { Title };\n`,
  "packages/academorix/emails/package.json": pkg("@academorix/emails", {
    "@academorix/ui": "workspace:^",
    react: "catalog:",
  }),
  "packages/academorix/emails/src/index.ts": `export { Title } from "./components/parts";\n`,
  "packages/academorix/emails/src/components/parts.tsx": `import { defaultCastId } from "@academorix/ui/person";\nexport const Title = defaultCastId;\n`,
  "packages/figentra/logic/package.json": pkg("@academorix/logic", {
    "@academorix/domain": "workspace:^",
    "@academorix/ui": "workspace:^",
  }),
  "packages/figentra/logic/src/index.ts": `export * from "./model/text";\n`,
  "packages/figentra/logic/src/model/text.ts": `export { firstNameOnly } from "@academorix/domain";\nexport { initialsOf } from "@academorix/ui/names";\n`,
  "packages/academorix/domain/package.json": pkg("@academorix/domain"),
  "packages/academorix/domain/src/index.ts": `export const firstNameOnly = (n: string) => n;\n`,
  "packages/academorix/ui/package.json": pkg("@academorix/ui", { "@heroui/react": "catalog:" }),
  "packages/academorix/ui/src/index.ts": `import { Button } from "@heroui/react";\nexport { Button };\n`,
};

test("replay of 85e4a38109: the two offending imports and their edges are found", () => {
  const { closure, findings } = scanBackendClosure(repo(OFFENDING));
  assert.deepEqual(closure, ["@academorix/domain", "@academorix/emails", "@academorix/logic"]);
  assert.deepEqual(
    findings.map((f) => `${f.rule} ${f.path}${f.line ? `:${f.line}` : ""}`),
    [
      "ui-dependency packages/academorix/emails/package.json",
      "ui-import packages/academorix/emails/src/components/parts.tsx:1",
      "ui-dependency packages/figentra/logic/package.json",
      "ui-import packages/figentra/logic/src/model/text.ts:2",
    ],
  );
  // The UI package is not reached: its own @heroui import is not a finding.
  assert.ok(findings.every((f) => !f.path.startsWith("packages/academorix/ui/")));
});

test("the fix: the emails read the cast from the domain, the UI reads from logic", () => {
  const fixed = {
    ...OFFENDING,
    "packages/academorix/emails/package.json": pkg("@academorix/emails", {
      "@academorix/domain": "workspace:^",
      react: "catalog:",
    }),
    "packages/academorix/emails/src/components/parts.tsx": `import { defaultCastId } from "@academorix/domain";\nexport const Title = defaultCastId;\n`,
    "packages/figentra/logic/package.json": pkg("@academorix/logic", {
      "@academorix/domain": "workspace:^",
    }),
    "packages/figentra/logic/src/model/text.ts": `export { firstNameOnly } from "@academorix/domain";\nexport function initialsOf(name: string): string {\n  return name;\n}\n`,
    "packages/academorix/domain/src/index.ts": `export const firstNameOnly = (n: string) => n;\nexport const defaultCastId = (n: string) => n;\n`,
    // UI -> logic is the allowed direction.
    "packages/academorix/ui/package.json": pkg("@academorix/ui", {
      "@academorix/logic": "workspace:^",
    }),
    "packages/academorix/ui/src/index.ts": `export { initialsOf } from "@academorix/logic";\n`,
  };
  assert.deepEqual(scanBackendClosure(repo(fixed)).findings, []);
});

test("react and react-dom pass only while services/package.json declares them", () => {
  const files = {
    "services/package.json": pkg("@academorix/backend", { "@academorix/emails": "workspace:^" }),
    "services/a.ts": `import { render } from "@academorix/emails";\nexport { render };\n`,
    "packages/academorix/emails/package.json": pkg("@academorix/emails", { react: "catalog:" }),
    "packages/academorix/emails/src/index.ts": `import { renderToStaticMarkup } from "react-dom/server";\nexport const render = renderToStaticMarkup;\n`,
  };
  assert.deepEqual(
    scanBackendClosure(repo(files)).findings.map((f) => f.rule),
    ["ui-dependency", "ui-import"],
  );
  const declared = {
    ...files,
    "services/package.json": pkg("@academorix/backend", {
      "@academorix/emails": "workspace:^",
      react: "catalog:",
      "react-dom": "catalog:",
    }),
  };
  assert.deepEqual(scanBackendClosure(repo(declared)).findings, []);
});

test("only what the bundle reaches is read: a package's web entry that no service imports passes", () => {
  const forms = {
    "services/package.json": pkg("@academorix/backend", { "@academorix/forms": "workspace:^" }),
    "services/a.ts": `import { stored } from "@academorix/forms/stored";\nexport { stored };\n`,
    "packages/figentra/forms/package.json": {
      name: "@academorix/forms",
      version: "0.1.0",
      exports: {
        "./stored": { "academorix-source": "./src/stored.ts" },
        "./web": { "academorix-source": "./src/web/index.ts" },
      },
      peerDependencies: { "@heroui/react": "catalog:" },
    },
    "packages/figentra/forms/src/stored.ts": `export const stored = 1;\n`,
    "packages/figentra/forms/src/web/index.ts": `import { Input } from "@heroui/react";\nexport { Input };\n`,
  };
  assert.deepEqual(scanBackendClosure(repo(forms)).findings, []);
  // The day a service imports the web entry, it is the bundle's.
  const reached = { ...forms, "services/b.ts": `export { Input } from "@academorix/forms/web";\n` };
  assert.deepEqual(
    scanBackendClosure(repo(reached)).findings.map((f) => f.path),
    ["packages/figentra/forms/src/web/index.ts"],
  );
});

test("services/tsconfig.json paths are followed, as Encore follows them", () => {
  const files = {
    "services/package.json": pkg("@academorix/backend"),
    "services/tsconfig.json": `{\n  // Encore follows these.\n  "compilerOptions": { "paths": { "@academorix/kit/*": ["../packages/figentra/kit/src/core/*.ts"] } }\n}\n`,
    "services/a.ts": `import { k } from "@academorix/kit/core";\nexport { k };\n`,
    "packages/figentra/kit/package.json": { name: "@academorix/kit", version: "0.1.0" },
    "packages/figentra/kit/src/core/core.ts": `import { Button } from "@heroui/react";\nexport const k = Button;\n`,
  };
  assert.deepEqual(
    scanBackendClosure(repo(files)).findings.map((f) => f.path),
    ["packages/figentra/kit/src/core/core.ts"],
  );
});

test("a UI import in the services' own sources is found; type-only and test files pass", () => {
  const files = {
    "services/package.json": pkg("@academorix/backend"),
    "services/care/safety/a.ts": `import { Button } from "@heroui/react";\nexport { Button };\n`,
    "services/care/safety/b.ts": `import type { Props } from "@academorix/ui/web";\nimport { type A } from "react-native";\nexport type P = Props & A;\n`,
    "services/care/safety/c.test.ts": `import { Button } from "@heroui/react";\nexport { Button };\n`,
    "services/care/safety/d.ts": `// import x from "@academorix/ui";\n/*\n * import y from "react-native";\n */\nexport type T = typeof import("react-native");\n`,
  };
  const { findings } = scanBackendClosure(repo(files));
  assert.deepEqual(
    findings.map((f) => `${f.path}:${f.line}`),
    ["services/care/safety/a.ts:1"],
  );
});

test("dynamic import, require and lazyRequire of a UI package are found", () => {
  assert.deepEqual(
    importsOf(
      [
        `const a = await import("@heroui-pro/react");`,
        `const b = require("react-native-svg");`,
        `const c = lazyRequire<typeof import("ai")>("@academorix/web-ui");`,
        `export type D = typeof import("react-native");`,
      ].join("\n"),
    ).map((i) => `${i.specifier}:${i.line}`),
    ["@heroui-pro/react:1", "react-native-svg:2", "@academorix/web-ui:3"],
  );
});

test("what counts as a UI package", () => {
  for (const n of [
    "@academorix/ui",
    "@academorix/web-ui",
    "@heroui/react",
    "@heroui-pro/react",
    "react-native",
    "react-native-svg",
    "@react-native/js-polyfills",
    "@react-native-async-storage/async-storage",
    "react",
    "react-dom",
  ])
    assert.equal(isUiPackage(n), true, n);
  for (const n of [
    "@academorix/domain",
    "@academorix/uikit",
    "reactive",
    "@react-email/components",
  ])
    assert.equal(isUiPackage(n), false, n);
  assert.equal(packageNameOf("@academorix/ui/person"), "@academorix/ui");
  assert.equal(packageNameOf("react-dom/server"), "react-dom");
});

test("the shared logic package is checked even when no service imports it", () => {
  assert.ok(EXTRA_ROOTS.includes("@academorix/logic"));
  const files = {
    "services/package.json": pkg("@academorix/backend"),
    "packages/figentra/logic/package.json": pkg("@academorix/logic"),
    "packages/figentra/logic/src/index.ts": `export { initialsOf } from "@academorix/ui/names";\n`,
  };
  assert.equal(scanBackendClosure(repo(files)).findings.length, 1);
});

test("the check is registered and blocks", async () => {
  assert.ok(CHECKS.some((c) => c.id === "backend-closure"));
  const found = await run({ root: repo(OFFENDING) });
  assert.equal(found.length, 4);
  assert.ok(found.every((f) => f.blocking && f.severity === "error"));
});

// On 85e4a38109 this fails (the emails import `@academorix/ui/person`); after the fix it passes.
test("this repository: nothing the backend bundle reaches imports a UI package", () => {
  const { closure, findings } = scanBackendClosure(repoRoot);
  assert.ok(closure.includes("@academorix/emails"), "the emails are in the closure");
  assert.ok(closure.includes("@academorix/logic"), "the shared logic is checked");
  assert.deepEqual(findings, []);
});
