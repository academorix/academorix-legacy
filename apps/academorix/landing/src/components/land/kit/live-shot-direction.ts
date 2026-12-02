/**
 * Live screens whose capture lost the direction of the language they are drawn in (ACA-2822).
 *
 * `LiveShot` keeps a screen's own direction and language (the console is English, left to right,
 * even on an Arabic page), read from the capture. The family app's Arabic wallet on
 * /solutions/families ("Right to left, done properly") was grabbed from a board frame that set no
 * direction, so the capture says `dir: "ltr"`, `lang: "en"`: its title, back link and chips sat on
 * the left, the back chevron pointed left and the plan's progress filled left to right, the
 * opposite of what the section claims. Its lifted wallet card was grabbed right to left already.
 *
 * The boards are not on the build box, so a re-grab cannot correct it (the same reason as
 * `./live-shot-variants` and `./live-shot-hosting`): the screen's direction and language are set
 * here, over the same capture. Right to left, the screen's rows, chips, tab bar and progress
 * segments run from the right; its directional icons (`.ic.dir`: the back chevron, a row's "open"
 * chevron) mirror with it (src/styles/land/rtl.css); the phone's hardware (bezel, island, status
 * bar) and the non-directional icons stay as drawn. A later re-grab that already reads right to left
 * makes its entry redundant: remove it then.
 * Dependency-free.
 */

/** The direction and language a screen is drawn in. */
export interface LiveShotDirection {
  dir: "ltr" | "rtl";
  lang: string;
}

/** By live-shot key ("<area>/<name>"). */
export const LIVE_SHOT_DIRECTION: Readonly<Record<string, LiveShotDirection>> = {
  // the family app in Arabic, the wallet tab (board LandRoleFamiliesP1, frame 7)
  "roles/family-arabic": { dir: "rtl", lang: "ar" },
};

/** The screen with the direction and language it is drawn in. */
export function withDirection<S extends LiveShotDirection>(name: string, shot: S): S {
  const fix = Object.hasOwn(LIVE_SHOT_DIRECTION, name) ? LIVE_SHOT_DIRECTION[name] : undefined;
  return fix ? { ...shot, ...fix } : shot;
}
