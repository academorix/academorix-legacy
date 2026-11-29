/**
 * One Postgres array literal to bind into raw SQL as `ANY(?::text[])` or `ANY(?::uuid[])`.
 *
 * A JavaScript array cannot be bound there: MikroORM's `em.execute` spreads an array parameter
 * into a list (`?, ?, …`), so `ANY(?::uuid[])` becomes `ANY(($1,$2)::uuid[])` and Postgres answers
 * 42601 `syntax error at or near ","`. Bind this string instead: it is a single parameter, which
 * the driver sends as text and Postgres casts to the array. Each element is double-quoted with any
 * backslash or double quote escaped, so every value (empty, with a comma, a brace or a quote)
 * comes back as the same element; an empty list is `{}`.
 */
export const pgArrayLiteral = (xs: readonly string[]): string =>
  `{${xs.map((x) => `"${x.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
