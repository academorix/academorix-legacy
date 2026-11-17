const TABLE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * A table name that is safe to put in a count query. The names come from a service's own test
 * file, never from a request; the check is there so a typo cannot become a different statement.
 */
export function assertTableName(name: string, who: string): string {
  if (!TABLE_NAME.test(name))
    throw new Error(`${who}: "${name}" is not a plain table name (lowercase letters, digits, _)`);
  return name;
}

/** The SQL that counts the rows the current role can see in `table`. */
export function countSql(table: string, who: string): string {
  return `SELECT count(*)::int AS n FROM ${assertTableName(table, who)}`;
}
