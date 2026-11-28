/*
 * The words of the settings scope line (ACA-2645), kept free of runtime imports so a node test loads
 * it directly. The level words arrive from the academy's own terminology (`useScopeLabel`,
 * `useAllOfLevel`); this only places them mid-sentence (lower case where the language has case).
 */

export interface ScopeLineInput {
  /** The academy's name (the session's tenant). */
  academy: string;
  /** The header's active node, or null at "All". `level` is the academy's word for its level. */
  node: { name: string; level: string } | null;
  /** "All branches" in the academy's words (`useAllOfLevel("branch", …)`). */
  allBranches: string;
  locale: string;
}

export interface ScopeLineWords {
  academy: string;
  /** Set when the header shows a node: its name and level word, mid-sentence. */
  where: { name: string; level: string } | null;
  /** "all branches", mid-sentence, at "All". */
  all: string;
}

export function scopeLineWords(input: ScopeLineInput): ScopeLineWords {
  const lower = (s: string) => s.toLocaleLowerCase(input.locale);
  return {
    academy: input.academy,
    where: input.node ? { name: input.node.name, level: lower(input.node.level) } : null,
    all: lower(input.allBranches),
  };
}
