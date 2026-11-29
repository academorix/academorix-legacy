import { randomUUID } from "node:crypto";

import { type Endpoint, type Field, type Schema, primaryMethod } from "./inventory";
import type { CallOptions } from "./api-client";

/*
 * Request synthesis from the inventory's schemas. `valid*` builds a schema-valid request;
 * `malformed*` yields named invalid variants of it. Deterministic apart from the idempotency key.
 */

/** Public ids by prefix, harvested from the seeded world (see harvest.setup.ts). */
export type IdPool = Record<string, string[]>;

const UUID = "00000000-0000-7000-8000-000000000001";

/** Pick a real id for a field named e.g. `athleteId` / `id` from the pool, if one fits. */
export function pickId(name: string, pool: IdPool, nth = 0): string | undefined {
  const n = name.toLowerCase();
  for (const [prefix, ids] of Object.entries(pool)) {
    if (n.startsWith(prefix.toLowerCase()) || n.replace(/id$/, "").startsWith(prefix.toLowerCase()))
      return ids[nth % ids.length];
  }
  return undefined;
}

export function valueFor(s: Schema, name: string, pool: IdPool, depth = 0): unknown {
  if (s.enum?.length) return s.enum[0];
  if (s.anyOf?.length) return valueFor(s.anyOf[0] as Schema, name, pool, depth + 1);
  const c = s.constraints ?? {};
  switch (s.type) {
    case "string": {
      if (s.format === "date-time") return "2026-01-15T10:00:00.000Z";
      if (c.IsEmail) return "api-e2e@example.test";
      if (c.IsURL) return "https://example.test/x";
      if (/id$/i.test(name) || name === "id") return pickId(name, pool) ?? UUID;
      if (/date$|^date|on$|^from$|^to$/i.test(name)) return "2026-01-15";
      if (/email/i.test(name)) return "api-e2e@example.test";
      if (/url|link/i.test(name)) return "https://example.test/x";
      if (/time/i.test(name)) return "10:00";
      const min = Number(c.MinLen ?? 1);
      return "e2e".padEnd(Math.max(min, 3), "x");
    }
    case "number":
      return Math.max(Number(c.Min ?? 1), 1);
    case "boolean":
      return false;
    case "array":
      return depth > 3 || !s.items ? [] : [valueFor(s.items, name, pool, depth + 1)];
    case "object": {
      if (depth > 4 || s.truncated) return {};
      const out: Record<string, unknown> = {};
      for (const [k, p] of Object.entries(s.properties ?? {}))
        if (s.required?.includes(k)) out[k] = valueFor(p, k, pool, depth + 1);
      return out;
    }
    default:
      return null;
  }
}

export interface Built {
  path: string;
  opts: CallOptions;
}

/** Build path + query + headers + body from fields; `override` replaces one field's value. */
export function build(
  e: Endpoint,
  pool: IdPool,
  override?: { field: string; value: unknown; omit?: boolean },
  opts: { withOptional?: boolean } = {},
): Built {
  let path = e.path;
  const query: Record<string, string | number | boolean | string[]> = {};
  const headers: Record<string, string> = {};
  const body: Record<string, unknown> = {};
  for (const f of e.fields) {
    const isOverride = override?.field === f.name;
    if (isOverride && override?.omit) continue;
    if (!f.required && !isOverride && !opts.withOptional) continue;
    const v = isOverride ? override?.value : valueFor(f.schema, f.name, pool);
    place(f, v);
  }
  function place(f: Field, v: unknown) {
    if (f.in === "path")
      path = path.replace(new RegExp(`[:*]${f.name}\\b`), encodeURIComponent(String(v)));
    else if (f.in === "query") query[f.wireName] = v as string;
    else if (f.in === "header")
      headers[f.wireName] =
        f.wireName.toLowerCase() === "idempotency-key" ? randomUUID() : String(v);
    else body[f.name] = v;
  }
  // Path params the request type did not list (wildcards) still need a segment.
  path = path.replace(/[:*][A-Za-z0-9_]+/g, "e2e");
  const method = primaryMethod(e);
  const hasBody = !["GET", "HEAD", "DELETE"].includes(method);
  return {
    path,
    opts: {
      query,
      headers,
      ...(hasBody ? { body } : {}),
    },
  };
}

export interface Variant {
  name: string;
  built: Built;
  /** True when the input is invalid by the schema, so a 2xx is a gap (oversize strings are not). */
  mustReject: boolean;
}

const WRONG: Record<string, unknown> = {
  string: 12345,
  number: "not-a-number",
  boolean: "yes-please",
  array: "not-an-array",
  object: "not-an-object",
};

/** Named invalid requests. Every variant is invalid by the endpoint's own schema. */
export function malformedVariants(e: Endpoint, pool: IdPool): Variant[] {
  const out: Variant[] = [];
  const method = primaryMethod(e);
  const hasBody = !["GET", "HEAD", "DELETE"].includes(method);
  for (const f of e.fields) {
    if (f.in === "header") continue;
    if (f.required && f.in !== "path")
      out.push({
        name: `missing ${f.name}`,
        mustReject: true,
        built: build(e, pool, { field: f.name, value: undefined, omit: true }),
      });
    const t = f.schema.type;
    if (
      t &&
      WRONG[t] !== undefined &&
      f.in !== "path" &&
      !(f.in === "query" && t !== "number" && t !== "boolean")
    )
      out.push({
        name: `${f.name}: wrong type`,
        mustReject: true,
        built: build(e, pool, { field: f.name, value: WRONG[t] }),
      });
    if (f.schema.enum?.length && f.schema.type === "string")
      out.push({
        name: `${f.name}: invalid enum`,
        mustReject: true,
        built: build(e, pool, { field: f.name, value: "__not_a_member__" }),
      });
    if (t === "string" && !f.schema.enum)
      out.push({
        name: `${f.name}: oversize string`,
        mustReject: false,
        built: build(e, pool, { field: f.name, value: "A".repeat(200_000) }),
      });
    if (f.in === "path")
      for (const bad of ["not-an-id", "../../etc/passwd", "%00", "0".repeat(300)])
        out.push({
          name: `${f.name}: bad id ${bad.slice(0, 12)}`,
          mustReject: true,
          built: build(e, pool, { field: f.name, value: bad }),
        });
  }
  if (hasBody && e.fields.some((f) => f.in === "body")) {
    const b = build(e, pool);
    out.push({
      name: "body: malformed JSON",
      mustReject: true,
      built: { path: b.path, opts: { ...b.opts, body: undefined, rawBody: '{"a":' } },
    });
    out.push({
      name: "body: JSON null",
      mustReject: true,
      built: { path: b.path, opts: { ...b.opts, body: undefined, rawBody: "null" } },
    });
    out.push({
      name: "body: JSON array",
      mustReject: true,
      built: { path: b.path, opts: { ...b.opts, body: undefined, rawBody: "[1,2,3]" } },
    });
  }
  // De-duplicate by name, cap per endpoint so a 40-field request stays reasonable.
  const seen = new Set<string>();
  return out.filter((v) => !seen.has(v.name) && seen.add(v.name)).slice(0, 14);
}
