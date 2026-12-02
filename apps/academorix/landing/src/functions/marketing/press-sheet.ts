/**
 * The press kit's colour and type sheet (ACA-2341): one SVG page a designer or an editor can keep
 * beside an article, `public/press/academorix-colours-and-type.svg`, written by
 * `scripts/gen-press-sheet.mjs` from this module (`scripts/press-kit.test.mjs` fails when the file
 * is stale).
 *
 * Every value is read, never typed: each brand colour's HEX, RGB and OKLCH from
 * `brand-palette.ts` (the tokens' own OKLCH text), each face's families, weights, stack tokens and
 * licence from `brand-facts.ts`, and the wordmark is the logo file itself, nested as drawn. The
 * sheet carries no sentence (no words in pictures): brand names, codes and family names only,
 * which read the same in every language, so one file serves the English, Arabic and Russian kit.
 */
import { TYPE_FACES } from "./brand-facts.function";
import {
  BRAND_OKLCH,
  pairContrast,
  paletteEntry,
  type BrandColour,
} from "./brand-palette.function";
import {
  PRESS_TYPE_FACES,
  type PressTypeFace,
} from "../../constants/marketing/content/schema/land/company.constant";

/** Where the sheet is published (the press page's download card links here). */
export const PRESS_SHEET_HREF = "/press/academorix-colours-and-type.svg";

/** The brand colours in the order the press page's swatches show them, with their brand names. */
export const SHEET_SWATCHES: readonly { colour: BrandColour; name: string }[] = [
  { colour: "volt", name: "Volt" },
  { colour: "grass-volt", name: "Grass volt" },
  { colour: "night", name: "Night" },
  { colour: "graphite", name: "Graphite" },
  { colour: "chalk", name: "Chalk" },
  { colour: "paper", name: "Paper" },
];

/** The lime scale, light to dark, with its steps. */
export const SHEET_SCALE: readonly { colour: BrandColour; step: string }[] = [
  { colour: "volt-100", step: "100" },
  { colour: "volt-300", step: "300" },
  { colour: "volt", step: "500" },
  { colour: "grass-volt", step: "700" },
  { colour: "volt-900", step: "900" },
];

/** Each face's specimen: glyphs only, set in that face (Arabic right to left). */
const SPECIMEN: Record<
  PressTypeFace,
  { text: string; weight: string; italic?: boolean; rtl?: boolean }
> = {
  display: { text: "AaBb 0123", weight: "800", italic: true },
  sans: { text: "AaBb 0123", weight: "500" },
  endorse: { text: "AaBb 0123", weight: "500" },
  arabic: { text: "أبجد 0123", weight: "700", rtl: true },
  cyrillic: { text: "АаБб 0123", weight: "500" },
};

const W = 1600;
const H = 1132;
const M = 64;
const GAP = 16;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The ink that reads best on a ground: graphite or chalk, whichever contrasts more. */
const inkOn = (ground: BrandColour): BrandColour =>
  pairContrast("graphite", ground).ratio >= pairContrast("chalk", ground).ratio
    ? "graphite"
    : "chalk";

const hex = (c: BrandColour) => paletteEntry(c).hex;

/** A CSS font stack for one family, quoted, with a generic fallback (the generic alone if none). */
const stack = (family: string | undefined, mono = false) => {
  const generic = mono ? "ui-monospace, monospace" : "system-ui, sans-serif";
  return family === undefined ? generic : `'${family.replace(/'/g, "")}', ${generic}`;
};

const SANS = stack(TYPE_FACES.sans.families[0]);
const MONO = stack(TYPE_FACES.endorse.families[1] ?? TYPE_FACES.endorse.families[0], true);
const DISPLAY = stack(TYPE_FACES.display.families[0]);

function text(
  x: number,
  y: number,
  body: string,
  attrs: {
    font: string;
    size: number;
    weight?: string;
    fill: string;
    opacity?: number;
    anchor?: "start" | "end";
    italic?: boolean;
    rtl?: boolean;
  },
): string {
  const parts = [
    `x="${x}"`,
    `y="${y}"`,
    `font-family="${esc(attrs.font)}"`,
    `font-size="${attrs.size}"`,
    attrs.weight ? `font-weight="${attrs.weight}"` : "",
    attrs.italic ? `font-style="italic"` : "",
    `fill="${attrs.fill}"`,
    attrs.opacity !== undefined ? `fill-opacity="${attrs.opacity}"` : "",
    attrs.anchor === "end" ? `text-anchor="end"` : "",
    attrs.rtl ? `direction="rtl" xml:lang="ar"` : "",
  ].filter(Boolean);
  return `<text ${parts.join(" ")}>${esc(body)}</text>`;
}

/** The logo file nested at (x, y), `height` tall, its own drawing unchanged. */
function nestLogo(logoSvg: string, x: number, y: number, height: number): string {
  const open = logoSvg.match(/<svg\b[^>]*>/)?.[0] ?? "";
  const viewBox = open.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 420 64";
  const [, , vw, vh] = viewBox.split(/\s+/).map(Number);
  const width = Math.round((height * (vw ?? 420)) / (vh ?? 64));
  const inner = logoSvg
    .slice(logoSvg.indexOf(open) + open.length, logoSvg.lastIndexOf("</svg>"))
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .trim();
  return `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="${viewBox}" aria-hidden="true">${inner}</svg>`;
}

