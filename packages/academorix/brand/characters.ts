/**
 * The ready-made athlete characters (owner decision, 15 Nov 2026; backlog AC-1 / AC-2): 32 drawn
 * children in the plain product kit (near-black navy with white trim, no crest, no brand colour),
 * so the same picture is right for every academy and for white label. The academy's colours show
 * on the card frame and the avatar ring, never on the shirt.
 *
 * This file is the key-to-file map: which id exists, which crops exist, and where each crop's file
 * lives under `assets/characters/` (`./assets/*` export). Web and native both read it:
 *  - web (console, landing, email): `characterAssetPath()` / `characterAssetSpecifier()` give the
 *    file's place in the package, for a bundler URL or a static copy;
 *  - native (mobile): Metro needs a literal `require()` per file, so the app keeps one generated
 *    table keyed by `CHARACTER_IDS` x `CHARACTER_CROPS`; `characterAssetPath()` is its source of
 *    truth and `missingCharacterFiles()` the check that a copied pack is whole.
 *
 * The images come from the design lane's product pack (`imagery/cast-v2/product-pack/`:
 * `full/<id>.webp`, `head/<id>.webp`, `head/<id>@256.webp`, `manifest.json`). The pack is copied
 * here as is; `parseCharacterManifest()` checks its manifest against this list before it is used.
 * Alt text comes from the manifest; a child's name never appears in a file name or in analytics.
 *
 * The id list is the same as `AVATAR_CHARACTERS` in `@academorix/domain` (avatar-config.ts; a test
 * there keeps the two equal). Append-only: never rename, reorder or reuse an id, since a stored
 * choice names it and the files are keyed by it. No photo is involved in a ready character.
 */

/** The 32 character ids, in the cast's order (`imagery/cast-v2/CAST.tsv`, `char-lib-<id>`). */
export const CHARACTER_IDS = [
  "omar",
  "salma",
  "yusuf",
  "mariam",
  "kofi",
  "sara",
  "adam",
  "reem",
  "arjun",
  "mei",
  "khalid",
  "dana",
  "faris",
  "jude",
  "tariq",
  "amal",
  "samir",
  "nadia",
  "leo",
  "zara",
  "hamza",
  "yara",
  "ilyas",
  "farah",
  "musa",
  "noura",
  "lina",
  "zayd",
  "maya",
  "hana",
  "idris",
  "layla",
] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];

/**
 * The crops of every character. All are transparent WebP.
 *  - `full`: the whole cut-out, for the player card and other large places;
 *  - `head`: a square head-and-shoulders crop, for avatars at 64 px and up and for chips on a
 *    high-density screen;
 *  - `head256`: the same crop at 256, for list rows and avatars under 64 px.
 */
export const CHARACTER_CROPS = {
  full: { dir: "full", suffix: "", width: 768, height: 1152 },
  head: { dir: "head", suffix: "", width: 512, height: 512 },
  head256: { dir: "head", suffix: "@256", width: 256, height: 256 },
} as const;
export type CharacterCrop = keyof typeof CHARACTER_CROPS;

/** The folder of the pack inside the package (served through the `./assets/*` export). */
export const CHARACTER_ASSET_DIR = "assets/characters";

/** The pack's manifest file, beside the crops. */
export const CHARACTER_MANIFEST_PATH = `${CHARACTER_ASSET_DIR}/manifest.json`;

const IDS: ReadonlySet<string> = new Set(CHARACTER_IDS);

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === "string" && IDS.has(value);
}

/** The crop's file name, relative to the pack folder: `head/omar@256.webp`. */
export function characterFile(id: CharacterId, crop: CharacterCrop): string {
  const c = CHARACTER_CROPS[crop];
  return `${c.dir}/${id}${c.suffix}.webp`;
}

/** The crop's place inside the package: `assets/characters/head/omar@256.webp`. */
export function characterAssetPath(id: CharacterId, crop: CharacterCrop): string {
  return `${CHARACTER_ASSET_DIR}/${characterFile(id, crop)}`;
}

/** The crop as a package specifier for a bundler: `@academorix/brand/assets/characters/…`. */
export function characterAssetSpecifier(id: CharacterId, crop: CharacterCrop): string {
  return `@academorix/brand/${characterAssetPath(id, crop)}`;
}

/** The crop to draw for an avatar of `px` CSS pixels: the 256 file covers up to 128 at 2x. */
export function characterCropForSize(px: number): CharacterCrop {
  return px <= 128 ? "head256" : "head";
}

/** Every file of the pack, relative to the pack folder, in id then crop order. */
export function characterFiles(): string[] {
  const crops = Object.keys(CHARACTER_CROPS) as CharacterCrop[];
  return CHARACTER_IDS.flatMap((id) => crops.map((crop) => characterFile(id, crop)));
}

