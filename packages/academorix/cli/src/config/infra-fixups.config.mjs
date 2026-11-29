// Academorix file contract:
// Purpose: the few path edits the generic infra rewrite cannot make (a path built from parts, a matrix value, a depth).
// Boundary: data only; each entry names the file by its NEW path; applied once.
// Runtime: node
// Governing contract: .generated/structure/infra.json

/** @type {{ file: string, from: string, to: string, note: string, all?: boolean }[]} */
export const infraFixups = [];
