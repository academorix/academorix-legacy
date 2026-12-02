import type { SettingFormMeta } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { matchesQuery } from "./picker.function.ts";

/*
 * The Platform settings screen's pure helpers (ACA-1541, move 2). What to draw for a key comes
 * from its build-time Form Metadata (`SETTINGS_FORM` / `SETTINGS_PAGES` in `@academorix/api`,
 * from `pnpm academorix gen settings`): the screen passes them in, so nothing here reads the registry and
 * the server's answer (`editable`, the value, the version) is the only authority. The server
 * checks every value again.
 */

/** The control a key is drawn with: from its definition, never raw JSON. */
export type ControlKind =
  | "switch"
  | "number"
  /** Two to four options, all visible. */
  | "choice"
  /** More options than a segmented control holds. */
  | "picker"
  | "multi"
  | "text"
  | "textarea"
  /** A list of short texts (hosts, ids): add and remove one at a time. */
  | "list"
  /** A value with its own screen: shown, and a link to where it is changed. */
  | "link"
  /** Nothing safe to draw yet: shown, never edited here. */
  | "readonly";

const SEGMENTED_MAX = 4;

export function controlOf(meta: SettingFormMeta): ControlKind {
  if (meta.sensitivity === "secret") return "readonly";
  switch (meta.control) {
    case "switch":
      return "switch";
    case "number":
    case "duration":
      return "number";
    case "select":
      return meta.options.length <= SEGMENTED_MAX ? "choice" : "picker";
    case "multiselect":
      return "multi";
    case "textarea":
      return "textarea";
    case "text":
    case "time":
      return "text";
  }
  // A list of texts has no control of its own in the registry: a `json` key whose default is an
  // array (an empty one or one of strings).
  if (meta.type === "json" && Array.isArray(meta.default) && meta.default.every(isText))
    return "list";
  return linkOf(meta) ? "link" : "readonly";
}

const isText = (v: unknown): v is string => typeof v === "string";

/** The Ops route that edits a value which has its own screen (`customPage` in the metadata). */
export function linkOf(meta: SettingFormMeta): string | null {
  return meta.customPage === "release-policy" ? "/releases" : null;
}

/** Whether the screen offers a control for the key (it is not a link or a read-only line). */
export const isEditable = (kind: ControlKind): boolean => kind !== "link" && kind !== "readonly";

export interface SettingGroup {
  /** `<page>.<group>`: the id of the group's label key. */
  id: string;
  page: string;
  group: string;
  keys: SettingFormMeta[];
}

/** The keys an operator can set at the platform scope, in the registry's page and group order. */
export function platformGroups(
  form: Readonly<Record<string, SettingFormMeta>>,
  pages: readonly { id: string; groups: readonly { id: string; keys: readonly string[] }[] }[],
): SettingGroup[] {
  const out: SettingGroup[] = [];
  for (const p of pages)
    for (const g of p.groups) {
      const keys = g.keys
        .map((k) => form[k])
        .filter((m): m is SettingFormMeta => !!m && m.scopes.includes("platform"));
      if (keys.length > 0) out.push({ id: `${p.id}.${g.id}`, page: p.id, group: g.id, keys });
    }
  return out;
}

/** The groups left after a search: the keys whose words match, and only the groups with any. */
export function filterGroups(
  groups: readonly SettingGroup[],
  query: string,
  /** The words a key is found by, in the operator's language (label, description). */
  words: (meta: SettingFormMeta) => string,
): SettingGroup[] {
  const q = query.trim();
  if (!q) return [...groups];
  return groups
    .map((g) => ({
      ...g,
      keys: g.keys.filter((m) =>
        matchesQuery(
          { id: m.key, label: words(m), textValue: [m.key, ...m.keywords].join(" ") },
          q,
        ),
      ),
    }))
    .filter((g) => g.keys.length > 0);
}

