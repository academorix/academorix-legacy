#!/usr/bin/env node
/*
 * The Academorix AI look (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI"): AI is drawn with the brand AI
 * mark (`AiMark` / `AiAction` in src/components/platform), never a stock sparkle. This fails on a
 * sparkle icon in an AI component: a `Sparkles` / `Sparkle` / `WandSparkles` import from
 * lucide or @gravity-ui/icons, the SF Symbol "sparkles" or the Material symbol "auto_awesome".
 * A sparkle elsewhere (a "What's new" or marketing glyph) is not AI and is not checked.
 *
 *   node scripts/check-ai-mark.mjs          (also part of `pnpm lint`)
 *   node scripts/check-ai-mark.mjs --root <dir>   (scan another tree; the tests plant a sparkle)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SPARKLE_IMPORT =
  /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'](?:lucide-react(?:-native)?|@gravity-ui\/icons)["']/g;
const SPARKLE_NAME = /\b(Sparkles|Sparkle|WandSparkles|SparklesIcon)\b/;
const SYMBOL = /["'](sparkles(?:\.[a-z.]+)?|auto_awesome)["']/;

/** Every stock-sparkle use in one source, as `{ line, what }`. */
export function findSparkles(src) {
  const out = [];
  const lineOf = (i) => src.slice(0, i).split("\n").length;
  for (const m of src.matchAll(SPARKLE_IMPORT)) {
    const name = m[1].match(SPARKLE_NAME);
    if (name) out.push({ line: lineOf(m.index), what: `${name[1]} icon import` });
  }
  src.split("\n").forEach((l, i) => {
    const s = l.match(SYMBOL);
    if (s && !/^\s*(\*|\/\/)/.test(l)) out.push({ line: i + 1, what: `symbol "${s[1]}"` });
  });
  return out;
}

/** Whether a source path (relative to src/, `/`-separated) is an AI component. */
export function isAiComponent(rel) {
  return (
    /(^|\/)(ai|assistant)\//.test(rel) ||
    /(^|\/)ai-[\w-]+\.tsx?$/.test(rel) ||
    /-ai\.tsx?$/.test(rel) ||
    AI_FILES.has(rel)
  );
}

/** AI entry points that live in a shared file. */
const AI_FILES = new Set([
  "components/dashboard/shell.tsx",
  "components/dashboard/settings/registry.ts",
  "components/dashboard/help/page-help.tsx",
  "components/studio/board-editor.tsx",
  "components/platform/command-center/command-center.tsx",
  "components/platform/command-center/use-commands.tsx",
  "components/onboarding/guide-panel.tsx",
  "components/onboarding/academy-journey.tsx",
]);

function main() {
  const at = process.argv.indexOf("--root");
  const custom = at > 0 ? process.argv[at + 1] : undefined;
  const src = custom ?? fileURLToPath(new URL("../src", import.meta.url));
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) files.push(p);
    }
  };
  walk(src);
  const problems = [];
  for (const f of files) {
    const rel = relative(src, f).split(sep).join("/");
    if (!isAiComponent(rel)) continue;
    for (const p of findSparkles(readFileSync(f, "utf8")))
      problems.push(`src/${rel}:${p.line} ${p.what}`);
  }
  if (!custom)
    for (const f of AI_FILES)
      if (!existsSync(join(src, f))) problems.push(`check-ai-mark: listed file src/${f} is gone`);
  if (problems.length) {
    console.error(
      "A stock sparkle in an AI component — use AiMark / AiAction (apps/academorix/help/src/internal/standards/ui.md):",
    );
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(
    `check-ai-mark: ${files.filter((f) => isAiComponent(relative(src, f).split(sep).join("/"))).length} AI files, no stock sparkle.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
