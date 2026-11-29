// Academorix file contract:
// Purpose: tap debounce service, part of the attendance module.
// Boundary: what tap-debounce.service declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { StringKeyspace, expireInSeconds } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../lib/cache-cluster";

/** Repeat-tap debounce: one check-in per credential per minute (a reader fires several reads). */
export const tapDebounce = new StringKeyspace<{ tenant: string; credential: string }>(cluster, {
  keyPattern: "attendance/tap/:tenant/:credential",
  defaultExpiry: expireInSeconds(60),
});
