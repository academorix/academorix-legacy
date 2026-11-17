import { StringKeyspace, expireInSeconds } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";

/** Repeat-tap debounce: one check-in per credential per minute (a reader fires several reads). */
export const tapDebounce = new StringKeyspace<{ tenant: string; credential: string }>(cluster, {
  keyPattern: "attendance/tap/:tenant/:credential",
  defaultExpiry: expireInSeconds(60),
});
