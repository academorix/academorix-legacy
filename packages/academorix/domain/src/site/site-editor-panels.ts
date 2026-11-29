/*
 * The Website editor remembers each person's panels (sites revamp wave 16; work-surface rule W7):
 * the rail folded or open, the page list (start) and the aside (end) open or closed, and their
 * widths. Stored as ONE user-scope setting, `website.editor.panels`, a JSON string of at most 400
 * characters: the value is a layout preference, not personal data, and it follows the person to
 * every academy. The server checks the shape (`editorPanelsError`); an empty string means "no
 * choice yet" and the editor uses its defaults. A browser that cannot read it falls back to those
 * defaults too, so a bad value never blocks the editor.
 */

/** The setting key (owner: marketing; user scope, kept per person across academies). */
export const EDITOR_PANELS_KEY = "website.editor.panels";

/** The longest the stored JSON string may be. */
export const EDITOR_PANELS_MAX_CHARS = 400;

/** The narrowest and widest a docked panel may be remembered at (pixels). */
export const EDITOR_PANEL_WIDTH_MIN = 200;
export const EDITOR_PANEL_WIDTH_MAX = 800;

export interface EditorPanelsPref {
  /** The console's navigation rail is open (true) or folded (false). */
  rail?: boolean;
  /** The start panel (pages and sections) is open. */
  start?: boolean;
  /** The end panel (the selected section's settings, the Assistant) is open. */
  end?: boolean;
  startWidth?: number;
  endWidth?: number;
}

const FLAGS = ["rail", "start", "end"] as const;
const WIDTHS = ["startWidth", "endWidth"] as const;

/** Why a stored value is not acceptable, or null. Pure; the setting's validator. */
export function editorPanelsError(raw: unknown): string | null {
  if (raw === "" || raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return "The panels value is a JSON text";
  if (raw.length > EDITOR_PANELS_MAX_CHARS)
    return `The panels value is at most ${EDITOR_PANELS_MAX_CHARS} characters`;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return "The panels value is not valid JSON";
  }
  if (typeof v !== "object" || v === null || Array.isArray(v))
    return "The panels value is an object";
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o))
    if (!(FLAGS as readonly string[]).includes(k) && !(WIDTHS as readonly string[]).includes(k))
      return `The panels value has no field ${k.slice(0, 40)}`;
  for (const k of FLAGS) if (k in o && typeof o[k] !== "boolean") return `${k} is true or false`;
  for (const k of WIDTHS)
    if (k in o) {
      const n = o[k];
      if (
        typeof n !== "number" ||
        !Number.isFinite(n) ||
        n < EDITOR_PANEL_WIDTH_MIN ||
        n > EDITOR_PANEL_WIDTH_MAX
      )
        return `${k} is a width from ${EDITOR_PANEL_WIDTH_MIN} to ${EDITOR_PANEL_WIDTH_MAX}`;
    }
  return null;
}

/** The remembered panels from a stored value; `{}` for an empty or a bad one (never throws). */
export function parseEditorPanels(raw: unknown): EditorPanelsPref {
  if (typeof raw !== "string" || raw === "" || editorPanelsError(raw)) return {};
  return JSON.parse(raw) as EditorPanelsPref;
}

/** The text to store for a choice (keeps only the known fields). */
export function stringifyEditorPanels(p: EditorPanelsPref): string {
  const out: Record<string, boolean | number> = {};
  for (const k of FLAGS) if (typeof p[k] === "boolean") out[k] = p[k]!;
  for (const k of WIDTHS) if (typeof p[k] === "number") out[k] = Math.round(p[k]!);
  return JSON.stringify(out);
}
