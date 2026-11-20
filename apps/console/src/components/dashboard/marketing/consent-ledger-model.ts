import type { ConsentSource, ConsentValue, MarketingChannel } from "@academorix/domain";

/*
 * The consent ledger list (spec 048, row R1-96). Shape of the row the server would answer
 * from `GET /marketing/consent` (OWED: no list endpoint exists yet, only the per-person
 * `GET /marketing/consent/:userId`). Adults only (guardians, adult athletes): never a minor.
 */
export interface ConsentLedgerRow {
  id: string;
  userId: string;
  name: string;
  channel: MarketingChannel;
  value: ConsentValue;
  source: ConsentSource;
  textVersion: string | null;
  actorName: string | null;
  at: string;
}

export interface ConsentLedgerFilter {
  channel?: MarketingChannel | null;
  value?: ConsentValue | null;
  source?: ConsentSource | null;
  search?: string;
}

/** Newest first, then narrowed by channel, value, source and a name search. */
export function filterLedger(
  rows: readonly ConsentLedgerRow[],
  f: ConsentLedgerFilter,
): ConsentLedgerRow[] {
  const q = (f.search ?? "").trim().toLowerCase();
  return rows
    .filter(
      (r) =>
        (!f.channel || r.channel === f.channel) &&
        (!f.value || r.value === f.value) &&
        (!f.source || r.source === f.source) &&
        (!q || r.name.toLowerCase().includes(q)),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
}
