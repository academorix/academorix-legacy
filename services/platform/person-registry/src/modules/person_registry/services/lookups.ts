import { IntKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../lib/cache-cluster";

/** Lookups per caller (`tenant:user`) in the current hour window: 10 allowed (LOOKUP_LIMIT). */
export const lookupCounter = new IntKeyspace<{ caller: string; window: string }>(cluster, {
  keyPattern: "person-registry/lookups/:caller/:window",
  defaultExpiry: expireInHours(2),
});
