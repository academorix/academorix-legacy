import generated from "./shots.generated.json";
import type { Lang } from "./i18n";

/**
 * The screenshot catalogue. Every capture is made by `scripts/screenshots.mjs` from the demo world
 * (Playwright against the preview), per language and per colour mode, into `public/shots/<lang>/<mode>/<id>.png`,
 * and listed in `shots.generated.json`. Nothing here is a picture; it names the screen to capture and
 * carries the words (caption and alt text per language, English first, then Arabic; a language
 * without its own words shows the English ones). Add a shot here, run the script, use `<Screenshot id>`.
 */
export type ShotSpec = {
  /** Which product: the console (a browser) or the mobile app. */
  app: "console" | "mobile";
  /** The path to open, signed in as `as` (an address from docs/DEMO-ACCOUNTS.md). */
  path: string;
  as: string;
  width: number;
  height: number;
  caption: Partial<Record<Lang, string>> & { en: string };
  alt: Partial<Record<Lang, string>> & { en: string };
};

export const SHOTS = {
  "console-structure": {
    app: "console",
    path: "/academy/organizations",
    as: "reem@elite.academy",
    width: 1440,
    height: 900,
    caption: {
      en: "The academy structure in the console: branches and regions.",
      ar: "هيكل الأكاديمية في لوحة التحكم: الفروع والمناطق.",
    },
    alt: {
      en: "The console's Organizations page for Elite Sports Academy, listing its branches.",
      ar: "صفحة المؤسسات في لوحة التحكم لأكاديمية إيليت الرياضية، وفيها قائمة الفروع.",
    },
  },
  "console-seasons": {
    app: "console",
    path: "/academy/seasons",
    as: "reem@elite.academy",
    width: 1440,
    height: 900,
    caption: {
      en: "Seasons in the console, with their registration windows.",
      ar: "المواسم في لوحة التحكم مع فترات التسجيل.",
    },
    alt: {
      en: "The console's Seasons page for Elite Sports Academy.",
      ar: "صفحة المواسم في لوحة التحكم لأكاديمية إيليت الرياضية.",
    },
  },
} as const satisfies Record<string, ShotSpec>;

export type ShotId = keyof typeof SHOTS;

type Manifest = Record<string, true>;

/** Whether the capture for `lang`, `mode` and `id` has been made (listed by the script). */
export function shotExists(lang: Lang, mode: "light" | "dark", id: ShotId): boolean {
  return (generated as Manifest)[`${lang}/${mode}/${id}`] === true;
}
