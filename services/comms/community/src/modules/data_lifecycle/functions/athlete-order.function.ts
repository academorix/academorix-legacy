// Academorix file contract:
// Purpose: Decides whether a snapshot of an athlete's facts is full, withdraw-only or ignored against what is on file.
// Boundary: what athlete-order.function declares and nothing the rest of the data_lifecycle module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
/*
 * How a snapshot of an athlete's facts is ordered against what is on file. Shared by the event
 * handler, the periodic re-read (lifecycle.ts) and the first-use copy (context.ts), so all three
 * agree. A versioned snapshot carries people's commit-ordered `athletes.facts_seq`; the clock is
 * only for an unversioned one.
 *
 *  - "full":     apply every fact (including a grant) and store the seq;
 *  - "withdraw": same version as on file (a redelivery or an equal read): only a "no" may land,
 *                never a grant, and nothing else changes;
 *  - "none":     older than what is on file: ignored.
 */
export type FactsMode = "full" | "withdraw" | "none";

export function factsMode(
  cur: { sourceSeq?: number | null; updatedAt: Date } | null,
  seq: number | undefined,
  at: Date,
  /** Whether the snapshot says photo consent is on (a grant). */
  grants: boolean,
): FactsMode {
  if (!cur) return "full";
  if (seq !== undefined) {
    if (cur.sourceSeq == null) {
      // No seq stored yet: the row may hold a newer state an older people instance wrote (clock
      // only). A versioned GRANT must also pass the clock rule; a withdrawal always applies.
      return grants && cur.updatedAt > at ? "none" : "full";
    }
    if (seq > cur.sourceSeq) return "full";
    return seq === cur.sourceSeq ? "withdraw" : "none";
  }
  // Unversioned (an older people instance, a legacy read): the old clock rule.
  return cur.updatedAt > at ? "none" : "full";
}
