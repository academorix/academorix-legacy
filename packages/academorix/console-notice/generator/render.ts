import { faceRaster } from "./pixel-face.ts";
import {
  besideEachOther,
  halfBlocks,
  onlyFill,
  rasterize,
  readShapes,
  type Raster,
  type Run,
} from "./svg.ts";

/** Where the generator reads from, relative to the repository root (named in the output's header). */
export const SOURCES: Readonly<
  Record<"logo" | "volt" | "graphite" | "catalogs" | "output", string>
> = {
  logo: "packages/academorix/brand/assets/logos/logo-en-dark.svg",
  volt: "packages/academorix/brand/assets/logos/symbol-volt.svg",
  graphite: "packages/academorix/brand/assets/logos/symbol-graphite.svg",
  catalogs: "packages/figentra/i18n/assets/lang",
  output: "packages/academorix/console-notice/src/core/notice.generated.ts",
};

/** The catalogue keys of the warning (every app's catalogue, `packages/figentra/i18n/assets/lang`). */
export const NOTICE_KEYS: Readonly<Record<keyof Text, string>> = {
  stop: "common.consoleNotice.stop",
  warning: "common.consoleNotice.warning",
};

/** The name the face spells beside the symbol. */
const NAME = "ACADEMORIX";
/** Pixel rows of the symbol and the slash (seven lines of half blocks). */
const MARK_ROWS = 14;
/**
 * The face's first pixel row: the lockup's name runs from 5.4 to 45 units below the slash's top, which
 * is rows 1.4 to 11.5 of 14; it starts on an even row so its cells fill whole lines.
 */
const NAME_TOP = 2;
/** Blank pixel columns between the slash and the name (the lockup's 11 units at this size). */
const NAME_GAP = 3;
/** Blank cells on the tile around the mark: left and right, and blank lines above and below. */
const PAD_CELLS = 2;
const PAD_LINES = 1;

