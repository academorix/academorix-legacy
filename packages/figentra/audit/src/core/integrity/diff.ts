/**
 * Before/after diffs. Records are flattened to dotted paths (`address.city`);
 * arrays compare as whole values (a reordered roster is one change, not n).
 * Only changed paths are kept, each with its field class.
 */
import type { AuditTargetType } from "../log/actions";
import {
  classifyField,
  DEFAULT_CLASSIFICATION,
  type FieldClass,
  type FieldClassification,
} from "../privacy/classification";

export type AuditValue =
  | string
  | number
  | boolean
  | null
  | readonly AuditValue[]
  | { readonly [k: string]: AuditValue };

export interface FieldChange {
  /** Dotted path, e.g. `emergencyContacts` or `address.city`. */
  field: string;
  before: AuditValue | undefined;
  after: AuditValue | undefined;
  class: FieldClass;
}

export interface DiffOptions {
  /** Paths (or top-level keys) never recorded — derived or noisy fields. */
  ignore?: readonly string[];
  classification?: FieldClassification;
  /** Flatten nested objects up to this depth (default 3). */
  depth?: number;
}

const DEFAULT_IGNORE = ["updatedAt", "version"];

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** JSON-safe copy: drops functions / undefined, turns Dates into ISO strings. */
export function toAuditValue(v: unknown): AuditValue | undefined {
  if (v === undefined || typeof v === "function" || typeof v === "symbol") return undefined;
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map((x) => toAuditValue(x) ?? null);
  if (isPlainObject(v)) {
    const out: Record<string, AuditValue> = {};
    for (const k of Object.keys(v).sort()) {
      const x = toAuditValue(v[k]);
      if (x !== undefined) out[k] = x;
    }
    return out;
  }
  return String(v);
}

function flatten(
  v: unknown,
  prefix: string,
  depth: number,
  out: Map<string, AuditValue | undefined>,
): void {
  if (isPlainObject(v) && depth > 0) {
    for (const k of Object.keys(v)) flatten(v[k], prefix ? `${prefix}.${k}` : k, depth - 1, out);
    return;
  }
  if (prefix) out.set(prefix, toAuditValue(v));
}

const same = (a: AuditValue | undefined, b: AuditValue | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Changed fields between two versions of a record. `before === null` is a create,
 * `after === null` a delete — every field appears on one side only.
 */
export function diffRecords(
  targetType: AuditTargetType,
  before: object | null | undefined,
  after: object | null | undefined,
  opts: DiffOptions = {},
): FieldChange[] {
  const depth = opts.depth ?? 3;
  const ignore = new Set([...DEFAULT_IGNORE, ...(opts.ignore ?? [])]);
  const cls = opts.classification ?? DEFAULT_CLASSIFICATION;
  const a = new Map<string, AuditValue | undefined>();
  const b = new Map<string, AuditValue | undefined>();
  if (before) flatten(before, "", depth, a);
  if (after) flatten(after, "", depth, b);
  const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
  const changes: FieldChange[] = [];
  for (const field of keys) {
    if (ignore.has(field) || ignore.has(field.split(".")[0]!)) continue;
    const x = a.get(field);
    const y = b.get(field);
    if (same(x, y)) continue;
    changes.push({ field, before: x, after: y, class: classifyField(targetType, field, cls) });
  }
  return changes;
}
