import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkWorkspace,
  declaredRange,
  extensionRanges,
  satisfies,
  workspacePackages,
} from "../../src/core/scripts/check/check-tailwind-variants.script.mjs";

const repo = fileURLToPath(new URL("../../../../..", import.meta.url));

const write = (path, text) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};
const json = (path, value) => write(path, `${JSON.stringify(value, null, 2)}\n`);

/** A tailwind-variants stand-in: 4.x throws on a custom merge config the way 4.0.2 does. */
const fakeTv = (dir, version) => {
  json(join(dir, "package.json"), { name: "tailwind-variants", version, main: "index.js" });
  write(
    join(dir, "index.js"),
    `const strict = ${version.startsWith("4.")};
exports.defaultConfig = { twMerge: true, twMergeConfig: {} };
exports.tv = (config, options) => {
  const merge = (options && options.twMergeConfig) || exports.defaultConfig.twMergeConfig;
  if (strict && merge && Object.keys(merge).length > 0)
    throw new TypeError("[tailwind-variants] \`twMergeConfig\` is only supported by the \`tailwind-variants/config\` entry.");
  return () => config.base || "";
};
`,
  );
};

/** A one-app workspace: apps/m depends on heroui-native (peer ^3.2.2) and gets tailwind-variants `version`. */
const EXTENSIONS = `packageExtensions:
  "@heroui-pro/react":
    peerDependencies:
      tailwind-variants: ^3.3.1
  heroui-native-pro@1:
    peerDependencies:
      tailwind-variants: ^3.3.1
`;

const workspace = (version, extensions = EXTENSIONS) => {
  const root = mkdtempSync(join(tmpdir(), "tailwind-variants-"));
  write(
    join(root, "pnpm-workspace.yaml"),
    `packages:\n  - "apps/*"\n\ncatalog:\n  react: 19.3.1\n${extensions}`,
  );
  json(join(root, "apps/m/package.json"), {
    name: "m",
    dependencies: { "heroui-native": "1.0.11", "tailwind-variants": version },
  });
  json(join(root, "apps/m/node_modules/heroui-native/package.json"), {
    name: "heroui-native",
    version: "1.0.11",
    main: "index.js",
    peerDependencies: { "tailwind-variants": "^3.2.2" },
  });
  write(join(root, "apps/m/node_modules/heroui-native/index.js"), "module.exports = {};\n");
  fakeTv(join(root, "apps/m/node_modules/tailwind-variants"), version);
  return root;
};

/**
 * A pnpm-shaped install of the Pro stub in apps/c: the package lives in node_modules/.pnpm/<id>,
 * tailwind-variants either linked next to it (`linked`) or only in the hoist folder.
 */
const proWorkspace = ({ linked }) => {
  const root = workspace("3.3.1");
  json(join(root, "apps/c/package.json"), {
    name: "c",
    dependencies: { "@heroui-pro/react": "1.0.0-beta.10" },
  });
  const store = join(root, "node_modules/.pnpm");
  const pro = join(store, "@heroui-pro+react@1.0.0-beta.10/node_modules/@heroui-pro/react");
  json(join(pro, "package.json"), { name: "@heroui-pro/react", version: "1.0.0-beta.10" });
  const tv = join(store, "tailwind-variants@3.3.1/node_modules/tailwind-variants");
  fakeTv(tv, "3.3.1");
  const link = linked
    ? join(store, "@heroui-pro+react@1.0.0-beta.10/node_modules/tailwind-variants")
    : join(store, "node_modules/tailwind-variants");
  mkdirSync(join(link, ".."), { recursive: true });
  symlinkSync(tv, link, "dir");
  mkdirSync(join(root, "apps/c/node_modules/@heroui-pro"), { recursive: true });
  symlinkSync(pro, join(root, "apps/c/node_modules/@heroui-pro/react"), "dir");
  return root;
};

/**
 * The console on HeroUI 3.2.8, laid out like pnpm: @heroui/react lives in its own store folder with
 * the 4.0.2 it pins beside it, the app has its own catalog copy (3.3.1), Pro links 3.3.1, and
 * vite.config.ts aliases every tailwind-variants import to one copy: `shape` "kit" (the copy next to
 * @heroui/react, before ACA-2378) or "own" (the app's own copy).
 */
