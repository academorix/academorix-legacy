/*
 * The owner the Ops academies list names (ACA-2633, board OpsAcademies "Owner" column): per
 * organization, the founding owner (the owner row nobody added: the founder or the backfill),
 * else the earliest owner. Pure: the directory hands it the organization's `account_members`
 * owner rows; it answers user ids only (identity resolves the name, never stored).
 */

/** One `account_members` row, as far as picking the owner needs it. */
export interface OwnerCandidate {
  accountId: string;
  userId: string;
  role: string;
  /** Who added the member; null for the founder and the backfill. */
  addedBy: string | null;
  createdAt: Date;
}

/** The owner to name for each organization (account id → user id); accounts without one are absent. */
export function ownerByAccount(rows: readonly OwnerCandidate[]): Map<string, string> {
  const best = new Map<string, OwnerCandidate>();
  for (const r of rows) {
    if (r.role !== "owner") continue;
    const cur = best.get(r.accountId);
    if (!cur || ranksBefore(r, cur)) best.set(r.accountId, r);
  }
  return new Map([...best].map(([account, r]) => [account, r.userId]));
}

/** A founding row (nobody added it) first, then the earliest, then the user id for a stable answer. */
function ranksBefore(a: OwnerCandidate, b: OwnerCandidate): boolean {
  const aFounder = a.addedBy === null;
  const bFounder = b.addedBy === null;
  if (aFounder !== bFounder) return aFounder;
  const at = a.createdAt.getTime() - b.createdAt.getTime();
  if (at !== 0) return at < 0;
  return a.userId < b.userId;
}
