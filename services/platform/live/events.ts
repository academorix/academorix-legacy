import { Topic } from "encore.dev/pubsub";

/*
 * `record-changed` v1 — one message per committed write to a record an app table lists.
 * Publishers import only this Topic from here (the `audit.recorded` pattern); live is the sole
 * subscriber. Build the message with `recordChange()` from `lib/realtime/changes.ts`.
 *
 * Ids only, never data: the client refetches through the owner's API, which applies its own
 * read checks. Tenant and scope come from the publisher's AuthData / the stored row, never from
 * request input. `scopePath` is the record's ltree path (the tenant root for tenant-wide
 * records such as seasons); live forwards it only to callers granted on a path containing it.
 */
export interface RecordChangedV1 {
  version: 1;
  tenantId: string;
  scopePath: string;
  /** A resource key the clients map to query keys (`athlete`, `event`, `season`, `scope`, `team`). */
  resource: string;
  /** The record's public id (`ath_…`, `evt_…`). */
  id: string;
  op: "create" | "update" | "delete" | "archive";
  /**
   * Member-targeted notice (the notification inbox, a payer's invoices): only the connection of
   * this user (`usr_…`) in this tenant hears it, whatever its grants; `scopePath` is then a
   * placeholder (`member`) and is not used. Still ids only.
   */
  userId?: string;
  /** ISO 8601. */
  at: string;
}

export const recordChanged = new Topic<RecordChangedV1>("record-changed", {
  deliveryGuarantee: "at-least-once",
});
