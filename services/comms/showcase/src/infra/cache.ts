import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../platform/service-kit/cache-cluster";

import type {
  IdempotencyKey,
  IdempotencyRecord,
} from "../../../../platform/service-kit/idempotency";

export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "showcase/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});
