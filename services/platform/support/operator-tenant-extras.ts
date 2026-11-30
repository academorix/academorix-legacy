/*
 * The Ops academies list's extra columns (ACA-2633, board OpsAcademies): Monthly, Last active,
 * Owner and the founding offer, joined per academy from what the other services answered. Pure,
 * so the join is tested without a database: a read that failed comes in as null and leaves its
 * column empty ("—") for every academy, never the list.
 */

/** Per-academy extras of the list, in the wire's shape. */
export interface TenantExtras {
  monthly: { amountMinor: number; currency: string } | null;
  lastActiveAt: string | null;
  owner: { userId: string; name: string } | null;
  foundingOffer: string | null;
}

/** No extras: an academy page's own tenant, or a read that failed. */
export const NO_EXTRAS: TenantExtras = Object.freeze({
  monthly: null,
  lastActiveAt: null,
  owner: null,
  foundingOffer: null,
});

/** What each source answered; null = that source could not be read. */
export interface ExtrasSources {
  /** Monthly revenue per academy in minor units of `currency` (an absent academy is not billed). */
  monthlyMinor: ReadonlyMap<string, number> | null;
  currency: string;
  /** Last activity per academy (an absent academy was not read). */
  activity: ReadonlyMap<string, string | null> | null;
  /** Owner names per user id (an absent user is unknown to identity). */
  names: ReadonlyMap<string, string> | null;
}

/** One directory entry as far as the extras need it. */
export interface ExtrasEntry {
  id: string;
  ownerUserId: string | null;
  foundingOffer: string | null;
}

export function tenantExtras(t: ExtrasEntry, src: ExtrasSources): TenantExtras {
  const name = t.ownerUserId && src.names ? (src.names.get(t.ownerUserId) ?? null) : null;
  return {
    monthly: src.monthlyMinor
      ? { amountMinor: src.monthlyMinor.get(t.id) ?? 0, currency: src.currency }
      : null,
    lastActiveAt: src.activity?.get(t.id) ?? null,
    owner: t.ownerUserId && name !== null ? { userId: t.ownerUserId, name } : null,
    foundingOffer: t.foundingOffer,
  };
}

/** The owners' user ids to resolve, each once. */
export function ownerIds(entries: readonly ExtrasEntry[]): string[] {
  return [...new Set(entries.flatMap((t) => (t.ownerUserId ? [t.ownerUserId] : [])))];
}
