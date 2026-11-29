/*
 * "Modules added to this type" on an academy's operator page (ACA-2583, CTO ruling 2). The server
 * answers which modules the academy's business type leaves out and which of them an operator added
 * back; this only turns one row's toggle into the whole list the server takes. Whether the
 * operator may write, and whether a module may be added, is the server's answer.
 */

export interface TypeModuleLike {
  key: string;
  label: string;
  added: boolean;
}

/** The list sent when one module is added or removed: the added keys, the row's flipped. */
export function nextTypeModules(rows: readonly TypeModuleLike[], key: string): string[] {
  return rows.filter((r) => (r.key === key ? !r.added : r.added)).map((r) => r.key);
}
