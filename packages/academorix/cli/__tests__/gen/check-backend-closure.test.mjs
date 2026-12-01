import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { spawnSync } from "node:child_process";

import { run } from "../../src/core/check/functions/backend-closure.function.mjs";
import { CHECKS } from "../../src/core/scripts/check/repo-check.script.mjs";
import {
  EXTRA_ROOTS,
  bundleSpecifiers,
  externalsFrom,
  importsOf,
  isUiPackage,
  packageNameOf,
  scanBackendClosure,
  scanWorkspaceRuntimeImports,
} from "../../src/core/structure/functions/backend-closure.function.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");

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

/** A package tsconfig that maps the domain to source, the way packages/figentra/db does. */
const DOMAIN_PATH = `{\n  // Workspace imports resolve to source.\n  "compilerOptions": { "paths": { "@academorix/domain": ["../../academorix/domain/src/index.ts"] } }\n}\n`;

/** What services/tsconfig.json does for a package name: Encore follows these, never an `exports` condition. */
const STAR_PATHS = `{\n  // Encore follows these.\n  "compilerOptions": { "paths": { "@academorix/*": ["../packages/figentra/*/src/index.ts", "../packages/academorix/*/src/index.ts"] } }\n}\n`;

// The two imports commit 96b694a86b put in front of the backend, replayed as they were on 85e4a38109.
const OFFENDING = {
  "services/tsconfig.json": STAR_PATHS,
  "services/package.json": pkg("@academorix/backend", {
    "@academorix/emails": "workspace:^",
    react: "catalog:",
    "react-dom": "catalog:",
  }),
  "services/academorix/care/safety/mail.ts": `import { Title } from "@academorix/emails";\nexport { Title };\n`,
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
  "packages/figentra/logic/tsconfig.json": DOMAIN_PATH,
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
    "packages/academorix/emails/tsconfig.json": `{ "compilerOptions": { "paths": { "@academorix/domain": ["../domain/src/index.ts"] } } }`,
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
    "services/tsconfig.json": STAR_PATHS,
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
    "services/tsconfig.json": `{ "compilerOptions": { "paths": { "@academorix/forms/stored": ["../packages/figentra/forms/src/stored.ts"], "@academorix/forms/web": ["../packages/figentra/forms/src/web/index.ts"] } } }`,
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
    "services/academorix/care/safety/a.ts": `import { Button } from "@heroui/react";\nexport { Button };\n`,
    "services/academorix/care/safety/b.ts": `import type { Props } from "@academorix/ui/web";\nimport { type A } from "react-native";\nexport type P = Props & A;\n`,
    "services/academorix/care/safety/c.test.ts": `import { Button } from "@heroui/react";\nexport { Button };\n`,
    "services/academorix/care/safety/d.ts": `// import x from "@academorix/ui";\n/*\n * import y from "react-native";\n */\nexport type T = typeof import("react-native");\n`,
  };
  const { findings } = scanBackendClosure(repo(files));
  assert.deepEqual(
    findings.map((f) => `${f.path}:${f.line}`),
    ["services/academorix/care/safety/a.ts:1"],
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

// The second hotfix of ACA-2850: ebb5603d74 started with ERR_MODULE_NOT_FOUND
// '@academorix/domain/dist/index.mjs'. The emails import `defaultCastId` from `@academorix/domain`, and
// `packages/academorix/emails/tsconfig.json` had no `paths`, so Encore left the import external.
const EMAILS_BEFORE_FIX = {
  "services/tsconfig.json": STAR_PATHS,
  "services/package.json": pkg("@academorix/backend", { "@academorix/emails": "workspace:^" }),
  "services/academorix/care/safety/mail.ts": `import { Title } from "@academorix/emails";\nexport { Title };\n`,
  "packages/academorix/emails/package.json": pkg("@academorix/emails", {
    "@academorix/domain": "workspace:^",
  }),
  "packages/academorix/emails/tsconfig.json": `{ "extends": "../../../tsconfig.base.json", "compilerOptions": { "types": ["node"] }, "include": ["src"] }`,
  "tsconfig.base.json": `{ "compilerOptions": { "moduleResolution": "Bundler" } }`,
  "packages/academorix/emails/src/index.ts": `export { Title } from "./components/parts";\n`,
  "packages/academorix/emails/src/components/parts.tsx": `import { defaultCastId } from "@academorix/domain";\nexport const Title = defaultCastId;\n`,
  "packages/academorix/domain/package.json": pkg("@academorix/domain"),
  "packages/academorix/domain/src/index.ts": `export const defaultCastId = (n: string) => n;\n`,
};

test("replay of ebb5603d74: a package that imports a workspace package without a paths entry is found", () => {
  const { findings } = scanBackendClosure(repo(EMAILS_BEFORE_FIX));
  assert.deepEqual(
    findings.map((f) => `${f.rule} ${f.path}:${f.line}`),
    ["unbundled-workspace-import packages/academorix/emails/src/components/parts.tsx:1"],
  );
  const [f] = findings;
  assert.match(f.message, /@academorix\/domain/);
  assert.match(f.message, /packages\/academorix\/emails\/tsconfig\.json/);
  assert.match(f.message, /dist/);
  // The fix names the entry to add.
  assert.match(f.fix, /"@academorix\/domain": \["\.\.\/domain\/src\/index\.ts"\]/);
});

test("the fix of ACA-2850: a paths entry in the importing package's tsconfig passes", () => {
  const fixed = {
    ...EMAILS_BEFORE_FIX,
    "packages/academorix/emails/tsconfig.json": `{\n  "extends": "../../../tsconfig.base.json",\n  "compilerOptions": {\n    "types": ["node"],\n    // Workspace imports resolve to source.\n    "paths": { "@academorix/domain": ["../domain/src/index.ts"] }\n  },\n  "include": ["src"]\n}\n`,
  };
  assert.deepEqual(scanBackendClosure(repo(fixed)).findings, []);
});

test("a paths entry whose target does not exist does not map the import", () => {
  const broken = {
    ...EMAILS_BEFORE_FIX,
    "packages/academorix/emails/tsconfig.json": `{ "compilerOptions": { "paths": { "@academorix/domain": ["../nowhere/src/index.ts"] } } }`,
  };
  assert.deepEqual(
    scanBackendClosure(repo(broken)).findings.map((f) => f.rule),
    ["unbundled-workspace-import"],
  );
});

test("paths are inherited through extends, and the nearest tsconfig decides", () => {
  const inherited = {
    ...EMAILS_BEFORE_FIX,
    "packages/academorix/emails/tsconfig.json": `{ "extends": "../../tsconfig.paths.json", "include": ["src"] }`,
    "packages/tsconfig.paths.json": `{ "compilerOptions": { "paths": { "@academorix/domain": ["./academorix/domain/src/index.ts"] } } }`,
  };
  assert.deepEqual(scanBackendClosure(repo(inherited)).findings, []);
  // A deeper tsconfig replaces the paths of the package's own: the import is unmapped again.
  const nested = {
    ...inherited,
    "packages/academorix/emails/src/components/tsconfig.json": `{ "compilerOptions": { "types": [] } }`,
  };
  assert.deepEqual(
    scanBackendClosure(repo(nested)).findings.map((f) => f.rule),
    ["unbundled-workspace-import"],
  );
});

test("an unmapped subpath of a workspace package in the services is found; a type import is not", () => {
  const files = {
    "services/tsconfig.json": STAR_PATHS,
    "services/package.json": pkg("@academorix/backend"),
    "services/a.ts": `import { x } from "@academorix/domain/extra";\nexport { x };\n`,
    "services/b.ts": `import type { Y } from "@academorix/domain/extra";\nexport type Z = Y;\n`,
    "packages/academorix/domain/package.json": {
      name: "@academorix/domain",
      version: "0.1.0",
      exports: { "./extra": { "academorix-source": "./src/extra.ts" } },
    },
    "packages/academorix/domain/src/extra.ts": `export const x = 1;\n`,
  };
  assert.deepEqual(
    scanBackendClosure(repo(files)).findings.map((f) => `${f.rule} ${f.path}:${f.line}`),
    ["unbundled-workspace-import services/a.ts:1"],
  );
});

test("the built bundle must not import a workspace package", () => {
  const bundle = [
    `import { createRequire } from "node:module";`,
    `import { api } from "encore.dev/api";`,
    `import { z } from "zod";`,
    `import { defaultCastId } from "@academorix/domain";`,
    `export { initialsOf } from "@figentra/logic/model";`,
    `const lazy = await import("@academorix/pdf");`,
    `import "./chunk-1.mjs";`,
    `// import ignored from "@academorix/api";`,
  ].join("\n");
  assert.deepEqual(
    bundleSpecifiers(bundle).map((i) => `${i.specifier}:${i.line}`),
    [
      "encore.dev/api:2",
      "zod:3",
      "@academorix/domain:4",
      "@figentra/logic/model:5",
      "@academorix/pdf:6",
    ],
  );
  const root = repo({ "packages/academorix/domain/package.json": pkg("@academorix/domain") });
  const found = scanWorkspaceRuntimeImports(root, bundleSpecifiers(bundle), "main.mjs");
  assert.deepEqual(
    found.map((f) => `${f.rule} ${f.line}`),
    ["bundle-workspace-import 4", "bundle-workspace-import 5", "bundle-workspace-import 6"],
  );
  assert.match(found[0].message, /@academorix\/domain/);
  assert.match(found[0].message, /dist/);
  // The bundle of ece73e826e: only third-party packages and node built-ins.
  const clean = `import "node:fs";\nimport { api } from "encore.dev/api";\nimport { render } from "@react-email/components";\n`;
  assert.deepEqual(scanWorkspaceRuntimeImports(root, bundleSpecifiers(clean), "main.mjs"), []);
});

test("a minified bundle is read too", () => {
  const min = `import{a as b}from"zod";import{defaultCastId as c}from"@academorix/domain";export{b};`;
  assert.deepEqual(
    bundleSpecifiers(min).map((i) => i.specifier),
    ["zod", "@academorix/domain"],
  );
});

test("the build's externals list: a JSON array or one name per line", () => {
  assert.deepEqual(externalsFrom(`["zod", "@academorix/domain", 7]`), [
    "zod",
    "@academorix/domain",
  ]);
  assert.deepEqual(externalsFrom(`zod\n# the workspace\n@figentra/logic # shared\n\n`), [
    "zod",
    "@figentra/logic",
  ]);
  const root = repo({});
  assert.deepEqual(
    scanWorkspaceRuntimeImports(
      root,
      externalsFrom(`zod\n@figentra/logic\n@academorix/emails/web`).map((specifier) => ({
        specifier,
      })),
      "externals.txt",
    ).map((f) => f.message.split(" ")[2]),
    ["@figentra/logic", "@academorix/emails/web"],
  );
});

test("the command line: --bundle and --externals fail on a workspace import, pass on a clean build", () => {
  const root = repo({
    "services/package.json": pkg("@academorix/backend"),
    "services/a.ts": `export const a = 1;\n`,
    "main.bad.mjs": `import { defaultCastId } from "@academorix/domain";\nexport { defaultCastId };\n`,
    "main.good.mjs": `import { z } from "zod";\nexport { z };\n`,
    "externals.bad.txt": `zod\n@figentra/logic\n`,
    "externals.good.txt": `zod\npg\n`,
  });
  const script = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../src/core/scripts/deploy/check-backend-closure.mjs",
  );
  const cli = (...args) =>
    spawnSync(process.execPath, [script, "--root", root, ...args], { encoding: "utf8" });
  assert.equal(cli().status, 0);
  assert.equal(cli("--bundle", path.join(root, "main.good.mjs")).status, 0);
  assert.equal(cli("--externals", path.join(root, "externals.good.txt")).status, 0);
  const bad = cli("--bundle", path.join(root, "main.bad.mjs"));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /bundle-workspace-import/);
  assert.match(bad.stderr, /@academorix\/domain/);
  const badList = cli("--externals", path.join(root, "externals.bad.txt"));
  assert.equal(badList.status, 1);
  assert.match(badList.stderr, /@figentra\/logic/);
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
