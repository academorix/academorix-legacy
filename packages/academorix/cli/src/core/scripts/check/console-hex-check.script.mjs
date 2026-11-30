#!/usr/bin/env node
// Console colours come from the theme (ACA-167, apps/academorix/docs/src/internal/standards/ui.md): a hex literal in
// apps/academorix/console/src fails `pnpm --filter @academorix/console lint` unless its file is on the
// allow-list below, which holds only four kinds of file:
//   - colour-picker defaults (the value a picker shows before one is chosen);
//   - studio canvas paint (pitch, markers and exports drawn on a canvas, SVG or print page,
//     where a CSS variable does not reach);
//   - brand swatches (the academy brand presets offered at onboarding);
//   - social icons (the providers' own brand colours).
// Comments are not scanned (an issue number such as "#185" is not a colour). Tests are skipped.
//
//   node packages/academorix/cli/bin/academorix.mjs check console-hex-check [--root <repo root>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const KINDS = [
  "colour-picker default",
  "studio canvas paint",
  "brand swatch",
  "social icon",
];

/** Path under apps/academorix/console/src (a file, or a folder ending in "/") → why it may hold hex. */
export const ALLOW = {
  "components/studio/": "studio canvas paint",
  "components/platform/swatch-picker.tsx": "colour-picker default",
  "components/onboarding/academy-journey.tsx": "colour-picker default",
  "components/dashboard/settings/branding-editor/controls.tsx": "colour-picker default",
  "components/onboarding/brand-swatches.ts": "brand swatch",
  "components/auth/social-icons.tsx": "social icon",
};

const HEX =
  /(?<![&\w/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])/g;

/** `source` with comments blanked (line numbers kept). Strings that contain "//" (URLs) survive. */
export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\/])\/\/[^\n]*/g, (m, lead) => lead + " ".repeat(m.length - lead.length));
}

/** Hex colour literals in `source`, outside comments: [{ hex, line }]. */
export function hexLiterals(source) {
  const text = stripComments(source);
  const out = [];
  let m;
  HEX.lastIndex = 0;
  while ((m = HEX.exec(text)))
    out.push({ hex: m[0], line: text.slice(0, m.index).split("\n").length });
  return out;
}

/** The allow-list entry covering `rel` (a path under src/), or null. */
export function allowedBy(rel, allow = ALLOW) {
  for (const [p, kind] of Object.entries(allow))
    if (p.endsWith("/") ? rel.startsWith(p) : rel === p) return { path: p, kind };
  return null;
}

function* walk(dir, base = dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, base);
    else if (/\.(tsx?|css)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name))
      yield path.relative(base, p).split(path.sep).join("/");
  }
}

/** Hex literals outside the allow-list: [{ file, line, hex }]. */
export function scan(root, allow = ALLOW) {
  const src = path.join(root, "apps/academorix/console/src");
  const out = [];
  for (const rel of walk(src)) {
    if (allowedBy(rel, allow)) continue;
    for (const h of hexLiterals(fs.readFileSync(path.join(src, rel), "utf8")))
      out.push({ file: `apps/academorix/console/src/${rel}`, ...h });
  }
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
      "console-hex-check: use a theme token (bg-surface, text-muted, var(--accent) …), not a hex colour (ACA-167):",
    );
    for (const b of bad) console.error(`  ${b.file}:${b.line} ${b.hex}`);
    console.error(
      `Only ${KINDS.join(", ")} files may hold hex; add one to ALLOW in packages/academorix/cli/src/core/scripts/check/console-hex-check.script.mjs with its kind.`,
    );
    process.exit(1);
  }
  console.log("console-hex-check: ok");
}
