import type { Id, SearchHitBase, SearchKind } from "@academorix/domain";

/*
 * Command-center entity search — the `search` contract of @academorix/domain (row 2.69, §10.13),
 * answered per service on its own tables and merged here: `GET /people/search` (athletes,
 * guardians, teams, documents), `GET /people/search/leads`, `GET /tenancy/search/staff`,
 * `GET /schedule/search` (sessions) and `GET /commerce/search` (invoices, orders). The server
 * answers only what the caller may already see in the console lists; branches and settings are
 * searched client-side from the nav and the scope tree.
 */
export type SearchHitKind = SearchKind;

export interface SearchHit extends SearchHitBase {
  /** The athlete itself, or the athlete a guardian / document belongs to. */
  athleteId: Id<"athlete"> | null;
}

export interface SearchApi {
  /** At least 2 characters; up to `limit` (1–10, default 5) hits per kind. */
  search(q: string, limit?: number): Promise<SearchHit[]>;
}
