#!/usr/bin/env node
/*
 * The cards inside outside assistants (MCP Apps, ACA-2727; Stackra ADR 0348 decision 2): builds the four
 * single-file bundles from src/mcp-apps (Stackra UI parts in the console's look) and writes them, with
 * their content-security policies, to services/academorix/assistant/src/modules/ai_consent/functions/mcp/apps/generated/bundles.ts, which
 * the MCP server serves as ui://academorix/<card>. The bundles are built here, by the console, never in
 * the AI service.
 *
 *   pnpm --filter @academorix/console mcp-apps:gen            build and write
 *   pnpm --filter @academorix/console mcp-apps:gen -- --check  no build: fails when an input changed since
 *                                                             the last build (the sources, the card model,
 *                                                             the CSS layers, the words, the versions of
 *                                                             the parts) or a bundle's CSP no longer
 *                                                             matches its inline script or style, or
 *                                                             its base64 spells a form the
 *                                                             company-name rule refuses (ACA-2952)
 *
 * Each bundle is one HTML file: one inline script (an IIFE), one inline style (fonts as data: URIs), and a
 * meta CSP that allows exactly those two by hash and nothing from anywhere else: default-src 'none',
 * img-src and font-src data: only, connect-src 'none', form-action 'none', base-uri 'none',
 * object-src 'none'. The card holds no data: it draws the card model of the one tool result its host
 * hands it.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

import { FORBIDDEN } from "../../landing/scripts/company-name-rule.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const consoleDir = join(here, "..");
const repo = join(consoleDir, "..", "..", "..");
const SRC = join(consoleDir, "src", "styles", "mcp-apps");
const OUT = join(
  repo,
  "services",
  "insights",
  "assistant",
  "mcp",
  "apps",
  "generated",
  "bundles.ts",
);
const LOCALES = join(repo, "packages", "figentra", "i18n", "assets", "lang");
const KINDS = ["kpis", "table", "chart", "approval"];
const PREFIX = "ai.mcpCard.";
const WORDS_ID = "virtual:mcp-card-words";

/** The packages whose version is part of what a bundle is made of. */
const PARTS = [
  "vite",
  "@vitejs/plugin-react",
  "@tailwindcss/vite",
  "tailwindcss",
  "react",
  "react-dom",
  "@stackra/ui",
  "@heroui/react",
  "@heroui/styles",
  "recharts",
  "@fontsource/barlow",
];

/** The files outside src/mcp-apps a bundle is made of (repo-relative). */
const EXTRA_INPUTS = [
  "apps/academorix/console/scripts/mcp-apps.mjs",
  "packages/figentra/theming/assets/css/stackra-bridge.css",
  "packages/academorix/domain/src/core/site/ai-mcp-cards.ts",
  "packages/academorix/brand/assets/css/tokens.css",
  "packages/figentra/theming/assets/css/theme.css",
  "packages/figentra/theming/assets/css/roles.css",
  "packages/figentra/theming/assets/css/surfaces.css",
];

const rel = (p) => relative(repo, p).split(sep).join("/");
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const cspHash = (s) => `'sha256-${createHash("sha256").update(s, "utf8").digest("base64")}'`;

/** The ai.mcpCard.* words of every catalogue, by catalogue code. */
function words() {
  const out = {};
  for (const f of readdirSync(LOCALES).sort()) {
    const m = /^([A-Za-z-]+)\.json$/.exec(f);
    if (!m || f.includes("coverage")) continue;
    const cat = JSON.parse(readFileSync(join(LOCALES, f), "utf8"));
    const picked = Object.fromEntries(
      Object.keys(cat)
        .filter((k) => k.startsWith(PREFIX))
        .sort()
        .map((k) => [k, cat[k]]),
    );
    if (Object.keys(picked).length) out[m[1]] = picked;
  }
  if (!out.en) throw new Error(`no ${PREFIX}* words in locales/en.json`);
  return out;
}

/** The installed version of a part, from the console's own node_modules (pnpm links each one there). */
function versionOf(name) {
  for (const base of [consoleDir, repo]) {
    const pkg = join(base, "node_modules", ...name.split("/"), "package.json");
    if (existsSync(pkg)) return JSON.parse(readFileSync(pkg, "utf8")).version;
  }
  throw new Error(`mcp-apps: ${name} is not installed for the console`);
}

/** One hash over everything a bundle is made of (no build needed to compute it). */
function inputHash(catalogues) {
  const h = createHash("sha256");
  const files = [
    ...readdirSync(SRC)
      .filter((f) => !/\.test\.tsx?$/.test(f))
      .map((f) => join(SRC, f)),
    ...EXTRA_INPUTS.map((p) => join(repo, p)),
  ].sort();
  for (const f of files) h.update(`${rel(f)}\n${readFileSync(f, "utf8")}\n`);
  h.update(JSON.stringify(catalogues));
  for (const p of PARTS) h.update(`${p}@${versionOf(p)}\n`);
  return h.digest("hex");
}