/**
 * The sheet as SVG text. `logoSvg` is the light wordmark file
 * (`public/press/logos/academorix-logo-light.svg`), nested as drawn.
 */
export function renderPressSheet(logoSvg: string): string {
  const paper = hex("paper");
  const ink = hex("graphite");
  const line = `stroke="${ink}" stroke-opacity="0.12"`;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Academorix">`,
    `<title>Academorix</title>`,
    `<rect width="${W}" height="${H}" fill="${paper}"/>`,
    nestLogo(logoSvg, M, 56, 48),
    text(W - M, 92, "HEX · RGB · OKLCH", {
      font: MONO,
      size: 16,
      fill: ink,
      opacity: 0.7,
      anchor: "end",
    }),
  );

  // The brand colours: each swatch with its ink sample, then name, token, HEX, RGB and OKLCH.
  const sw = (W - 2 * M - GAP * (SHEET_SWATCHES.length - 1)) / SHEET_SWATCHES.length;
  SHEET_SWATCHES.forEach((s, i) => {
    const e = paletteEntry(s.colour);
    const x = Math.round(M + i * (sw + GAP));
    const w = Math.round(sw);
    out.push(
      `<rect x="${x}" y="152" width="${w}" height="200" rx="16" fill="${e.hex}" ${line}/>`,
      text(x + 20, 328, "Aa", {
        font: DISPLAY,
        size: 56,
        weight: "800",
        italic: true,
        fill: hex(inkOn(s.colour)),
      }),
      text(x, 390, s.name, { font: SANS, size: 22, weight: "600", fill: ink }),
      text(x, 418, e.token, { font: MONO, size: 15, fill: ink, opacity: 0.7 }),
      text(x, 446, e.hex, { font: MONO, size: 15, fill: ink }),
      text(x, 470, `rgb(${e.rgb.join(" ")})`, { font: MONO, size: 15, fill: ink }),
      text(x, 494, BRAND_OKLCH[s.colour], { font: MONO, size: 15, fill: ink }),
    );
  });

  // The lime scale, light to dark, one band cut into steps.
  const bw = (W - 2 * M) / SHEET_SCALE.length;
  out.push(
    `<clipPath id="scale"><rect x="${M}" y="548" width="${W - 2 * M}" height="104" rx="16"/></clipPath>`,
  );
  out.push(`<g clip-path="url(#scale)">`);
  SHEET_SCALE.forEach((s, i) => {
    const x = Math.round(M + i * bw);
    out.push(
      `<rect x="${x}" y="548" width="${Math.ceil(bw)}" height="104" fill="${hex(s.colour)}"/>`,
    );
  });
  out.push(`</g>`);
  SHEET_SCALE.forEach((s, i) => {
    const x = Math.round(M + i * bw) + 20;
    const fill = hex(inkOn(s.colour));
    out.push(
      text(x, 592, s.step, { font: SANS, size: 20, weight: "600", fill }),
      text(x, 624, hex(s.colour), { font: MONO, size: 15, fill }),
    );
  });

  // The faces: a specimen in the face, its families and weights, its tokens and licence.
  const top = 692;
  const row = 72;
  PRESS_TYPE_FACES.forEach((key, i) => {
    const f = TYPE_FACES[key];
    const sp = SPECIMEN[key];
    const y = top + i * row;
    out.push(`<line x1="${M}" y1="${y}" x2="${W - M}" y2="${y}" ${line}/>`);
    const font = stack(f.families[0]);
    out.push(
      sp.rtl
        ? text(M, y + 50, sp.text, {
            font,
            size: 40,
            weight: sp.weight,
            fill: ink,
            anchor: "end",
            rtl: true,
          })
        : text(M, y + 50, sp.text, {
            font,
            size: 40,
            weight: sp.weight,
            italic: sp.italic,
            fill: ink,
          }),
      text(M + 456, y + 32, f.families.join(" · "), {
        font: SANS,
        size: 20,
        weight: "600",
        fill: ink,
      }),
      text(M + 456, y + 56, f.weights.join(" · "), {
        font: MONO,
        size: 15,
        fill: ink,
        opacity: 0.7,
      }),
      text(W - M, y + 32, f.tokens.join(" · "), {
        font: MONO,
        size: 15,
        fill: ink,
        opacity: 0.7,
        anchor: "end",
      }),
      text(W - M, y + 56, f.licence, { font: MONO, size: 15, fill: ink, anchor: "end" }),
    );
  });
  out.push(
    `<line x1="${M}" y1="${top + PRESS_TYPE_FACES.length * row}" x2="${W - M}" y2="${top + PRESS_TYPE_FACES.length * row}" ${line}/>`,
    text(M, H - 36, "academorix.com/press", { font: MONO, size: 15, fill: ink, opacity: 0.7 }),
    `</svg>`,
  );
  return `${out.join("\n")}\n`;
}
