#!/usr/bin/env node
/*
 * Ops: no hex colour literal outside the token files (ui.md "Tokens only": no hex, rgb or
 * arbitrary colour outside token files and charts). The console enforces it with
 * `check-platform.mjs`; this is the same rule for the Ops app, with its exceptions listed here,
 * each with its reason.
 *
 *   node scripts/check-hex.mjs            (part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));

/** Exceptions: a file where a colour is DATA, not chrome. */
export const ALLOWED = {
  // A starter template names its colour (green, violet…); its miniature in the template list and
  // editor draws that named colour. The value is the template's content, not a theme colour.
  "src/functions/templates-view.function.ts": "the swatch value of each named template colour",
};

const HEX = /(?<![\w&])#[0-9a-fA-F]{6}\b|(?<![\w&])#[0-9a-fA-F]{3}\b(?![\w-])/;
const strip = (s) => s.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "");

export function offenders(root = join(here, "src")) {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mts)$/.test(n) && !/\.test\./.test(n)) {
        const rel = relative(here, p).split(sep).join("/");
        if (!(rel in ALLOWED) && HEX.test(strip(readFileSync(p, "utf8")))) out.push(rel);
      }
    }
  };
  walk(root);
  return out.sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const bad = offenders();
  if (bad.length) {
    console.error(
      `check-hex: ${bad.length} file(s) with a hex colour (use theme tokens):\n  ${bad.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log("check-hex: ok");
}
