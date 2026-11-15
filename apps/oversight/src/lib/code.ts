/*
 * The cells of a code field (components/code-field.tsx): a code is written with separators, the
 * field holds only its letters, digits and hidden marks.
 */

/** The groups of cells a format is made of: `["NYSA", "DEMO", "••••", "41K"]`. */
export function codeGroups(format: string): string[] {
  return format.split(/[^A-Za-z0-9•]+/).filter(Boolean);
}

/** The cells of a code written with its separators, as the field holds them. */
export function codeCells(code: string): string {
  return code.replace(/[^A-Za-z0-9•]/g, "").toUpperCase();
}

/** The cells put back with the separators the format is written with. */
export function withSeparators(format: string, cells: string): string {
  let at = 0;
  return format.replace(/[A-Za-z0-9•]/g, () => cells[at++] ?? "").replace(/[\s\-–]+$/, "");
}
