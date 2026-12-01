/**
 * Academy-defined custom fields (blueprint §6, §10.9; row 2.52b). Tier-2 custom fields: the
 * definition lives in `structure_custom_attributes`, the values in the enrollment's existing
 * `attributes` JSONB beside the sport's coded attributes. A custom field never drives a workflow,
 * a report join or a rating — it is captured and shown, nothing more.
 *
 * Guardrails: a key is fixed once created and never deleted (archive hides it from new forms
 * while stored values keep rendering); a breaking change bumps `version`.
 */
import { REGISTRY_SPORTS, sport, type SportKey } from "../sports/sports";

/** What a custom field hangs off. Values live in the record's `attributes`. */
export const CUSTOM_ATTRIBUTE_ENTITIES = ["enrollment"] as const;
export type CustomAttributeEntity = (typeof CUSTOM_ATTRIBUTE_ENTITIES)[number];

export const CUSTOM_ATTRIBUTE_TYPES = ["text", "number", "select", "boolean", "date"] as const;
export type CustomAttributeType = (typeof CUSTOM_ATTRIBUTE_TYPES)[number];

export interface CustomAttributeValidation {
  required?: boolean;
  /** number: inclusive bounds. */
  min?: number;
  max?: number;
  /** text: at most this many characters. */
  maxLength?: number;
  /** select: the allowed values, in display order. */
  options?: readonly string[];
}

/** The label in each product locale; `ar` / `ru` fall back to `en`. */
export interface CustomAttributeLabel {
  en: string;
  ar?: string;
  ru?: string;
}

/** What an editor sends to create or change a field. `key` is fixed after creation. */
export interface CustomAttributeDraft {
  key: string;
  entityType: CustomAttributeEntity;
  /** The sport whose enrollments carry it, or null for every sport. */
  sportKey: SportKey | null;
  type: CustomAttributeType;
  label: CustomAttributeLabel;
  validation: CustomAttributeValidation;
}

export interface CustomAttributeDef extends CustomAttributeDraft {
  /** Bumped on a breaking change (`isBreakingCustomAttributeChange`). */
  version: number;
  archived: boolean;
}

/** A value stored in `attributes` (dates as `YYYY-MM-DD`). */
export type CustomAttributeValue = string | number | boolean;

/** Most custom fields one academy may define (keeps forms and the list endpoint bounded). */
export const MAX_CUSTOM_ATTRIBUTES = 100;
export const MAX_CUSTOM_ATTRIBUTE_OPTIONS = 50;

const KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Keys a custom field may not take: every coded sport attribute shares the same JSONB. */
function codedKeys(sportKey: SportKey | null): Set<string> {
  const sports = sportKey ? [sportKey] : REGISTRY_SPORTS;
  return new Set(sports.flatMap((k) => sport(k).attributeSet.attributes.map((a) => a.key)));
}

/** Why `draft` can't be saved beside `existing` (the academy's other fields), or null. */
export function validateCustomAttributeDraft(
  draft: CustomAttributeDraft,
  existing: readonly CustomAttributeDef[],
): string | null {
  if (!KEY_RE.test(draft.key))
    return "Key must start with a letter and use only lowercase letters, digits and _ (2–40)";
  if (!(CUSTOM_ATTRIBUTE_ENTITIES as readonly string[]).includes(draft.entityType))
    return `Unknown record type: ${draft.entityType}`;
  if (draft.sportKey !== null && !(REGISTRY_SPORTS as readonly string[]).includes(draft.sportKey))
    return `"${draft.sportKey}" is not a registry sport`;
  if (!(CUSTOM_ATTRIBUTE_TYPES as readonly string[]).includes(draft.type))
    return `Unknown field type: ${draft.type}`;
  if (!draft.label.en.trim()) return "Give the field an English label";
  for (const l of [draft.label.en, draft.label.ar, draft.label.ru])
    if (l && l.length > 80) return "Labels are at most 80 characters";
  if (codedKeys(draft.sportKey).has(draft.key))
    return `"${draft.key}" is already a sport attribute`;
  const clash = existing.find((d) => d.key === draft.key && d.entityType === draft.entityType);
  if (clash) return `A field with key "${draft.key}" already exists`;
  if (existing.length >= MAX_CUSTOM_ATTRIBUTES)
    return `An academy can define at most ${MAX_CUSTOM_ATTRIBUTES} custom fields`;
  return validateCustomAttributeRules(draft.type, draft.validation);
}

/** Why `v` doesn't fit a field of `type`, or null. */
export function validateCustomAttributeRules(
  type: CustomAttributeType,
  v: CustomAttributeValidation,
): string | null {
  if (v.min !== undefined && v.max !== undefined && v.min > v.max)
    return "Minimum can't be above maximum";
  if ((v.min !== undefined || v.max !== undefined) && type !== "number")
    return "Only number fields take a minimum or maximum";
  if (v.maxLength !== undefined && (type !== "text" || v.maxLength < 1 || v.maxLength > 2000))
    return "Maximum length applies to text fields, 1–2000";
  if (type === "select") {
    const opts = (v.options ?? []).map((o) => o.trim());
    if (opts.length === 0) return "A choice field needs at least one option";
    if (opts.length > MAX_CUSTOM_ATTRIBUTE_OPTIONS)
      return `At most ${MAX_CUSTOM_ATTRIBUTE_OPTIONS} options`;
    if (opts.some((o) => !o || o.length > 80)) return "Options are 1–80 characters";
    if (new Set(opts).size !== opts.length) return "Options must be unique";
  } else if (v.options !== undefined) return "Only choice fields take options";
  return null;
}

