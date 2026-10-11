import type { Schema } from "./inventory";

/** Light structural check of a response body against the inventory's schema. Returns problems. */
export function validate(s: Schema | null, value: unknown, at = "$", depth = 0): string[] {
  if (!s || s.type === "any" || s.type === "void" || depth > 5 || s.truncated) return [];
  if (value === null)
    return s.nullable || s.type === "null" ? [] : [`${at}: null, expected ${s.type ?? "value"}`];
  if (value === undefined) return [`${at}: missing`];
  if (s.anyOf) {
    const attempts = s.anyOf.map((a) => validate(a, value, at, depth + 1));
    return attempts.some((p) => p.length === 0) ? [] : (attempts[0] ?? []);
  }
  switch (s.type) {
    case "string":
      if (typeof value !== "string") return [`${at}: ${typeof value}, expected string`];
      return s.enum && !s.enum.includes(value) ? [`${at}: "${value}" not in enum`] : [];
    case "number":
      if (typeof value !== "number") return [`${at}: ${typeof value}, expected number`];
      return s.enum && !s.enum.includes(value) ? [`${at}: ${value} not in enum`] : [];
    case "boolean":
      return typeof value === "boolean" ? [] : [`${at}: ${typeof value}, expected boolean`];
    case "array": {
      if (!Array.isArray(value)) return [`${at}: not an array`];
      return value
        .slice(0, 3)
        .flatMap((v, i) => validate(s.items ?? null, v, `${at}[${i}]`, depth + 1));
    }
    case "object": {
      if (typeof value !== "object" || Array.isArray(value)) return [`${at}: not an object`];
      const rec = value as Record<string, unknown>;
      const out: string[] = [];
      // A Header<> response field travels in the HTTP headers, not the JSON body.
      for (const k of s.required ?? [])
        if (!(k in rec) && s.properties?.[k]?.in !== "header")
          out.push(`${at}.${k}: required field missing`);
      for (const [k, p] of Object.entries(s.properties ?? {}))
        if (k in rec) out.push(...validate(p, rec[k], `${at}.${k}`, depth + 1));
      return out;
    }
    default:
      return [];
  }
}
