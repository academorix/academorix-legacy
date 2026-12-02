import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * Portraits of the demo world's people (generated, fictional faces): the cast the portrait
 * generator works from (tools/portraits/gen/cast_prompts.json — slug, group and the seed key
 * each portrait belongs to; dates of birth are left out here, the world computes them) and
 * where the seed looks for the files:
 *
 *   assets/portraits/athletes/<slug>.jpg         an athlete's card photo
 *   assets/portraits/athletes/<slug>-cutout.png  the same with the background removed (card cut-out)
 *   assets/portraits/staff/<slug>.jpg            a staff member's avatar
 *   assets/portraits/guardians/<slug>.jpg        guardians and the pickup people they add
 *
 * The files may not exist (they are generated separately): every lookup answers null then and
 * the seed skips that photo. `DEMO_ASSETS_DIR` points the lookup at another assets directory.
 */

export type PortraitGroup = "athletes" | "staff" | "guardians";

export interface PortraitCastEntry {
  slug: string;
  group: PortraitGroup;
  /** The demo world's seed key: `ath_…` (athletes) or `usr_…` (people). */
  seedKey: string;
  name: string;
  email?: string;
}

const athlete = (slug: string, seedKey: string, name: string, email?: string) =>
  ({ slug, group: "athletes", seedKey, name, ...(email ? { email } : {}) }) as const;
const person = (group: "staff" | "guardians", seedKey: string, name: string, email: string) =>
  ({ slug: portraitSlug(name), group, seedKey, name, email }) as const;

/** "Rashid Khan" → "rashid-khan" (also the slug of a person without a cast entry). */
export function portraitSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const PORTRAIT_CAST: readonly PortraitCastEntry[] = [
  athlete("adam-al-mansoori", "ath_adam", "Adam Al Mansoori"),
  athlete("layla-al-mansoori", "ath_layla", "Layla Al Mansoori"),
  athlete("yousef-haddad", "ath_yousef", "Yousef Haddad"),
  athlete("zain-rahman", "ath_zain", "Zain Rahman", "zain@student.elite.academy"),
  athlete("maya-khoury", "ath_maya", "Maya Khoury", "maya@elite.academy"),
  athlete("u10-1-ibrahim-youssef", "ath_u10_1", "Ibrahim Youssef"),
  athlete("u10-2-karim-rossi", "ath_u10_2", "Karim Rossi"),
  athlete("u10-3-tariq-khan", "ath_u10_3", "Tariq Khan"),
  athlete("u10-4-rayan-nasser", "ath_u10_4", "Rayan Nasser"),
  athlete("u10-5-ali-rossi", "ath_u10_5", "Ali Rossi"),
  athlete("u10-6-luca-kapoor", "ath_u10_6", "Luca Kapoor"),
  athlete("u10-7-ethan-youssef", "ath_u10_7", "Ethan Youssef"),
  athlete("u10-8-ali-barakat", "ath_u10_8", "Ali Barakat"),
  athlete("u10-9-mateo-costa", "ath_u10_9", "Mateo Costa"),
  athlete("u10-10-ali-barakat", "ath_u10_10", "Ali Barakat"),
  athlete("u10-11-rayan-barakat", "ath_u10_11", "Rayan Barakat"),
  athlete("u10-12-omar-rossi", "ath_u10_12", "Omar Rossi"),
  athlete("u10-13-hamza-khan", "ath_u10_13", "Hamza Khan"),
  athlete("u12g-1-zara-rossi", "ath_u12g_1", "Zara Rossi"),
  athlete("u12g-2-reem-kapoor", "ath_u12g_2", "Reem Kapoor"),
  athlete("u12g-3-ines-haddad", "ath_u12g_3", "Ines Haddad"),
  athlete("u12g-4-aisha-suleiman", "ath_u12g_4", "Aisha Suleiman"),
  athlete("u12g-5-noor-mansour", "ath_u12g_5", "Noor Mansour"),
  athlete("u12g-6-zara-haddad", "ath_u12g_6", "Zara Haddad"),
  athlete("u12g-7-reem-al-hashimi", "ath_u12g_7", "Reem Al Hashimi"),
  athlete("u12g-8-ines-mansour", "ath_u12g_8", "Ines Mansour"),
  athlete("u12g-9-reem-hayek", "ath_u12g_9", "Reem Hayek"),
  athlete("u12g-10-zara-rossi", "ath_u12g_10", "Zara Rossi"),
  athlete("u12g-11-zara-youssef", "ath_u12g_11", "Zara Youssef"),
  athlete("u12g-12-dana-saleh", "ath_u12g_12", "Dana Saleh"),
  athlete("swim-1-aarav-aziz", "ath_swim_1", "Aarav Aziz"),
  athlete("swim-2-samir-khan", "ath_swim_2", "Samir Khan"),
  athlete("swim-3-idris-saleh", "ath_swim_3", "Idris Saleh"),
  athlete("swim-4-ethan-aziz", "ath_swim_4", "Ethan Aziz"),
  athlete("swim-5-noah-kapoor", "ath_swim_5", "Noah Kapoor"),
  athlete("swim-6-samir-khan", "ath_swim_6", "Samir Khan"),
  athlete("swim-7-ibrahim-nasser", "ath_swim_7", "Ibrahim Nasser"),
  athlete("tennis-1-rayan-rahimi", "ath_tennis_1", "Rayan Rahimi"),
  athlete("tennis-2-zayd-mansour", "ath_tennis_2", "Zayd Mansour"),
  athlete("tennis-3-aarav-nasser", "ath_tennis_3", "Aarav Nasser"),
  athlete("tennis-4-karim-aziz", "ath_tennis_4", "Karim Aziz"),
  athlete("tennis-5-aarav-rossi", "ath_tennis_5", "Aarav Rossi"),
  person("staff", "usr_reem", "Reem Aziz", "reem@elite.academy"),
  person("staff", "usr_farah", "Farah Al Nuaimi", "farah@elite.academy"),
  person("staff", "usr_hessa", "Hessa Al Suwaidi", "hessa@elite.academy"),
  person("staff", "usr_karim", "Karim Saleh", "karim@elite.academy"),
  person("staff", "usr_noor", "Noor Khalil", "noor@elite.academy"),
  person("staff", "usr_huda", "Huda Saeed", "huda@elite.academy"),
  person("staff", "usr_omar", "Omar Haddad", "omar@elite.academy"),
  person("staff", "usr_lina", "Lina Park", "lina@elite.academy"),
  person("staff", "usr_daniel", "Daniel Costa", "daniel@elite.academy"),
  person("guardians", "usr_sara", "Sara Al Mansoori", "sara@elite.academy"),
  person("guardians", "usr_khalid", "Khalid Al Mansoori", "khalid@elite.academy"),
  person("guardians", "usr_nadia", "Nadia Rahman", "nadia@elite.academy"),
];

