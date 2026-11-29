import { Topic } from "encore.dev/pubsub";

/*
 * `config.flag-override-changed` v1 — one per stored override change (set or removed). For
 * consumers that cache effective flags; the config payloads themselves are composed per request,
 * so their ETag changes with the next request (Requirement 4.7). Values are JSON text (`null` =
 * no override on that side).
 */
export interface FlagOverrideChangedV1 {
  version: 1;
  layer: "global" | "tenant" | "user";
  /** `ten_…` for the tenant layer, `usr_…` for the user layer, null for global. */
  subject: string | null;
  key: string;
  before: string | null;
  after: string | null;
  /** The operator (`usr_…`). */
  actorUserId: string;
  occurredAt: string;
}

export const flagOverrideChanged = new Topic<FlagOverrideChangedV1>("flag-override-changed", {
  deliveryGuarantee: "at-least-once",
});