/** A group's own name when the catalogue has none yet: `staffIdentity` reads "Staff identity". */
export function humanise(id: string): string {
  const spaced = id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[._-]+/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A reason a draft can't be saved: the message key and its values, said before it is sent. */
export interface DraftProblem {
  key: Extract<
    AcademorixMessageKey,
    | "ops.settings.problem.integer"
    | "ops.settings.problem.number"
    | "ops.settings.problem.range"
    | "ops.settings.problem.min"
    | "ops.settings.problem.max"
    | "ops.settings.problem.blank"
    | "ops.settings.problem.duplicate"
  >;
  values?: Record<string, number>;
}

/**
 * Whether `draft` fits the key's own limits. Only the shape the metadata states (a whole number
 * inside `min`..`max`, a list with no blank or repeated entry) is checked here; the server
 * checks the rest and its sentence is shown as it is.
 */
export function draftProblem(meta: SettingFormMeta, draft: unknown): DraftProblem | null {
  switch (controlOf(meta)) {
    case "number": {
      if (typeof draft !== "number" || !Number.isFinite(draft))
        return { key: "ops.settings.problem.number" };
      if (meta.type === "integer" && !Number.isInteger(draft))
        return { key: "ops.settings.problem.integer" };
      const { min, max } = meta;
      if (min !== null && max !== null && (draft < min || draft > max))
        return { key: "ops.settings.problem.range", values: { min, max } };
      if (min !== null && draft < min) return { key: "ops.settings.problem.min", values: { min } };
      if (max !== null && draft > max) return { key: "ops.settings.problem.max", values: { max } };
      return null;
    }
    case "list": {
      const items = Array.isArray(draft) ? draft.map(String) : [];
      if (items.some((i) => i.trim() === "")) return { key: "ops.settings.problem.blank" };
      if (new Set(items.map((i) => i.trim())).size !== items.length)
        return { key: "ops.settings.problem.duplicate" };
      return null;
    }
    default:
      return null;
  }
}

/** A typed number box's text as a number; empty or not a number is `null` (nothing to save). */
export function numberFrom(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** The value a draft is saved as: text lists are trimmed; everything else goes as typed. */
export function valueToSave(meta: SettingFormMeta, draft: unknown): unknown {
  if (controlOf(meta) === "list" && Array.isArray(draft)) return draft.map((i) => String(i).trim());
  return draft;
}

/**
 * A stored value as a person reads it, with the words passed in (`tr` for catalogue keys, `on` /
 * `off` / `none` for the plain states). Never JSON text for a value the screen can name.
 */
export function displayValue(
  meta: SettingFormMeta,
  value: unknown,
  words: {
    tr: (key: string, fallback?: string) => string;
    on: string;
    off: string;
    none: string;
  },
): string {
  if (value === null || value === undefined || value === "") return words.none;
  if (typeof value === "boolean") return value ? words.on : words.off;
  const option = (id: string) => {
    const o = meta.options.find((x) => x.id === id);
    return o ? words.tr(o.i18n, id) : id;
  };
  if (Array.isArray(value))
    return value.length ? value.map((v) => option(String(v))).join(", ") : words.none;
  if (meta.options.length) return option(String(value));
  if (typeof value === "object")
    // A value with its own screen: its parts, never the braces.
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
      .join(" · ");
  return meta.unit ? `${String(value)} ${words.tr(meta.unit)}` : String(value);
}

/** The platform switches that start permanent deletion for every academy (all default off, the owner's to turn on). */
const DELETION_SWITCH = /\.(purge|delete)\.enabled$/;

/** A value as the change history keeps it (JSON text, `null` = nothing stored) back as a value. */
export function storedValue(json: string | null): unknown {
  if (json === null) return null;
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}

/**
 * A change that deserves a warning before the reason: a module switched off (every academy loses
 * it at once), a deletion kill switch turned on (the purge then runs for every academy, children's
 * records included) or any change to a security floor. The dialog says which and confirms in
 * danger tone.
 */
export function careOf(
  meta: SettingFormMeta,
  current: unknown,
  next: unknown,
): "module" | "deletion" | "security" | null {
  if (sameValue(current, next)) return null;
  if (meta.key.startsWith("modules.") && current !== false && next === false) return "module";
  if (DELETION_SWITCH.test(meta.key) && current !== true && next === true) return "deletion";
  if (meta.key.startsWith("security.")) return "security";
  return null;
}

/**
 * Setting texts that are legal wording (ACA-2987, CTO 1 Dec 2026): each is listed in
 * `packages/figentra/i18n/legal-fallback.keys`, so a catalogue that is not approved leaves it out
 * and the operator reads the approved English. The screen adds the "translation pending review"
 * line under it (`pendingReviewLine`). The account deletion window states what Legal v2.2 promises.
 */
export const LEGAL_SETTING_TEXTS: ReadonlySet<string> = new Set([
  "setting.retention.account.deletionGraceDays.description",
]);

/** The keys of a setting's words that are legal text, for `pendingReviewLine`. */
export function legalTextsOf(meta: SettingFormMeta): string[] {
  return [meta.label, meta.description].filter(
    (k): k is string => typeof k === "string" && LEGAL_SETTING_TEXTS.has(k),
  );
}
