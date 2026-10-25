import { StructKeyspace, expireInHours, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../lib/cache-cluster";
import type { IdempotencyKey, IdempotencyRecord } from "../../lib/idempotency";

/** Replay store for this service's writes (not money — best effort is enough here). */
export const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {
  keyPattern: "assistant/idem/:tenant/:op/:key",
  defaultExpiry: expireInHours(24),
});

/**
 * Spec 058 E.42: a write the MCP billing tools previewed, waiting for the person's yes. Single
 * use (deleted when used), the person's own (keyed by tenant + user), and it expires.
 */
export interface McpConfirmKey {
  tenant: string;
  user: string;
  token: string;
}
export interface McpConfirmation {
  tool: string;
  /** The exact arguments that were previewed (canonical JSON). */
  args: string;
  /** Epoch ms after which the yes no longer counts. */
  expiresAt: number;
}
export const mcpConfirmations = new StructKeyspace<McpConfirmKey, McpConfirmation>(cluster, {
  keyPattern: "assistant/mcp-confirm/:tenant/:user/:token",
  defaultExpiry: expireInMinutes(15),
});
