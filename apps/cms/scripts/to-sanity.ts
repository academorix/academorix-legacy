/**
 * The landing's TS content → Sanity documents, checked against the Studio schema. Shared by the
 * seed (`./seed.ts`, NDJSON for `sanity dataset import`) and the legal republish
 * (`./republish-legal-from-repo.ts` through `./legal-republish.ts`), so both write the same shape.
 *
 * - every field must exist in the Studio schema and option-list values must be allowed (each
 *   problem is pushed to `errors`, nothing throws);
 * - `slug` → `{ _type: "slug", current }`; `"yes"` / `{ text }` cells → `{ verdict, text }`;
 *   `string[][]` table rows → `tableRow { cells }`; `NavMenu.featured` → a one-item array;
 * - every generated `_key` is a hash of its path, so a document's twins share keys and a re-run
 *   writes the same keys.
 */
import { createHash } from "node:crypto";

import type { Schema, SchemaType } from "sanity";

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Out = Json | undefined;

/** `NavFeatured.kind` → the Sanity type that stores that variant. */
export const FEATURED_TYPES: Record<string, string> = {
  ai: "navFeaturedAi",
  preview: "navFeaturedPreview",
  whatsNew: "navFeaturedWhatsNew",
  trust: "navFeaturedTrust",
  engine: "navFeaturedEngine",
};

function isType(type: SchemaType | undefined, name: string): boolean {
  for (let t: SchemaType | undefined = type; t; t = t.type) if (t.name === name) return true;
  return false;
}

function keyFor(path: string, index: number): string {
  return createHash("sha1").update(`${path}[${index}]`).digest("hex").slice(0, 12);
}

function allowed(type: SchemaType): unknown[] | undefined {
  const list = (type.options as { list?: (string | number | { value: unknown })[] } | undefined)
    ?.list;
  return list?.map((o) => (typeof o === "object" ? o.value : o));
}

/** A converter bound to one compiled schema; its problems collect in `errors`. */
export interface Converter {
  errors: string[];
  /**
   * One document: `value` converted field by field, with `_id`, `_type`, `_createdAt` and
   * `language`. `null` when the schema has no such type.
   */
  toDocument(value: { _type: string }, _id: string, createdAt: string, language: string): Json;
}

export function createConverter(schema: Schema, errors: string[] = []): Converter {
  function convert(value: unknown, type: SchemaType, path: string): Out {
    if (value === null || value === undefined) return undefined;

    if (isType(type, "slug")) return { _type: "slug", current: String(value) };

    // Mixed-type cells: `"yes"` / `{ text }` → `{ verdict, text }`.
    if (isType(type, "comparisonCell") || isType(type, "pricingCell")) {
      if (typeof value === "string") return { _type: type.name, verdict: value };
      if (typeof value === "object" && "text" in value) {
        return {
          _type: type.name,
          verdict: "text",
          text: String((value as { text: unknown }).text),
        };
      }
      errors.push(`${path}: not a verdict or { text }`);
      return undefined;
    }
    // `string[][]` rows → `tableRow { cells }`.
    if (isType(type, "tableRow") && Array.isArray(value)) {
      return { _type: "tableRow", cells: value.map(String) };
    }

    switch (type.jsonType) {
      case "string": {
        if (typeof value !== "string") {
          errors.push(`${path}: expected a string, got ${typeof value}`);
          return undefined;
        }
        const list = allowed(type);
        if (list && !list.includes(value))
          errors.push(`${path}: "${value}" is not in the option list`);
        return value;
      }
      case "number": {
        if (typeof value !== "number") errors.push(`${path}: expected a number`);
        const list = allowed(type);
        if (list && !list.includes(value))
          errors.push(`${path}: ${String(value)} is not in the option list`);
        return value as number;
      }
      case "boolean":
        if (typeof value !== "boolean") errors.push(`${path}: expected a boolean`);
        return value as boolean;
      case "array":
        return convertArray(value, type, path);
      case "object":
        return convertObject(value, type, path);
      default:
        errors.push(
          `${path}: unsupported schema type ${String((type as { jsonType?: string }).jsonType)}`,
        );
        return undefined;
    }
  }

  function convertObject(value: unknown, type: SchemaType, path: string, memberName?: string): Out {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      errors.push(`${path}: expected an object`);
      return undefined;
    }
    const fields = (type as { fields?: { name: string; type: SchemaType }[] }).fields ?? [];
    const out: { [k: string]: Json } = {};
    // Named object types carry `_type`, as the Studio writes them.
    const named =
      memberName ?? (type.name !== "object" && schema.has(type.name) ? type.name : undefined);
    if (named) out._type = named;
    for (const [k, v] of Object.entries(value)) {
      if (k === "_type" || k === "_key" || k === "_id") continue;
      const field = fields.find((f) => f.name === k);
      if (!field) {
        errors.push(`${path}.${k}: field is not in the Sanity schema for ${type.name}`);
        continue;
      }
      const converted = convert(v, field.type, `${path}.${k}`);
      if (converted !== undefined) out[k] = converted;
    }
    return out;
  }

  function convertArray(value: unknown, type: SchemaType, path: string): Out {
    const members = (type as { of?: SchemaType[] }).of ?? [];
    // `NavMenu.featured` is a single union object in TS and a one-item array in Sanity.
    if (!Array.isArray(value) && typeof value === "object" && value !== null && "kind" in value) {
      const { kind, ...rest } = value as { kind: string };
      const t = FEATURED_TYPES[kind];
      if (!t) errors.push(`${path}: unknown featured kind "${kind}"`);
      value = [{ ...rest, _type: t }];
    }
    if (!Array.isArray(value)) {
      errors.push(`${path}: expected an array`);
      return undefined;
    }

    const keys = new Set<string>();
    return value.map((item, i) => {
      const itemPath = `${path}[${i}]`;
      // Primitive members (string[] / number[]).
      if (typeof item !== "object" || item === null) {
        const primitive = members.find((m) => m.jsonType === typeof item);
        if (primitive) return convert(item, primitive, itemPath) as Json;
      }
      const wanted = (item as { _type?: string } | null)?._type;
      const member =
        members.find((m) => m.name === wanted) ??
        (members.filter((m) => m.jsonType === "object").length === 1
          ? members.find((m) => m.jsonType === "object")
          : undefined);
      if (!member) {
        errors.push(`${itemPath}: no array member for _type "${String(wanted)}"`);
        return null;
      }
      const converted =
        isType(member, "comparisonCell") ||
        isType(member, "pricingCell") ||
        isType(member, "tableRow")
          ? convert(item, member, itemPath)
          : convertObject(item, member, itemPath, member.name);
      if (!converted || typeof converted !== "object" || Array.isArray(converted)) return null;
      const key = (item as { _key?: string } | null)?._key ?? keyFor(path, i);
      if (keys.has(key)) errors.push(`${itemPath}: duplicate _key "${key}"`);
      keys.add(key);
      return { _key: key, ...converted, _type: member.name };
    });
  }

  function toDocument(
    value: { _type: string },
    _id: string,
    createdAt: string,
    language: string,
  ): Json {
    const type = schema.get(value._type);
    if (!type) {
      errors.push(`${_id}: no schema type ${value._type}`);
      return null;
    }
    const body = convertObject(value, type, _id) as { [k: string]: Json };
    return { ...body, _id, _type: value._type, _createdAt: createdAt, language };
  }

  return { errors, toDocument };
}
