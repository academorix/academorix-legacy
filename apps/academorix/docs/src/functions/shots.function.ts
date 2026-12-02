import catalogue from "../constants/shots.catalogue.json";
import generated from "../constants/shots.generated.json";
import type { Lang } from "./i18n.function";

/**
 * The screenshot catalogue (the data is src/constants/shots.catalogue.json, so the scripts read it
 * too), the only list of shots. Every capture is made by script from the demo world, per language
 * and per colour mode, into `public/shots/<lang>/<mode>/<id>.png`, and listed in
 * `shots.generated.json`: console shots by `scripts/screenshots.mjs` (Playwright against the local
 * preview, at 2x), app shots by `scripts/app-shots.mjs` (an iOS simulator driven by Maestro flows).
 * Both run on the Mac lane; `screenshots:plan` and `app-shots:plan` check the catalogue anywhere
 * (src/functions/shot-plan.mjs). Nothing here is a picture; it names the screen to capture and
 * carries the words (caption and alt text per language, English first, then Arabic; a language
 * without its own words shows the English ones). Add a shot here, run the script, use `<Screenshot id>`.
 */
export type ShotSpec = {
  /** Which product: the console (a browser) or the mobile app. */
  app: "console" | "mobile";
  /** The path to open (the app: through its link scheme), signed in as `as` (an address from the demo accounts list). */
  path: string;
  as: string;
  /** The capture's size: CSS pixels for the console (captured at 2x), points for the app. */
  width: number;
  height: number;
  caption: Partial<Record<Lang, string>> & { en: string };
  alt: Partial<Record<Lang, string>> & { en: string };
  /** Console only: the guide anchor (`data-guide-id`) to crop to, with a margin; the capture waits for it. */
  focus?: string;
  /** App only: the testID the flow waits for before it captures. */
  wait?: string;
  /** Keep only a band of the screen: from `y`, `height` high, in the shot's own units. */
  crop?: { y: number; height: number };
  /**
   * Named regions a figure can start at (MDX `<Figure shot region>`; Help Centre style v2 "Help
   * figure"): the fragment's first line and edge inside the capture, in the shot's own units. The
   * figure shows the capture at scale 1 from there, cut where it leaves the stage.
   */
  regions?: Record<string, ShotRegion>;
};

/** A region of a capture: its top-start corner, and how tall the fragment should be. */
export type ShotRegion = { x: number; y: number; height: number };

export const SHOTS = catalogue as unknown as Record<ShotId, ShotSpec>;

export type ShotId = keyof typeof catalogue;

type Manifest = Record<string, true>;

/** Whether the capture for `lang`, `mode` and `id` has been made (listed by the script). */
export function shotExists(lang: Lang, mode: "light" | "dark", id: ShotId): boolean {
  return (generated as Manifest)[`${lang}/${mode}/${id}`] === true;
}