/** The policy of one bundle: its one script and one style by hash, nothing from outside. */
export function cardCsp(js, css) {
  return [
    "default-src 'none'",
    `script-src ${cspHash(js)}`,
    `style-src ${cspHash(css)}`,
    "img-src data:",
    "font-src data:",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");
}

export function cardHtml(js, css) {
  const script = js.replaceAll("</script", "<\\/script");
  const style = css.replaceAll("</style", "<\\/style");
  return [
    "<!doctype html>",
    '<html lang="en" dir="ltr">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${cardCsp(script, style)}">`,
    "<title>Academorix</title>",
    `<style>${style}</style>`,
    "</head>",
    '<body><div id="root"></div>',
    `<script>${script}</script>`,
    "</body>",
    "</html>",
  ].join("");
}

/** Whether a bundle's CSP still allows exactly its inline script and style. */
export function cspMatches(html) {
  const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1];
  const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1];
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  if (csp === undefined || style === undefined || script === undefined) return false;
  return csp === cardCsp(script, style);
}

/** One tailwind-variants for every part, as the console resolves it (vite.config.ts). */
function sharedTailwindVariants() {
  try {
    const own = realpathSync(join(consoleDir, "node_modules", "tailwind-variants"));
    const entry = join(own, "dist", "index.js");
    return existsSync(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Stackra's dist is one module per entry: its top-level `Object.assign` (compound parts),
 * `Object.freeze`, `createContext` and motion constants aren't marked pure, so nothing in it would be
 * tree-shaken and every card would carry the whole kit. This marks exactly those top-level
 * initialisers pure, only in that package, so a card keeps the parts it draws. A part that is used
 * keeps its initialiser, so nothing it needs is lost.
 */
const PURE_INIT =
  /^((?:export )?(?:const|let|var) [A-Za-z_$][\w$]* = )(?=(?:Object\.assign|Object\.freeze|createContext|motionTiming|motionEasing|defineIconRegistry)\()/gm;

export function markStackraPure(code) {
  return code.replace(PURE_INIT, "$1/* @__PURE__ */ ");
}

const stackraPure = {
  name: "mcp-card-stackra-pure",
  transform(code, id) {
    if (!/[\\/]@stackra[\\/]ui[\\/]dist[\\/].*\.mjs$/.test(id)) return null;
    return { code: markStackraPure(code), map: null };
  },
};

async function buildCard(kind, catalogues) {
  const vite = await import("vite");
  const react = (await import("@vitejs/plugin-react")).default;
  const tailwindcss = (await import("@tailwindcss/vite")).default;
  const tv = sharedTailwindVariants();
  const resolvedWords = `\0${WORDS_ID}`;
  const result = await vite.build({
    configFile: false,
    root: consoleDir,
    envDir: SRC,
    publicDir: false,
    logLevel: "warn",
    mode: "production",
    resolve: {
      conditions: ["academorix-source", ...vite.defaultClientConditions],
      alias: tv ? [{ find: /^tailwind-variants$/, replacement: tv }] : [],
      dedupe: ["react", "react-dom", "@heroui/react", "react-aria-components"],
    },
    plugins: [
      stackraPure,
      react(),
      tailwindcss(),
      {
        name: "mcp-card-words",
        resolveId: (id) => (id === WORDS_ID ? resolvedWords : null),
        load: (id) =>
          id === resolvedWords ? `export default ${JSON.stringify(catalogues)};` : null,
      },
    ],
    build: {
      write: false,
      minify: true,
      sourcemap: false,
      cssCodeSplit: false,
      modulePreload: false,
      reportCompressedSize: false,
      assetsInlineLimit: 10_000_000,
      rolldownOptions: {
        input: join(SRC, `entry-${kind}.tsx`),
        output: { format: "iife", entryFileNames: "card.js" },
      },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output ?? []);
  const chunks = outputs.filter((o) => o.type === "chunk");
  const styles = outputs.filter((o) => o.type === "asset" && o.fileName.endsWith(".css"));
  const others = outputs.filter(
    (o) => !(o.type === "chunk") && !(o.type === "asset" && o.fileName.endsWith(".css")),
  );
  if (chunks.length !== 1 || styles.length !== 1 || others.length)
    throw new Error(
      `${kind}: expected one script and one style, got ${outputs.map((o) => o.fileName).join(", ")}`,
    );
  const css =
    typeof styles[0].source === "string"
      ? styles[0].source
      : new TextDecoder().decode(styles[0].source);
  if (/url\((?!["']?data:)/.test(css))
    throw new Error(`${kind}: the style loads something from outside`);
  return cardHtml(chunks[0].code, css);
}

/** The gzip levels a bundle may be packed at, best first (no timestamp at any of them). */
export const PACK_LEVELS = [9, 8, 7, 6, 5, 4, 3, 2, 1];

/**
 * A bundle as the generated file keeps it: gzip in base64. Level 9 first; when its base64 happens to
 * spell something the company-name rule refuses (`FORBIDDEN`, apps/academorix/landing/scripts/company-name-rule.mjs,
 * ACA-2952: three letters between a slash and a plus read as a former form of the name), the next
 * level down, so the generated file passes the rule as written and the same HTML always gives the
 * same text. The level changes only the compression, never the HTML (its digest and size stay the
 * HTML's own).
 *
 * @param html - the card's single-file HTML
 * @param forbidden - what the base64 may never spell (the rule's `FORBIDDEN`; a test passes its own)
 * @returns the gzip of `html`, in base64, at the first level whose text `forbidden` does not match
 * @throws when every level spells something `forbidden` matches
 */
export function packed(html, forbidden = FORBIDDEN) {
  const raw = Buffer.from(html, "utf8");
  for (const level of PACK_LEVELS) {
    const gz = gzipSync(raw, { level }).toString("base64");
    if (!forbidden.test(gz)) return gz;
  }
  throw new Error("mcp-apps: every gzip level spells a form the company-name rule refuses");
}

/**
 * The HTML of a packed bundle.
 *
 * @param gz - the bundle as `packed` wrote it (gzip in base64)
 * @returns the card's HTML
 */
export const unpacked = (gz) => gunzipSync(Buffer.from(gz, "base64")).toString("utf8");

function write(bundles, inputs) {
  const lines = [
    "// Generated by apps/academorix/console/scripts/mcp-apps.mjs from apps/academorix/console/src/styles/mcp-apps (ACA-2727) - do not edit.",
    "// `pnpm --filter @academorix/console mcp-apps:gen` rewrites it; `-- --check` proves it is current.",
    "// The cards inside outside assistants (MCP Apps): one single-file bundle per card, gzip in base64,",
    "// served as ui://academorix/<card> by ../resources.ts. Each holds no data; its CSP is in its own <meta>.",
    'import type { McpCardKind } from "@academorix/domain";',
    "",
    "export interface McpAppBundle {",
    "  /** The HTML, gzip-compressed, in base64. */",
    "  gz: string;",
    "  /** SHA-256 of the HTML (hex). */",
    "  sha256: string;",
    "  /** The HTML's size in bytes. */",
    "  bytes: number;",
    "}",
    "",
    `export const MCP_APP_INPUTS = ${JSON.stringify(inputs)};`,
    "",
    "export const MCP_APP_BUNDLES: Readonly<Record<McpCardKind, McpAppBundle>> = {",
    ...KINDS.map(
      (k) =>
        `  ${k}: { gz: ${JSON.stringify(packed(bundles[k]))}, sha256: ${JSON.stringify(sha256(bundles[k]))}, bytes: ${Buffer.byteLength(bundles[k], "utf8")} },`,
    ),
    "};",
    "",
  ];
  writeFileSync(OUT, lines.join("\n"));
}

async function main() {
  const check = process.argv.includes("--check");
  const catalogues = words();
  const inputs = inputHash(catalogues);
  if (check) {
    const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
    const recorded = /export const MCP_APP_INPUTS = "([0-9a-f]{64})";/.exec(current)?.[1];
    const problems = [];
    if (recorded !== inputs) problems.push("an input changed since the bundles were built");
    for (const k of KINDS) {
      const m = new RegExp(
        `^  ${k}: \\{ gz: "([A-Za-z0-9+/=]+)", sha256: "([0-9a-f]{64})"`,
        "m",
      ).exec(current);
      const html = m ? unpacked(m[1]) : "";
      if (m && sha256(html) !== m[2]) problems.push(`${k}: the bundle's digest doesn't match it`);
      if (m && FORBIDDEN.test(m[1]))
        problems.push(`${k}: the bundle's base64 spells a form the company-name rule refuses`);
      if (!html || !cspMatches(html))
        problems.push(`${k}: the bundle is missing or its CSP doesn't match it`);
    }
    if (problems.length) {
      console.error(
        `mcp-apps: ${rel(OUT)} is out of date (${problems.join("; ")}).\n  Run: pnpm --filter @academorix/console mcp-apps:gen`,
      );
      process.exit(1);
    }
    console.log("mcp-apps: the card bundles are current");
    return;
  }
  const bundles = {};
  for (const k of KINDS) {
    bundles[k] = await buildCard(k, catalogues);
    if (!cspMatches(bundles[k])) throw new Error(`${k}: CSP does not match the bundle`);
    console.log(`mcp-apps: ${k} ${(Buffer.byteLength(bundles[k], "utf8") / 1024).toFixed(0)} KiB`);
  }
  write(bundles, inputs);
  console.log(`mcp-apps: wrote ${rel(OUT)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]))
  await main();
