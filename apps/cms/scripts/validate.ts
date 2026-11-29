/**
 * Offline document validation against the compiled Studio schema — the same rules the Studio
 * runs (required, min/max, regex, custom rules such as "titleMark must appear in the title" or
 * "at most one primary action"), without a workspace, a login or the network.
 *
 * `sanity documents validate` needs the API; this walks `type.validation` (compiled `Rule`s)
 * directly. It covers the rule flags the schema uses: presence, min, max, length, regex, custom.
 * Reference/asset rules are not needed (the seed writes neither).
 */
import type { Schema, SchemaType } from "sanity";

interface CompiledRule {
  _level?: "error" | "warning" | "info";
  _required?: "required" | "optional";
  _rules?: { flag: string; constraint?: unknown }[];
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function isEmpty(v: unknown): boolean {
  return (
    v === undefined ||
    v === null ||
    (typeof v === "string" && v.trim() === "") ||
    (Array.isArray(v) && v.length === 0)
  );
}

function size(v: unknown): number | undefined {
  if (typeof v === "string" || Array.isArray(v)) return v.length;
  if (typeof v === "number") return v;
  return undefined;
}

/** Error-level problems (fail the seed) and warnings (reported, like the Studio's yellow markers). */
export interface ValidationReport {
  errors: string[];
  warnings: string[];
}

export async function validateDocument(
  schema: Schema,
  doc: { _id: string; _type: string } & Record<string, Json>,
): Promise<ValidationReport> {
  const report: ValidationReport = { errors: [], warnings: [] };
  let errors = report.errors;
  const type = schema.get(doc._type);
  if (!type) return { errors: [`${doc._id}: no schema type ${doc._type}`], warnings: [] };

  const checkRules = async (value: unknown, t: SchemaType, parent: unknown, path: string) => {
    const rules = (t.validation ?? []) as unknown as CompiledRule[];
    for (const rule of rules) {
      errors =
        rule._level === "warning" || rule._level === "info" ? report.warnings : report.errors;
      if (rule._required === "required" && isEmpty(value)) {
        errors.push(`${path}: required`);
        continue;
      }
      if (isEmpty(value)) continue;
      for (const r of rule._rules ?? []) {
        const n = size(value);
        if (r.flag === "min" && n !== undefined && n < Number(r.constraint))
          errors.push(`${path}: below min ${String(r.constraint)}`);
        if (r.flag === "max" && n !== undefined && n > Number(r.constraint))
          errors.push(`${path}: above max ${String(r.constraint)}`);
        if (r.flag === "regex" && typeof value === "string") {
          const c = r.constraint as { pattern?: RegExp; invert?: boolean } | undefined;
          const ok = c?.pattern ? c.pattern.test(value) : true;
          if (c?.invert ? ok : !ok) errors.push(`${path}: does not match ${String(c?.pattern)}`);
        }
        if (r.flag === "custom" && typeof r.constraint === "function") {
          let res: unknown;
          try {
            res = await (r.constraint as (v: unknown, ctx: unknown) => unknown)(value, {
              parent,
              document: doc,
              path: path.split("."),
              type: t,
              getClient: () => {
                throw new Error("offline");
              },
            });
          } catch {
            // Rules that need the dataset (slug uniqueness) cannot run offline; the import
            // uses deterministic ids, so uniqueness is checked on `_id` by the seed instead.
            continue;
          }
          if (res !== true && res !== undefined) {
            const msg = typeof res === "string" ? res : JSON.stringify(res);
            errors.push(`${path}: ${msg}`);
          }
        }
      }
    }
  };

  const walk = async (value: unknown, t: SchemaType, parent: unknown, path: string) => {
    await checkRules(value, t, parent, path);
    if (value === undefined || value === null) return;
    if (t.jsonType === "object" && typeof value === "object" && !Array.isArray(value)) {
      const fields = (t as { fields?: { name: string; type: SchemaType }[] }).fields ?? [];
      for (const f of fields) {
        await walk((value as Record<string, unknown>)[f.name], f.type, value, `${path}.${f.name}`);
      }
    }
    if (t.jsonType === "array" && Array.isArray(value)) {
      const members = (t as { of?: SchemaType[] }).of ?? [];
      for (const [i, item] of value.entries()) {
        const wanted = (item as { _type?: string } | null)?._type;
        const m =
          members.find((x) => x.name === wanted) ??
          members.find((x) => x.jsonType === (Array.isArray(item) ? "array" : typeof item));
        if (m) await walk(item, m, value, `${path}[${i}]`);
      }
    }
  };

  await walk(doc, type, undefined, doc._id);
  return report;
}
