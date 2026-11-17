// Academorix file contract:
// Purpose: Turns a value into a JSON string with sorted keys so values that went through a jsonb column can be compared.
// Boundary: what canonical.function declares and nothing the rest of the site_control module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
/*
 * A JSON string with object keys sorted, for comparing values that went through a jsonb column
 * (Postgres stores object keys in its own order, so plain `JSON.stringify` of equal values can differ).
 */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : x,
  );
}

export const sameJson = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