/** The files of the pack that `present` (paths relative to the pack folder) does not hold. */
export function missingCharacterFiles(present: Iterable<string>): string[] {
  const have = new Set(present);
  return characterFiles().filter((file) => !have.has(file));
}

/** One character as the pack's manifest describes it. */
export interface CharacterManifestEntry {
  id: CharacterId;
  /** The sport the character is dressed for (a kit detail only; every character suits every academy). */
  sport: string;
  /** The age band the drawing reads as, as the design lane wrote it (for example "8-11"). */
  ageBand: string;
  /** The picture's alt text in English: what it shows, never a child's name (AC-9). */
  alt: string;
  /**
   * The same alt text in other languages, keyed by locale (`ar`, `ru`, `pt-BR` …), when the design
   * lane's manifest carries them. `characterAlt()` falls back to `alt` for a missing locale.
   */
  altByLocale?: Partial<Record<string, string>>;
}

/**
 * Whether a piece of text names one of the cast (`Omar`, `layla` …) as a whole word. The cast ids
 * are children's first names, so alt text, a file name or an analytics label that carries one would
 * read as a child's name (AC-9): the manifest's alt text must describe the picture instead.
 */
export function mentionsCastName(value: string): boolean {
  const words = value.toLowerCase().split(/[^a-z]+/);
  return words.some((w) => IDS.has(w));
}

/**
 * The character's alt text for `locale`: the exact locale, then its language (`pt` for `pt-BR`),
 * then the English `alt`. Never a child's name; the parser refused any that names the cast.
 */
export function characterAlt(entry: CharacterManifestEntry, locale: string): string {
  const by = entry.altByLocale;
  if (by) {
    const exact = by[locale];
    if (exact) return exact;
    const lang = by[locale.split("-")[0] ?? locale];
    if (lang) return lang;
  }
  return entry.alt;
}

export type CharacterManifestResult =
  | { ok: true; characters: CharacterManifestEntry[] }
  | { ok: false; reason: string };

const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,4})?$/;

/** The optional localised alt texts: each a known-shaped locale and a short text, or undefined when bad. */
function readAltByLocale(value: unknown): Partial<Record<string, string>> | null | undefined {
  if (value === undefined) return null;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const out: Partial<Record<string, string>> = {};
  for (const [locale, alt] of Object.entries(value as Record<string, unknown>)) {
    if (!LOCALE.test(locale) || !text(alt, 200) || mentionsCastName(alt)) return undefined;
    out[locale] = alt;
  }
  return out;
}

/**
 * Checks the design lane's `manifest.json` against this map before the pack is used: `count`
 * equals 32, every listed id is known and appears once, every id of the list is present, and each
 * entry carries a sport, an age band and alt text. Alt text (and any localised alt) that names one
 * of the cast is refused (AC-9): it describes the picture, never a child's name. Answers the
 * entries in the order of `CHARACTER_IDS`, so callers never depend on the manifest's own order.
 */
export function parseCharacterManifest(value: unknown): CharacterManifestResult {
  if (typeof value !== "object" || value === null) return { ok: false, reason: "not an object" };
  const raw = value as { count?: unknown; characters?: unknown };
  if (raw.count !== CHARACTER_IDS.length)
    return { ok: false, reason: `count is not ${CHARACTER_IDS.length}` };
  if (!Array.isArray(raw.characters)) return { ok: false, reason: "no characters list" };
  const byId = new Map<CharacterId, CharacterManifestEntry>();
  for (const entry of raw.characters as unknown[]) {
    if (typeof entry !== "object" || entry === null) return { ok: false, reason: "bad entry" };
    const e = entry as Record<string, unknown>;
    if (!isCharacterId(e.id)) return { ok: false, reason: `unknown id ${String(e.id)}` };
    if (byId.has(e.id)) return { ok: false, reason: `duplicate id ${e.id}` };
    if (!text(e.sport, 40) || !text(e.ageBand, 20) || !text(e.alt, 200))
      return { ok: false, reason: `incomplete entry ${e.id}` };
    if (mentionsCastName(e.alt)) return { ok: false, reason: `alt text names a child ${e.id}` };
    const altByLocale = readAltByLocale(e.altByLocale);
    if (altByLocale === undefined) return { ok: false, reason: `bad localised alt ${e.id}` };
    byId.set(e.id, {
      id: e.id,
      sport: e.sport,
      ageBand: e.ageBand,
      alt: e.alt,
      ...(altByLocale ? { altByLocale } : {}),
    });
  }
  const missing = CHARACTER_IDS.filter((id) => !byId.has(id));
  if (missing.length > 0) return { ok: false, reason: `missing ${missing.join(", ")}` };
  return { ok: true, characters: CHARACTER_IDS.map((id) => byId.get(id)!) };
}
