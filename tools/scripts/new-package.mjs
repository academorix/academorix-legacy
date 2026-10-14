#!/usr/bin/env node
// Scaffold a workspace package in the shape of docs/standards/package.md (ADR 0010).
//
//   node tools/scripts/new-package.mjs <dir> <@academorix/name> "<one-line purpose>" [--testing] [--dry-run]
//
// Writes package.json, tsconfig.json, turbo.json, README.md, AGENTS.md and src/{index,contracts,core}
// (+ src/testing with --testing). Refuses to touch an existing directory. Prints what to do next
// (pnpm install, the workspace glob when the directory is not covered by pnpm-workspace.yaml).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const testing = process.argv.includes("--testing");
const dry = process.argv.includes("--dry-run");
const [dirArg, name, purpose] = args;
if (!dirArg || !name?.startsWith("@academorix/") || !purpose) {
  console.error(
    'usage: new-package.mjs <dir> <@academorix/name> "<one-line purpose>" [--testing] [--dry-run]',
  );
  process.exit(2);
}
const dir = resolve(root, dirArg);
const rel = relative(root, dir);
if (!rel.startsWith("packages/")) {
  console.error(`refusing: packages live under packages/ (got ${rel})`);
  process.exit(2);
}
if (existsSync(dir)) {
  console.error(`refusing: ${rel} already exists`);
  process.exit(2);
}
const up = relative(dir, root) || ".";

const pkg = {
  name,
  version: "0.1.0",
  private: true,
  type: "module",
  description: purpose,
  sideEffects: false,
  main: "./src/index.ts",
  types: "./src/index.ts",
  exports: { ".": "./src/index.ts", ...(testing ? { "./testing": "./src/testing/index.ts" } : {}) },
  imports: { "#contracts": "./src/contracts/index.ts", "#core/*": "./src/core/*.ts" },
  scripts: {
    typecheck: "tsc --noEmit",
    test: "vitest run --passWithNoTests",
    lint: `oxlint -c ${up}/.oxlintrc.json .`,
    format: `oxfmt -c ${up}/.oxfmtrc.json .`,
    "format:check": `oxfmt -c ${up}/.oxfmtrc.json --check .`,
  },
  devDependencies: { typescript: "~6.0.3", vitest: "^3.2.4" },
};
const files = {
  "package.json": JSON.stringify(pkg, null, 2) + "\n",
  "tsconfig.json":
    JSON.stringify(
      {
        extends: `${up}/tsconfig.base.json`,
        // Workspace imports resolve to source, so the Encore backend bundles them (services/README.md):
        // add a "paths" entry here for every @academorix/* package this one imports.
        compilerOptions: { paths: {} },
        include: ["src"],
      },
      null,
      2,
    ) + "\n",
  "turbo.json":
    JSON.stringify(
      { $schema: "https://turborepo.com/schema.json", extends: ["//"], tags: ["lib"] },
      null,
      2,
    ) + "\n",
  "README.md": `# ${name}\n\n${purpose}\n\n## Public surface\n\n\`src/index.ts\` re-exports everything callers may use.${testing ? " Test helpers: `" + name + "/testing`." : ""}\n\n## Test\n\n\`\`\`bash\npnpm --filter ${name} test\n\`\`\`\n`,
  "AGENTS.md": `# ${name} — agent rules\n\nFollow docs/standards/package.md (ADR 0010): logic in \`src/core/\`, types and constants in\n\`src/contracts/\`, the public surface only in \`src/index.ts\`. No imports from \`services/\`, \`apps/\` or another\npackage's \`src/\`; no product literal (brand, locale list, URL) — expose a \`define*()\` factory instead.\n\n## PII\n\n| Data | Where | Notes |\n| --- | --- | --- |\n| none | — | — |\n`,
  "src/index.ts": `export * from "#contracts";\n`,
  "src/contracts/index.ts": `/** Types, interfaces and constants of ${name}: no runtime behaviour beyond constants. */\nexport {};\n`,
  "src/core/.gitkeep": "",
  ...(testing
    ? {
        "src/testing/index.ts": `/** Fakes, builders and fixtures for other packages' tests. */\nexport {};\n`,
      }
    : {}),
};
for (const [f, body] of Object.entries(files)) {
  console.log(`${dry ? "would write" : "write"} ${rel}/${f}`);
  if (dry) continue;
  mkdirSync(dirname(join(dir, f)), { recursive: true });
  writeFileSync(join(dir, f), body);
}
const globs = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8")
  .split("\n")
  .map((l) => /^\s+-\s+"([^"]+)"/.exec(l)?.[1])
  .filter(Boolean);
const covered = globs.some((g) => (g.endsWith("/*") ? dirname(rel) === g.slice(0, -2) : rel === g));
console.log(
  `\nnext:${covered ? "" : `\n  - add "${dirname(rel)}/*" to pnpm-workspace.yaml packages (not covered yet)`}\n  - pnpm install\n  - node tools/scripts/check-package-shape.mjs ${rel}`,
);
