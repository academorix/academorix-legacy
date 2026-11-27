/*
 * Which clearance replaced which (CN-23): within one kind, a newer clearance replaces the one before it. The console shows the
 * history with "replaced by" on the older ones; it used to work that out itself, so the server says it (AGENTS rule 5: the client
 * relies on the server's answer). Pure and deterministic: ordered by the day issued, then the time recorded, then the id.
 * A clearance with no newer one of its kind is current and has `replacedBy` null.
 */

export interface ChainInput {
  id: string;
  kind: string;
  issuedOn: string;
  recordedAt: string;
  /** A return-to-play clearance closes ONE injury: it only replaces an earlier one for the same injury. */
  injuryId?: string | null;
}

/** `{ clearance id -> the id of the clearance that replaced it }`, only for those that were replaced. */
export function replacedByOf(clearances: readonly ChainInput[]): Map<string, string> {
  const byKind = new Map<string, ChainInput[]>();
  // One chain per kind; a return-to-play clearance belongs to one injury, so its chain is per injury.
  const keyOf = (c: ChainInput) =>
    c.kind === "return_to_play" ? `${c.kind}:${c.injuryId ?? ""}` : c.kind;
  for (const c of clearances) byKind.set(keyOf(c), [...(byKind.get(keyOf(c)) ?? []), c]);
  const out = new Map<string, string>();
  for (const list of byKind.values()) {
    const ordered = [...list].sort(
      (a, b) =>
        a.issuedOn.localeCompare(b.issuedOn) ||
        a.recordedAt.localeCompare(b.recordedAt) ||
        a.id.localeCompare(b.id),
    );
    for (let i = 0; i + 1 < ordered.length; i++) out.set(ordered[i]!.id, ordered[i + 1]!.id);
  }
  return out;
}

export interface FlagInput extends ChainInput {
  outcome: string;
  expiresOn: string | null;
}

export interface ClearanceFlags {
  /** The clearance has run out: its expiry day is before today (whatever replaced it). */
  expired: boolean;
  /** It is the one that counts today: not replaced, cleared (not "not cleared") and not run out. */
  inForce: boolean;
}

/** `expired` and `inForce` for each clearance, from the server's own day (CN-23, N6-3): the console never works them out. */
export function flagsOf(
  clearances: readonly FlagInput[],
  today: string,
): Map<string, ClearanceFlags> {
  const replaced = replacedByOf(clearances);
  return new Map(
    clearances.map((c) => {
      const expired = c.expiresOn !== null && c.expiresOn < today;
      return [
        c.id,
        { expired, inForce: !replaced.has(c.id) && c.outcome !== "not_cleared" && !expired },
      ];
    }),
  );
}
