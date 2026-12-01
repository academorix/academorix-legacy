#!/usr/bin/env node
// Static guard for the backend's memory (ACA-2096). All 45 services run in ONE Node process and
// Encore Cloud caps that container at 512 MiB. The libraries below are heavy (tens of MiB resident
// each) and each is used by one rarely-hit code path, so they must load on first use — through
// `import()` or `lazyRequire()` (services/platform/service-kit/lazy-require.ts) — never through a static
// `import … from "<package>"`: Encore's bundler hoists a static import of an external package to
// the top of the bundle, so it would load at startup whether or not the path ever runs.
//
// `import type` is fine (erased). Tests and scripts are not part of the backend bundle.
// The measured guard is packages/academorix/cli/src/core/scripts/check/check-backend-rss.script.mjs; this one is the cheap, per-change
// version that names the offending line.
//
//   node packages/academorix/cli/bin/academorix.mjs check lazy-imports [--root <repo root>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Package → what to do instead. */
export const HEAVY = {
  sharp: "services/platform/files/src/modules/images/functions/sharp-lazy.function.ts (loadSharp)",
  "heic-decode":
    "services/platform/files/src/modules/images/functions/sharp-lazy.function.ts (loadHeicDecode)",
  "@react-pdf/renderer": "packages/figentra/pdf/src/core/primitives.ts (reactPdf)",
  "@react-email/components":
    "packages/academorix/emails/src/core/react/react-email.ts (reactEmail)",
  ai: 'lazyRequire<typeof import("ai")>("ai") as in services/platform/ai/src/modules/ai/functions/engine.function.ts',
  "@ai-sdk/amazon-bedrock":
    "lazyRequire as in services/platform/ai/src/modules/ai/functions/engine.function.ts",
  "@ai-sdk/anthropic":
    "lazyRequire as in services/platform/ai/src/modules/ai/functions/engine.function.ts",
  "node-forge":
    "lazyRequire as in services/academorix/money/wallet/src/modules/wallet/drivers/apple-wallet.driver.ts",
  "@node-saml/node-saml":
    "lazyRequire as in services/platform/identity/accounts/src/modules/sso/actions/sso.action.ts",
  qrcode:
    "lazyRequire as in services/academorix/money/commerce/src/modules/pdf/functions/invoice-document.function.tsx",
  jsonwebtoken:
    "lazyRequire as in services/platform/support/src/modules/support_chat/queries/intercom.query.ts",
  "@better-auth/infra":
    "lazyRequire as in services/platform/identity/accounts/src/modules/identity/services/better-auth.service.ts",
};

const SKIP_DIRS = new Set([
  "node_modules",
  ".encore",
  "encore.gen",
  "dist",
  "build",
  "scripts",
  "__tests__",
]);
const isTest = (f) => /\.(test|spec)\.[cm]?[tj]sx?$/.test(f);

/** Static (value) imports and re-exports of a heavy package in `source`: [{ pkg, line }]. */
export function staticHeavyImports(source) {
  const found = [];
  // `import x from "p"`, `import { a } from "p"`, `import "p"`, `export { a } from "p"`, `export * from "p"`.
  // Not `import type …` / `export type …`, not `import("p")`.
  const re = /(^|\n)\s*(?:import|export)(?!\s+type\b)(?:\s+[^"';]*?\s+from)?\s*["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(source))) {
    const spec = m[2];
    const pkg = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
    const heavy = Object.hasOwn(HEAVY, spec) ? spec : Object.hasOwn(HEAVY, pkg) ? pkg : null;
    if (!heavy) continue;
    // A named-only `import { type A, type B } from "p"` is erased too.
    const stmt = m[0];
    const named = stmt.match(/\{([^}]*)\}/)?.[1];
    if (named && named.split(",").every((n) => !n.trim() || /^type\s/.test(n.trim()))) continue;
    found.push({ pkg: heavy, line: source.slice(0, m.index + m[1].length).split("\n").length });
  }
  return found;
}

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(path.join(dir, e.name));
    } else if (/\.[cm]?[tj]sx?$/.test(e.name) && !isTest(e.name) && !e.name.endsWith(".d.ts")) {
      yield path.join(dir, e.name);
    }
  }
}

export function scan(root) {
  const roots = [path.join(root, "services")];
  const pk = path.join(root, "packages");
  for (const scope of fs.existsSync(pk) ? fs.readdirSync(pk) : []) {
    const dir = path.join(pk, scope);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const p of fs.readdirSync(dir)) {
      const src = path.join(dir, p, "src");
      if (fs.existsSync(src)) roots.push(src);
    }
  }
  const out = [];
  for (const r of roots)
    for (const file of walk(r))
      for (const f of staticHeavyImports(fs.readFileSync(file, "utf8")))
        out.push({ file: path.relative(root, file), ...f });
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--root");
  const root =
    i >= 0
      ? path.resolve(process.argv[i + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const bad = scan(root);
  if (bad.length) {
    console.error(
      "check-lazy-imports: heavy libraries must load on first use, not at backend startup (ACA-2096):",
    );
    for (const b of bad)
      console.error(`  ${b.file}:${b.line} imports "${b.pkg}" statically — use ${HEAVY[b.pkg]}`);
    process.exit(1);
  }
  console.log("check-lazy-imports: no static import of a heavy library in the backend");
}