const aliasWorkspace = (shape) => {
  const root = workspace("3.3.1");
  const app = join(root, "apps/c");
  json(join(app, "package.json"), {
    name: "c",
    dependencies: {
      "@heroui/react": "3.2.8",
      "@heroui-pro/react": "1.0.0-beta.10",
      "tailwind-variants": "3.3.1",
    },
  });
  const from =
    shape === "own" ? "./node_modules/tailwind-variants" : "./node_modules/@heroui/react";
  write(
    join(app, "vite.config.ts"),
    `function sharedTailwindVariants() {
  return new URL("${from}", import.meta.url);
}
export default { resolve: { alias: { "tailwind-variants": sharedTailwindVariants() } } };
`,
  );
  const store = join(root, "node_modules/.pnpm/@heroui+react@3.2.8/node_modules");
  json(join(store, "@heroui/react/package.json"), {
    name: "@heroui/react",
    version: "3.2.8",
    dependencies: { "tailwind-variants": "4.0.2" },
  });
  fakeTv(join(store, "tailwind-variants"), "4.0.2");
  write(
    join(store, "tailwind-variants/dist/index.js"),
    "module.exports = require('../index.js');\n",
  );
  mkdirSync(join(app, "node_modules/@heroui"), { recursive: true });
  symlinkSync(join(store, "@heroui/react"), join(app, "node_modules/@heroui/react"), "dir");
  fakeTv(join(app, "node_modules/tailwind-variants"), "3.3.1");
  write(
    join(app, "node_modules/tailwind-variants/dist/index.js"),
    "module.exports = require('../index.js');\n",
  );
  json(join(app, "node_modules/@heroui-pro/react/package.json"), {
    name: "@heroui-pro/react",
    version: "1.0.0-beta.10",
    peerDependencies: { "tailwind-variants": ">=3.3.1" },
  });
  fakeTv(join(app, "node_modules/@heroui-pro/react/node_modules/tailwind-variants"), "3.3.1");
  return root;
};

test("the Vite alias to the copy next to @heroui/react 3.2.8 (4.0.2) fails: Pro gets it", async () => {
  const { problems } = await checkWorkspace(aliasWorkspace("kit"));
  // Pro's ">=3.3.1" admits 4.0.2; what breaks is its custom twMergeConfig on that copy. Without the
  // alias this install passes: Pro's own link is 3.3.1, @heroui/react's pin is its own.
  assert.equal(problems.length, 1, problems.join("\n"));
  assert.match(
    problems[0],
    /vite\.config\.ts: aliases tailwind-variants to 4\.0\.2 \(next to @heroui\/react@3\.2\.8\).*twMergeConfig/,
  );
});