/** The cast entry of a seed key (`ath_adam`, `usr_sara`). */
export const castOf = (seedKey: string): PortraitCastEntry | undefined =>
  PORTRAIT_CAST.find((c) => c.seedKey === seedKey);

/** The assets directory, if this checkout / image has one with portraits in it. */
function assetsDir(): string | null {
  const candidates = [
    process.env.DEMO_ASSETS_DIR,
    join(process.cwd(), "lib/seed/assets"),
    join(process.cwd(), "services/platform/service-kit/seed/assets"),
  ].filter((x): x is string => !!x);
  return candidates.find((d) => existsSync(join(d, "portraits"))) ?? null;
}

/**
 * The academy placeholder image (assets/brand/academy-placeholder.png, a copy of the academy
 * sites' default share card: a brand asset, never a person) for seeds that need an image where
 * no fictional portrait may stand in, such as staff official photos (ACA-1919). Null when the
 * checkout has no assets directory.
 */
export function readBrandPlaceholder(): Uint8Array | null {
  const file = [
    process.env.DEMO_ASSETS_DIR,
    join(process.cwd(), "lib/seed/assets"),
    join(process.cwd(), "services/platform/service-kit/seed/assets"),
  ]
    .filter((x): x is string => !!x)
    .map((d) => join(d, "brand", "academy-placeholder.png"))
    .find((f) => existsSync(f));
  return file ? readFileSync(file) : null;
}

export interface PortraitFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

/** A portrait by group + slug (+ "-cutout"), or null when the file isn't there. */
export function readPortrait(
  group: PortraitGroup,
  slug: string,
  suffix: "" | "-cutout" = "",
): PortraitFile | null {
  const dir = assetsDir();
  if (!dir) return null;
  const kinds: readonly (readonly [string, string])[] =
    suffix === "-cutout"
      ? [["png", "image/png"]]
      : [
          ["jpg", "image/jpeg"],
          ["jpeg", "image/jpeg"],
          ["png", "image/png"],
        ];
  for (const [ext, mime] of kinds) {
    const file = join(dir, "portraits", group, `${slug}${suffix}.${ext}`);
    if (!existsSync(file)) continue;
    const bytes = new Uint8Array(readFileSync(file));
    // The files service takes up to 10 MB; anything else is skipped.
    if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024) return null;
    return { name: `${slug}${suffix}.${ext}`, mime, bytes };
  }
  return null;
}
