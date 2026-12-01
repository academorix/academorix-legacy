import catalogue from "../constants/shots.catalogue.json";
import generated from "../constants/shots.generated.json";
import type { Lang } from "./i18n.function";

/**
 * The screenshot catalogue (the data is src/constants/shots.catalogue.json, so the script reads it too). Every capture is made by `scripts/screenshots.mjs` from the demo world
 * (Playwright against the preview), per language and per colour mode, into `public/shots/<lang>/<mode>/<id>.png`,
 * and listed in `shots.generated.json`. Nothing here is a picture; it names the screen to capture and
 * carries the words (caption and alt text per language, English first, then Arabic; a language
 * without its own words shows the English ones). Add a shot here, run the script, use `<Screenshot id>`.
 */
export type ShotSpec = {
  /** Which product: the console (a browser) or the mobile app. */
  app: "console" | "mobile";
  /** The path to open, signed in as `as` (an address from the demo accounts list). */
  path: string;
  as: string;
  width: number;
  height: number;
  caption: Partial<Record<Lang, string>> & { en: string };
  alt: Partial<Record<Lang, string>> & { en: string };
};

export const SHOTS = catalogue as unknown as Record<ShotId, ShotSpec>;

export type ShotId = keyof typeof catalogue;

type Manifest = Record<string, true>;

/** Whether the capture for `lang`, `mode` and `id` has been made (listed by the script). */
export function shotExists(lang: Lang, mode: "light" | "dark", id: ShotId): boolean {
  return (generated as Manifest)[`${lang}/${mode}/${id}`] === true;
}
