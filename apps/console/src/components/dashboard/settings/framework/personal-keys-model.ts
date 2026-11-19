import { SETTINGS_FORM } from "@academorix/api";

/*
 * Person-scope settings coverage (row 15.21). Every key the server declares for "Me" with a
 * console surface must have a home: a hand-built control with its own screen, or the Shared
 * Renderer (`FrameworkCards`). `personalKeysWithoutHome` lists the ones with neither, so a new
 * server key cannot go missing silently.
 */

/** Keys the Shared Renderer draws at "Me": page → groups (Preferences view of the account drawer). */
export const PERSONAL_RENDERED: Readonly<Record<string, readonly string[]>> = {
  general: ["calendar", "coaching"],
};

/** Prefixes with a purpose-built home (the preferences view, Sidekick settings, the desk, the shell's own state). */
const HAND_BUILT: readonly string[] = [
  "appearance.",
  "locale.",
  "console.",
  "tours.",
  "tables.",
  "dashboard.",
  "ui.",
  "ai.",
  "frontDesk.",
  "privacy.",
  "notifications.",
];

export function personalKeysWithoutHome(
  forms: Readonly<
    Record<
      string,
      {
        key: string;
        page: string;
        group: string;
        scopes: readonly string[];
        surfaces: readonly string[];
        operatorOnly?: boolean;
      }
    >
  > = SETTINGS_FORM,
): string[] {
  return Object.values(forms)
    .filter((m) => m.scopes.includes("user") && m.surfaces.includes("console") && !m.operatorOnly)
    .filter((m) => !PERSONAL_RENDERED[m.page]?.includes(m.group))
    .filter((m) => !HAND_BUILT.some((p) => m.key.startsWith(p)))
    .map((m) => m.key);
}
