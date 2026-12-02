/*
 * Postgres array literals for raw SQL, and the dev/test guard that refuses a JS array bound as a
 * query parameter (ACA-3001).
 *
 * MikroORM 7.2.10 inlines `em.execute(sql, params)` parameters, and it writes a JS array parameter as
 * a comma list (`'a', 'b'`). Inside `ANY(?::text[])` one element answers 22P02 (malformed array
 * literal), two or more answer 42601 (syntax error) and an empty array is a syntax error. The fix is
 * one parameter that holds the whole array as a Postgres array literal, cast by the SQL:
 * `ANY(?::uuid[])` bound to `pgArrayLiteral(ids)`. Every service uses the helper here; the
 * `check queries` guard fails a services file that defines its own copy.
 */

/** Brand of a string built by `pgArrayLiteral` / `pgIntArrayLiteral`. */
declare const PG_ARRAY_LITERAL: unique symbol;

/**
 * A Postgres array literal (`{"a","b"}`), safe to bind as ONE raw SQL parameter and cast with
 * `?::<type>[]`. Only `pgArrayLiteral` and `pgIntArrayLiteral` make one; it is still a `string`.
 */
export type PgArrayLiteral = string & { readonly [PG_ARRAY_LITERAL]: true };

/** Escapes one element: a backslash becomes `\\`, a double quote `\"`. */
const escapeElement = (x: string): string => x.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * One Postgres array literal to bind into raw SQL as a single parameter, cast by the SQL:
 * `ANY(?::uuid[])`, `?::text[]`, `unnest(?::text[])`.
 *
 * Each element is double-quoted with any backslash or double quote escaped, so every value (empty,
 * with a comma, a brace, a space, a quote or a backslash) comes back as the same one element; an
 * empty list is `{}`. Values are never stripped or changed.
 *
 * @param xs - The elements, in order.
 * @returns The array literal, for example `{"a","b\"c"}`.
 */
export function pgArrayLiteral(xs: readonly string[]): PgArrayLiteral {
  return `{${xs.map((x) => `"${escapeElement(x)}"`).join(",")}}` as PgArrayLiteral;
}

/**
 * One Postgres integer array literal to bind as `?::int[]` (or `?::bigint[]`). A `null` element is
 * `NULL`; a number is truncated to an integer. A value that is not a finite number throws.
 *
 * @param xs - The elements, in order.
 * @returns The array literal, for example `{1,NULL,3}`.
 */
export function pgIntArrayLiteral(xs: readonly (number | null)[]): PgArrayLiteral {
  return `{${xs
    .map((x) => {
      if (x === null) return "NULL";
      if (!Number.isFinite(x))
        throw new RangeError(`pgIntArrayLiteral: ${String(x)} is not a finite number`);
      return String(Math.trunc(x));
    })
    .join(",")}}` as PgArrayLiteral;
}

/**
 * Thrown (in development and tests only) when a JS array is bound as a raw SQL parameter anywhere
 * but directly inside `IN (?)` or `VALUES (?)`.
 */
export class ArrayParamError extends Error {
  /** The 0-based index of the offending parameter. */
  readonly paramIndex: number;
  constructor(paramIndex: number) {
    super(
      `A JS array is bound as SQL parameter ${paramIndex + 1}: MikroORM writes it as 'a', 'b' (22P02 / 42601). ` +
        "Bind pgArrayLiteral(xs) from @academorix/db and cast it with ?::<type>[].",
    );
    this.name = "ArrayParamError";
    this.paramIndex = paramIndex;
  }
}

/**
 * For each `?` placeholder of a MikroORM query, in parameter order, whether it sits directly inside
 * `IN (?)` or `VALUES (?)` (where a comma list is what SQL wants). `??` is an identifier placeholder
 * (it takes a parameter, never a list); `\?` is a literal question mark and takes none.
 *
 * @param sql - The query text, with MikroORM's `?` placeholders.
 * @returns One entry per parameter the text takes.
 */
export function listPlaceholders(sql: string): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i < sql.length; i++) {
    if (sql[i] !== "?") continue;
    if (i > 0 && sql[i - 1] === "\\") continue;
    if (sql[i + 1] === "?") {
      out.push(false);
      i++;
      continue;
    }
    out.push(/\b(?:IN|VALUES)\s*\(\s*$/i.test(sql.slice(0, i)) && /^\s*\)/.test(sql.slice(i + 1)));
  }
  return out;
}

/**
 * Throws `ArrayParamError` when a parameter is a JS array whose placeholder is not directly inside
 * `IN (?)` or `VALUES (?)`. A `PgArrayLiteral` is a string and always passes.
 *
 * @param sql - The query text.
 * @param params - Its parameters.
 */
export function assertNoArrayParams(sql: string, params: readonly unknown[]): void {
  if (!params.some((p) => Array.isArray(p))) return;
  const slots = listPlaceholders(sql);
  params.forEach((p, i) => {
    if (Array.isArray(p) && slots[i] !== true) throw new ArrayParamError(i);
  });
}

/**
 * The MikroORM `onQuery` hook that runs `assertNoArrayParams` on every query and leaves the SQL
 * unchanged.
 *
 * @param sql - The query text.
 * @param params - Its parameters.
 * @returns The same SQL.
 */
export function arrayParamGuard(sql: string, params: readonly unknown[]): string {
  assertNoArrayParams(sql, params);
  return sql;
}

/**
 * Whether the array-parameter guard is on by default: under Vitest, or with `NODE_ENV` set to `test`
 * or `development`. It is never on by default anywhere else (a deployed environment).
 *
 * @param env - The process environment.
 * @returns Whether `serviceOrm` installs `arrayParamGuard`.
 */
export function arrayParamGuardDefault(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.VITEST) || env.NODE_ENV === "test" || env.NODE_ENV === "development";
}