export interface GeneratorInputs {
  /** The full lockup on dark (logo-en-dark.svg): the symbol and the slash in volt, the name in chalk. */
  readonly logo: string;
  /** symbol-volt.svg: its one fill is the volt the mark and the "STOP." line are drawn in. */
  readonly volt: string;
  /** symbol-graphite.svg: its one fill is the tile. */
  readonly graphite: string;
  /** Every catalogue by its file name without `.json` (`en`, `ar`, `pt-BR` …). */
  readonly catalogs: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

/** The colour of the lockup's name: its one fill that is not the volt. */
const nameColour = (logo: string, volt: string): string => {
  const others = new Set(readShapes(logo).map((s) => s.fill));
  others.delete(volt);
  const [colour] = others;
  if (others.size !== 1 || colour === undefined)
    throw new Error(`expected one name colour in the lockup, found ${others.size}`);
  return colour;
};

/**
 * The mark as lines of runs on the tile: the lockup's symbol and slash sampled from the artwork,
 * then the name in the lab's face, in the lockup's own colours.
 */
export function markLines(inputs: Pick<GeneratorInputs, "logo" | "volt">): Run[][] {
  const volt = onlyFill(inputs.volt);
  const symbol = rasterize(
    readShapes(inputs.logo).filter((s) => s.fill === volt),
    { rows: MARK_ROWS, samples: 8, threshold: 0.45 },
  );
  const face = faceRaster(NAME, nameColour(inputs.logo, volt));
  const name: Raster = {
    width: face.width,
    height: NAME_TOP + face.height,
    pixels: [
      ...Array.from({ length: NAME_TOP }, () => Array.from({ length: face.width }, () => null)),
      ...face.pixels,
    ],
  };
  const raster = besideEachOther([symbol, name], NAME_GAP);
  const pad = " ".repeat(PAD_CELLS);
  const blank = (): Run[] => [[" ".repeat(raster.width + 2 * PAD_CELLS), null]];
  const body = halfBlocks(raster).map((runs) => {
    const out: [string, string | null][] = runs.map(([text, colour]) => [text, colour]);
    const first = out[0];
    const last = out.at(-1);
    if (first && first[1] === null) first[0] = pad + first[0];
    else out.unshift([pad, null]);
    if (last && last[1] === null) last[0] += pad;
    else out.push([pad, null]);
    return out;
  });
  return [
    ...Array.from({ length: PAD_LINES }, blank),
    ...body,
    ...Array.from({ length: PAD_LINES }, blank),
  ];
}

interface Text {
  stop: string;
  warning: string;
}

const TEXT_FIELDS: readonly (keyof Text)[] = ["stop", "warning"];

const textOf = (catalog: Readonly<Record<string, unknown>>): Partial<Text> => {
  const out: Partial<Text> = {};
  for (const field of TEXT_FIELDS) {
    const value = catalog[NOTICE_KEYS[field]];
    if (typeof value === "string" && value.trim() !== "") out[field] = value;
  }
  return out;
};

/**
 * English (required, complete) and every other catalogue whose words differ from English. A
 * catalogue without the keys, or with English copied in, is left out: the helper falls back to English.
 */
export function noticeText(catalogs: GeneratorInputs["catalogs"]): Record<string, Partial<Text>> {
  const enCatalog = catalogs.en;
  if (!enCatalog) throw new Error("no English catalogue (en.json)");
  const en = textOf(enCatalog);
  if (en.stop === undefined || en.warning === undefined)
    throw new Error(`en.json lacks ${NOTICE_KEYS.stop} or ${NOTICE_KEYS.warning}`);
  const out: Record<string, Partial<Text>> = { en };
  for (const locale of Object.keys(catalogs).sort()) {
    const catalog = catalogs[locale];
    if (locale === "en" || !catalog) continue;
    const own = textOf(catalog);
    const differs: Partial<Text> = {};
    if (own.stop !== undefined && own.stop !== en.stop) differs.stop = own.stop;
    if (own.warning !== undefined && own.warning !== en.warning) differs.warning = own.warning;
    if (differs.stop !== undefined || differs.warning !== undefined) out[locale] = differs;
  }
  return out;
}

const literal = (value: unknown): string => JSON.stringify(value);

/** The whole generated module, byte for byte (the gen check compares it with the committed file). */
export function render(inputs: GeneratorInputs): string {
  const tile = onlyFill(inputs.graphite);
  const volt = onlyFill(inputs.volt);
  const lines = markLines(inputs);
  const text = noticeText(inputs.catalogs);
  const out: string[] = [];
  out.push(
    "// GENERATED by `pnpm --filter @academorix/console-notice gen` (generator/main.ts). Do not edit.",
    `// The mark is the symbol and slash of ${SOURCES.logo} sampled`,
    "// into half-block characters, then the name in the lab's block face (generator/pixel-face.ts), in the",
    "// lockup's colours; the tile is the fill of symbol-graphite.svg; the words are the",
    `// ${NOTICE_KEYS.stop} and ${NOTICE_KEYS.warning} keys of ${SOURCES.catalogs}/*.json.`,
    "// Change the artwork, the catalogues or the generator and run it again: generator/generate.test.ts",
    "// fails when this file and the generator disagree.",
    "",
    'import type { NoticeText } from "#contracts";',
    "",
    '/** The tile behind the mark and the "STOP." line: the brand\'s graphite. */',
    `export const TILE = ${literal(tile)};`,
    "",
    "/** The \"STOP.\" line's colour: the brand's volt. */",
    `export const VOLT = ${literal(volt)};`,
    "",
    "/** The mark, line by line: runs of [characters, colour] on the tile (`null`: blank cells only). */",
    "export const MARK_LINES: readonly (readonly (readonly [string, string | null])[])[] = [",
    ...lines.map((runs) => `  ${literal(runs)},`),
    "];",
    "",
    "/** The warning per catalogue with its own words; English is complete, any other language falls back to it. */",
    "export const NOTICE_TEXT: Readonly<Record<string, Partial<NoticeText>>> & {",
    "  readonly en: NoticeText;",
    "} = {",
    ...Object.entries(text).map(([locale, words]) => `  ${literal(locale)}: ${literal(words)},`),
    "};",
    "",
  );
  return out.join("\n");
}
