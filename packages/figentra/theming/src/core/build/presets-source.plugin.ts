/*
 * Build-time: turn the vendored upstream preset stylesheet (`assets/vendor/heroui/theme-presets.css`,
 * Apache-2.0, see LICENSES/) into one colour-only JSON per Colour Preset, keyed by its neutral
 * Product Name. Modifications (recorded in assets/LICENSES/NOTICE): `--radius` / `--field-radius`
 * removed, `--chart-*` (relative-colour syntax) removed, every `color-mix()` resolved to a
 * concrete oklch value (native has no color-mix), presets renamed.
 */

import { formatOklch, mixOklab, parseColor, type Oklch } from "../color";
import { UPSTREAM_TO_PRODUCT } from "../presets/map";

export interface PresetFile {
  id: string;
  light: Record<string, string>;
  dark: Record<string, string>;
}

const DROPPED = /^(radius|field-radius|chart-\d+)$/;

function evalValue(raw: string, vars: Map<string, Oklch>): Oklch | null {
  const v = raw.replace(/\s+/g, " ").trim();
  const ref = /^var\(--([a-z0-9-]+)\)$/.exec(v);
  if (ref) return vars.get(ref[1]!) ?? null;
  const mix =
    /^color-mix\( ?in oklab, ?(oklch\([^)]*\)) ([\d.]+)%, ?(oklch\([^)]*\)|transparent) ?([\d.]+)?%? ?\)$/.exec(
      v,
    );
  if (mix) {
    const a = parseColor(mix[1]!);
    const b = mix[3] === "transparent" ? "transparent" : parseColor(mix[3]!);
    if (!a || !b) return null;
    const pa = Number(mix[2]);
    const pb = mix[4] === undefined ? 100 - pa : Number(mix[4]);
    return mixOklab(a, pa, b, pb);
  }
  return parseColor(v);
}

function parseBlock(body: string): Record<string, string> {
  const vars = new Map<string, Oklch>();
  const out: Record<string, string> = {};
  const clean = body.replace(/\/\*[\s\S]*?\*\//g, "");
  // Declarations end at `;` at paren depth 0.
  let depth = 0;
  let cur = "";
  const decls: string[] = [];
  for (const ch of clean) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === ";" && depth === 0) {
      decls.push(cur);
      cur = "";
    } else cur += ch;
  }
  for (const d of decls) {
    const i = d.indexOf(":");
    const name = d.slice(0, i).trim();
    if (!name.startsWith("--")) continue;
    const key = name.slice(2);
    if (DROPPED.test(key)) continue;
    const value = evalValue(d.slice(i + 1), vars);
    if (!value) throw new Error(`preset value not understood: ${d.trim()}`);
    vars.set(key, value);
    out[key] = formatOklch(value);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

export function presetsFromCss(css: string): PresetFile[] {
  const files = new Map<string, PresetFile>();
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    const sel = m[1]!.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    const name = /data-design-theme="([a-z]+)"/.exec(sel)?.[1];
    if (!name) continue;
    const id = UPSTREAM_TO_PRODUCT[name];
    if (!id) throw new Error(`unmapped upstream preset: ${name}`);
    const file = files.get(id) ?? { id, light: {}, dark: {} };
    const mode = sel.includes(":not(.dark)") ? "light" : "dark";
    file[mode] = parseBlock(m[2]!);
    files.set(id, file);
  }
  return [...files.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export const renderPresetJson = (p: PresetFile): string => `${JSON.stringify(p, null, 2)}\n`;