/**
 * True when `after` could reject a value `before` accepted — a new type, a removed option, a
 * newly required field or a tighter bound. The caller bumps `version`.
 */
export function isBreakingCustomAttributeChange(
  before: Pick<CustomAttributeDef, "type" | "validation">,
  after: Pick<CustomAttributeDraft, "type" | "validation">,
): boolean {
  if (before.type !== after.type) return true;
  const b = before.validation;
  const a = after.validation;
  if (a.required && !b.required) return true;
  if (a.min !== undefined && (b.min === undefined || a.min > b.min)) return true;
  if (a.max !== undefined && (b.max === undefined || a.max < b.max)) return true;
  if (a.maxLength !== undefined && (b.maxLength === undefined || a.maxLength < b.maxLength))
    return true;
  const kept = new Set(a.options ?? []);
  return (b.options ?? []).some((o) => !kept.has(o));
}

/** Why `value` isn't valid for `def`, or null. `undefined` / `""` mean "not answered". */
export function validateCustomAttributeValue(
  def: Pick<CustomAttributeDef, "type" | "validation" | "label">,
  value: CustomAttributeValue | undefined,
): string | null {
  const name = def.label.en;
  if (value === undefined || value === "")
    return def.validation.required ? `${name} is required` : null;
  const v = def.validation;
  switch (def.type) {
    case "text":
      if (typeof value !== "string") return `${name} must be text`;
      if (v.maxLength !== undefined && value.length > v.maxLength)
        return `${name} is at most ${v.maxLength} characters`;
      return null;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return `${name} must be a number`;
      if (v.min !== undefined && value < v.min) return `${name} is at least ${v.min}`;
      if (v.max !== undefined && value > v.max) return `${name} is at most ${v.max}`;
      return null;
    case "select":
      return typeof value === "string" && (v.options ?? []).includes(value)
        ? null
        : `${name} must be one of the listed options`;
    case "boolean":
      return typeof value === "boolean" ? null : `${name} must be yes or no`;
    case "date":
      return typeof value === "string" && DATE_RE.test(value) && !Number.isNaN(Date.parse(value))
        ? null
        : `${name} must be a date (YYYY-MM-DD)`;
  }
}

/**
 * The fields a new `entityType` record for `sportKey` shows: live (not archived), for that sport
 * or every sport.
 */
export function customAttributesFor<D extends CustomAttributeDef>(
  defs: readonly D[],
  entityType: CustomAttributeEntity,
  sportKey: SportKey,
): D[] {
  return defs.filter(
    (d) =>
      !d.archived &&
      d.entityType === entityType &&
      (d.sportKey === null || d.sportKey === sportKey),
  );
}

/**
 * Validate the custom part of an `attributes` write against the live fields for the record; keys
 * that aren't live custom fields are left to the caller (coded sport attributes, or archived
 * fields whose stored values are kept as they are). Returns the first problem, or null.
 */
export function validateCustomAttributeValues(
  defs: readonly CustomAttributeDef[],
  values: Readonly<Record<string, CustomAttributeValue>>,
): string | null {
  for (const d of defs) {
    const why = validateCustomAttributeValue(d, values[d.key]);
    if (why) return why;
  }
  return null;
}

/** The label in `locale`, falling back to English. */
export function customAttributeLabel(label: CustomAttributeLabel, locale: string): string {
  const l = locale.slice(0, 2);
  return (l === "ar" ? label.ar : l === "ru" ? label.ru : undefined)?.trim() || label.en;
}

/**
 * The record's `attributes` after a custom-field write (row 2.52b round-trip). Coded sport values
 * and values under archived fields are kept; each `live` field takes `incoming[key]`, and an
 * absent or `""` answer clears it. A key that isn't a live field, or an invalid value, refuses
 * the write. `live` is `customAttributesFor(…)` for the record's sport.
 */
export function mergeCustomAttributeValues(
  live: readonly CustomAttributeDef[],
  stored: Readonly<Record<string, CustomAttributeValue>>,
  incoming: Readonly<Record<string, CustomAttributeValue>>,
): { ok: true; attributes: Record<string, CustomAttributeValue> } | { ok: false; why: string } {
  const keys = new Set(live.map((d) => d.key));
  const stray = Object.keys(incoming).find((k) => !keys.has(k));
  if (stray !== undefined) return { ok: false, why: `"${stray}" is not a field on this record` };
  const why = validateCustomAttributeValues(live, incoming);
  if (why) return { ok: false, why };
  const attributes = { ...stored };
  for (const d of live) {
    const v = incoming[d.key];
    if (v === undefined || v === "") delete attributes[d.key];
    else attributes[d.key] = v;
  }
  return { ok: true, attributes };
}

/**
 * The record's `attributes` after a PlayerCard update: the card replaces every coded sport value,
 * and the academy's custom values (any non-coded key) are kept.
 */
export function withCardValues(
  sportKey: SportKey,
  stored: Readonly<Record<string, CustomAttributeValue>>,
  card: Readonly<Record<string, CustomAttributeValue>>,
): Record<string, CustomAttributeValue> {
  const coded = codedKeys(sportKey);
  return {
    ...Object.fromEntries(Object.entries(stored).filter(([k]) => !coded.has(k))),
    ...card,
  };
}