test("the Vite alias to the app's own 3.3.1 passes and names the pin it overrides", async () => {
  const { problems, rows } = await checkWorkspace(aliasWorkspace("own"));
  assert.deepEqual(problems, []);
  const row = rows.find((r) => r.via === "(vite alias → own copy)");
  assert.ok(row?.ok);
  assert.equal(row.version, "3.3.1");
  assert.match(row.range, /overrides @heroui\/react@3\.2\.8's pin 4\.0\.2/);
});

test("a tailwind-variants alias of an unknown shape fails until the check is taught it", async () => {
  const root = aliasWorkspace("own");
  write(
    join(root, "apps/c/vite.config.ts"),
    'export default { resolve: { alias: { "tailwind-variants": "/somewhere/else.js" } } };\n',
  );
  const { problems } = await checkWorkspace(root);
  assert.ok(problems.some((p) => /does not know/.test(p)));
});

test("satisfies: the ranges HeroUI and Stackra declare", () => {
  assert.ok(satisfies("3.3.1", "^3.2.2"));
  assert.ok(!satisfies("4.0.2", "^3.2.2"));
  assert.ok(satisfies("3.3.1", ">=3.3.1"));
  assert.ok(!satisfies("3.2.2", ">=3.3.1"));
  assert.ok(satisfies("4.0.2", "4.0.2"));
  assert.ok(!satisfies("3.3.1", "4.0.2"));
  assert.ok(satisfies("3.9.0", "~3.9.0 || ^4"));
  assert.ok(satisfies("4.1.0", "~3.9.0 || ^4"));
  assert.ok(!satisfies("3.10.0", "~3.9.0"));
  assert.ok(satisfies("3.3.1", "3.x"));
  assert.ok(satisfies("3.3.1", ">=3 <4"));
  assert.ok(satisfies("0.2.5", "^0.2.1") && !satisfies("0.3.0", "^0.2.1"));
});

test("declaredRange: a pinned dependency is private, a peer is shared", () => {
  assert.deepEqual(declaredRange({ dependencies: { "tailwind-variants": "4.0.2" } }), {
    range: "4.0.2",
    kind: "dependency",
  });
  assert.deepEqual(declaredRange({ peerDependencies: { "tailwind-variants": "^3.2.2" } }), {
    range: "^3.2.2",
    kind: "peer",
  });
  assert.deepEqual(declaredRange({}), { range: null, kind: "none" });
});

test("workspacePackages: reads the package globs of pnpm-workspace.yaml", () => {
  const dirs = workspacePackages(repo);
  for (const dir of ["apps/academorix/console", "apps/academorix/mobile", "services"])
    assert.ok(dirs.includes(dir), dir);
});

test("extensionRanges: reads the tailwind-variants peers packageExtensions adds", () => {
  assert.deepEqual(extensionRanges(workspace("3.3.1")), {
    "@heroui-pro/react": "^3.3.1",
    "heroui-native-pro": "^3.3.1",
  });
});

test("fails when packageExtensions drops the tailwind-variants peer of a licensed package", async () => {
  const { problems } = await checkWorkspace(workspace("3.3.1", ""));
  assert.ok(problems.some((p) => /packageExtensions must give @heroui-pro\/react/.test(p)));
  assert.ok(problems.some((p) => /packageExtensions must give heroui-native-pro/.test(p)));
});

test("Pro passes through its own link and fails when it only reaches the hoist", async () => {
  const linked = await checkWorkspace(proWorkspace({ linked: true }));
  assert.deepEqual(linked.problems, []);
  assert.ok(linked.rows.some((r) => r.range === "^3.3.1 (peer, packageExtensions)"));
  const hoisted = await checkWorkspace(proWorkspace({ linked: false }));
  assert.ok(
    hoisted.problems.some((p) =>
      /@heroui-pro\/react@1\.0\.0-beta\.10 reaches .* through the hoist/.test(p),
    ),
  );
});

test("passes on a workspace whose heroui-native gets tailwind-variants 3.3.1", async () => {
  const { problems, rows } = await checkWorkspace(workspace("3.3.1"));
  assert.deepEqual(problems, []);
  assert.equal(rows.length, 2);
});

test("fails on tailwind-variants 4.0.2 under heroui-native (the iOS 1.1.0 launch crash)", async () => {
  const { problems } = await checkWorkspace(workspace("4.0.2"));
  assert.ok(
    problems.some((p) =>
      /declares tailwind-variants \^3\.2\.2 \(peer\) but resolves 4\.0\.2/.test(p),
    ),
  );
  assert.ok(
    problems.some((p) =>
      /heroui-native@1\.0\.11 resolves tailwind-variants 4\.0\.2 .*twMergeConfig/.test(p),
    ),
  );
  assert.ok(problems.some((p) => /its own tailwind-variants 4\.0\.2 throws/.test(p)));
});

test("passes on the repository: every HeroUI and Stackra user resolves a tailwind-variants it accepts", async () => {
  const { problems, rows } = await checkWorkspace(repo);
  assert.deepEqual(problems, []);
  assert.ok(
    rows.some((r) => r.dir === "apps/academorix/mobile" && r.via.startsWith("heroui-native@")),
  );
  assert.ok(
    rows.some((r) => r.dir === "apps/academorix/console" && r.via.startsWith("@heroui-pro/react@")),
  );
});
