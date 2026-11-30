/*
 * Query parsing for the command center (spec 056 X.5, 5/2.4): @athlete, @staff, @team, @doc, @invoice, @session, @lead, @branch
 * narrow entity search to one kind. A prefix must be @ + letters, matching a kind word exactly or as a unique
 * prefix of length >= 2. Unknown @word or no prefix → plain text search.
 */

export type EntityKind =
  | "athlete"
  | "guardian"
  | "team"
  | "document"
  | "staff"
  | "invoice"
  | "order"
  | "session"
  | "lead"
  | "branch";

export const KIND_PREFIX: Record<EntityKind, string> = {
  athlete: "@athlete",
  guardian: "@guardian",
  team: "@team",
  document: "@doc",
  staff: "@staff",
  invoice: "@invoice",
  order: "@order",
  session: "@session",
  lead: "@lead",
  branch: "@branch",
};

const KIND_WORDS: Record<string, EntityKind> = {
  athlete: "athlete",
  guardian: "guardian",
  team: "team",
  doc: "document",
  document: "document",
  staff: "staff",
  invoice: "invoice",
  order: "order",
  session: "session",
  lead: "lead",
  branch: "branch",
};

/**
 * Parse an input: `@athlete jo` → { kind: "athlete", term: "jo" }.
 * Rules:
 * - Must start with `@` + letters to be a prefix.
 * - Letters must match a word exactly or as a unique prefix of length >= 2.
 * - `@doc` and `@document` both mean document.
 * - `@s` alone is ambiguous (staff) and treated as plain text.
 * - Unknown `@word` or no prefix → { kind: null, term: input.trim() }.
 */
export function parseQuery(input: string): { kind: EntityKind | null; term: string } {
  const trimmed = input.trim();
  if (!trimmed) return { kind: null, term: "" };

  // Must start with @
  if (!trimmed.startsWith("@")) return { kind: null, term: trimmed };

  // Extract the word after @
  const match = /^@([a-zA-Z]+)/.exec(trimmed);
  if (!match) return { kind: null, term: trimmed };

  const word = match[1].toLowerCase();

  // Exact match
  if (word in KIND_WORDS) {
    const kind = KIND_WORDS[word];
    const rest = trimmed.slice(match[0].length).trim();
    return { kind, term: rest };
  }

  // Prefix match: must be at least 2 characters and unique
  if (word.length >= 2) {
    const candidates = Object.keys(KIND_WORDS).filter((k) => k.startsWith(word));
    if (candidates.length === 1) {
      const kind = KIND_WORDS[candidates[0]];
      const rest = trimmed.slice(match[0].length).trim();
      return { kind, term: rest };
    }
  }

  // No match or ambiguous
  return { kind: null, term: trimmed };
}
