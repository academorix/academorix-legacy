#!/usr/bin/env node
/**
 * The surface ladder guard (docs/standards/ui.md "Surfaces", "On the landing"; owner, 19 and 28 Nov
 * 2026: "why is each not in a card or container with a white background? Scan all sections and
 * components"). It fails, in every hand-written landing stylesheet and component:
 *
 *   grey-token   a grey fill token used anywhere (`var(--surface-secondary)`, `var(--surface-tertiary)`,
 *                `var(--default)`; the classes `bg-surface-secondary`, `bg-surface-tertiary`,
 *                `bg-default`): a cell, band, picture ground or hover inside a surface is the tint
 *                (`--ld-tint`, `--ld-tint-strong`, `--ld-hover`, `--ld-pressed`), never grey;
 *   grey-hover   a hover, pressed or active fill mixed from the text colour (`color-mix(... var(--foreground)
 *                N%, transparent)`, `hover:bg-foreground/N`): hover is the surface tint, never grey;
 *   tray-bezel   a product frame's `fr-tray` that draws a ring of the ground (a box-shadow spread of 2 px
 *                or more) or pads its holder: the tray draws nothing extra;
 *   ground-rule  a group framed top and bottom by hairlines (`border-block: 1px solid var(--separator |
 *                --border)`) with no surface fill: a content group ruled on the page's ground is a
 *                `ListGroup` / `Surface` instead;
 *   brand-band   a `data-ld-lime-slab` written outside the kit's `BrandBand`: the one full-bleed colour
 *                band is recognised by its shared component.
 *
 * Declaring a theme token (`--surface-secondary: oklch(...)`) is not a use. Generated captures (a file
 * that starts with the `GENERATED` banner) are the app's own screens inside a frame and keep the app's
 * colours. There is no allow list.
 *
 *   node scripts/check-surfaces.mjs            (from apps/web: styles, components, app)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { parse } from "postcss";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** A file written by a generator, never by hand. */
export const isGenerated = (text) => /^\s*(\/\*|\/\/)\s*GENERATED\b/.test(text);

const GREY_VAR = /var\(\s*--(surface-secondary|surface-tertiary|default)\s*[,)]/;
const GREY_MIX =
  /color-mix\(\s*in\s+ok\w+\s*,\s*var\(--(foreground|ink|muted|chalk)\)\s*\d+(\.\d+)?%\s*,\s*transparent\s*\)/;
const STATE_SELECTOR = /:hover|:active|\[data-hovered|\[data-pressed|\[data-hover/;
const HAIRLINE = /^1px\s+solid\s+var\(--(separator|border)\)$/;
const SURFACE_FILL = /var\(--(surface|ld-frame-ground)\)/;

/**
 * Problems in one stylesheet's text: `{ rule, line, selector, text }`.
 * @param {string} css
 */
export function checkCss(css) {
  if (isGenerated(css)) return [];
  const out = [];
  const root = parse(css);
  root.walkDecls((d) => {
    const rule = d.parent && d.parent.type === "rule" ? d.parent : null;
    const selector = rule ? rule.selector : "";
    const line = d.source?.start?.line ?? 0;
    if (!d.prop.startsWith("--surface-") && d.prop !== "--default" && GREY_VAR.test(d.value)) {
      out.push({ rule: "grey-token", line, selector, text: `${d.prop}: ${d.value}` });
    }
    if (
      /^background(-color)?$/.test(d.prop) &&
      STATE_SELECTOR.test(selector) &&
      GREY_MIX.test(d.value)
    ) {
      out.push({ rule: "grey-hover", line, selector, text: `${d.prop}: ${d.value}` });
    }
    if (selector.includes("fr-tray")) {
      const ring = d.prop === "box-shadow" && /\b0 0 0 ([2-9]|\d{2,})px\b/.test(d.value);
      const pad = d.prop.startsWith("padding") && selector.includes(":has(.fr-tray)");
      if (ring || pad)
        out.push({ rule: "tray-bezel", line, selector, text: `${d.prop}: ${d.value}` });
    }
    if (d.prop === "border-block" && HAIRLINE.test(d.value.trim()) && rule) {
      const filled = rule.nodes.some(
        (n) =>
          n.type === "decl" && /^background(-color)?$/.test(n.prop) && SURFACE_FILL.test(n.value),
      );
      if (!filled) out.push({ rule: "ground-rule", line, selector, text: `${d.prop}: ${d.value}` });
    }
  });
  return out;
}

const GREY_CLASS = /(?<![\w-])(?:[\w-]+:)*bg-(surface-secondary|surface-tertiary|default)(?![\w-])/;
const GREY_HOVER_CLASS =
  /(?<![\w-])(?:hover|active|data-\[hovered\]|data-\[pressed\]):bg-foreground\/\d+/;
const GREY_STRING = /var\(--(surface-secondary|surface-tertiary)\)/;

/**
 * Problems in one component's text. `file` is the path relative to apps/web.
 * @param {string} text
 * @param {string} file
 */
export function checkTsx(text, file) {
  if (isGenerated(text)) return [];
  const out = [];
  const lines = text.split("\n");
  lines.forEach((l, i) => {
    const line = i + 1;
    if (GREY_CLASS.test(l) || GREY_STRING.test(l)) {
      out.push({ rule: "grey-token", line, selector: "", text: l.trim() });
    }
    if (GREY_HOVER_CLASS.test(l))
      out.push({ rule: "grey-hover", line, selector: "", text: l.trim() });
    if (
      /data-ld-lime-slab=/.test(l) &&
      file.split(sep).join("/") !== "components/land/kit/brand-band.tsx"
    ) {
      out.push({ rule: "brand-band", line, selector: "", text: l.trim() });
    }
  });
  return out;
}

function walk(dir, exts, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, exts, files);
    else if (exts.some((e) => name.endsWith(e))) files.push(p);
  }
  return files;
}

/** Every problem under apps/web (styles, components, app). */
export function scan(web = WEB) {
  const out = [];
  for (const f of walk(join(web, "styles"), [".css"])) {
    for (const p of checkCss(readFileSync(f, "utf8"))) out.push({ file: relative(web, f), ...p });
  }
  for (const top of ["components", "app"]) {
    for (const f of walk(join(web, top), [".tsx", ".ts"])) {
      const rel = relative(web, f);
      for (const p of checkTsx(readFileSync(f, "utf8"), rel)) out.push({ file: rel, ...p });
    }
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = scan();
  if (problems.length) {
    for (const p of problems) {
      console.error(
        `${p.file}:${p.line}  ${p.rule}  ${p.selector ? `${p.selector}  ` : ""}${p.text}`,
      );
    }
    console.error(
      `\ncheck-surfaces: ${problems.length} problem(s). The surface ladder (docs/standards/ui.md "Surfaces"): content groups on the surface (kit/surface.tsx), the tint inside a surface (--ld-tint, --ld-hover), no grey, no tray bezel, the lime band through BrandBand.`,
    );
    process.exit(1);
  }
  console.log("check-surfaces: ok");
}
