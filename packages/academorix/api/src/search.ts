import type { Id } from "@academorix/domain";

/*
 * Command-center entity search (`GET /people/search`, services/academy/people/search.ts, plus invoices and orders from
 * `GET /commerce/search`, services/money/commerce/search.ts). The server
 * answers only what the caller may already see in the console lists; branches and settings are
 * searched client-side from the nav and the scope tree.
 */
export type SearchHitKind = "athlete" | "guardian" | "team" | "document" | "invoice" | "order";

export interface SearchHit {
  kind: SearchHitKind;
  /** Athlete id, guardian user id, team id or document id, per `kind`. */
  id: string;
  title: string;
  subtitle: string | null;
  /** The athlete itself, or the athlete a guardian / document belongs to. */
  athleteId: Id<"athlete"> | null;
}

export interface SearchApi {
  /** At least 2 characters; up to `limit` (1–10, default 5) hits per kind. */
  search(q: string, limit?: number): Promise<SearchHit[]>;
}
