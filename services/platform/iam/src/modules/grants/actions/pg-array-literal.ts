/**
 * iam's own Postgres array literal builder (ACA-683), copied from the documented helper in
 * `platform/files/pg-array-literal.ts`; each service keeps its own copy, as files and commerce do.
 *
 * Used where a list is bound into raw SQL as ONE `?::text[]` parameter, such as the coach logins
 * a team's last applied snapshot granted (`team_coach_sync.user_ids`).
 */

/**
 * One Postgres array literal to bind into raw SQL as `?::text[]` (or `ANY(?::text[])`).
 *
 * A JavaScript array cannot be bound there: MikroORM's `em.execute` spreads an array parameter
 * into a list (`?, ?, …`). Bind this string instead: a single parameter that Postgres casts to the
 * array. Each element is double-quoted with any backslash or double quote escaped (`\` → `\\`,
 * `"` → `\"`), so every value (empty, with a comma, a brace, a space or a quote) comes back as
 * the same one element; an empty list is `{}`.
 *
 * @param xs - The elements, in order.
 * @returns The array literal, for example `{"a","b\"c"}`.
 */
export const pgArrayLiteral = (xs: readonly string[]): string =>
  `{${xs.map((x) => `"${x.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
