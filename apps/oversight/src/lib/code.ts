/*
 * The cells of a code field (components/code-field.tsx): a code is written with separators, the
 * field holds only its letters, digits and hidden marks. The reading lives in the shared package
 * (`@academorix/logic`, one copy for every app; it also takes Arabic-Indic and Persian digits).
 */
export { codeCells, codeGroups, withSeparators } from "@academorix/logic";

/** The index of the first cell of each group: `[0, 4, 8, 12]` for `["NYSA", "DEMO", "••••", "41K"]`. */
export function groupStarts(groups: readonly string[]): number[] {
  let at = 0;
  return groups.map((group) => {
    const start = at;
    at += group.length;
    return start;
  });
}
