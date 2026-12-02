// Academorix file contract:
// Purpose: Reads the platform flag wearables.webhookAuthV2 for the Footbar webhook intake (ACA-2952): briefly cached, the last answer kept when the store can't be read.
// Boundary: what webhook-auth-flag.service declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

/**
 * The Footbar webhook's hardened intake (ACA-2952, HIGH; `webhook-auth.function.ts`): token rotation
 * pair, minimum token length, replay window and rate limits. Global only; on in development and
 * staging, OFF in production until it is verified there, then a Platform Operator turns it on.
 */
export const WEBHOOK_AUTH_V2_FLAG = "wearables.webhookAuthV2";

/** How long one answer is reused: the webhook is public and must ack within 2 s. */
const CACHE_MS = 30_000;

let cached: { on: boolean; at: number } | null = null;

/** One flag answer: `store` is the flag store's own; `defaults` means the store couldn't be read. */
export interface WebhookAuthFlagAnswer {
  on: boolean;
  source: "store" | "defaults";
}

/**
 * Where the flag is read. A test replaces `flag` in its own process (as `consentGiverReads`);
 * handlers never do.
 */
export const webhookAuthReads: { flag: () => Promise<WebhookAuthFlagAnswer> } = {
  flag: () => config.platformCapabilityFlag({ key: WEBHOOK_AUTH_V2_FLAG }),
};

/**
 * Whether the hardened intake runs. A store answer is cached for `CACHE_MS`. A read that fails, or
 * comes from the catalogue defaults because the store is down, keeps the last store answer; with
 * none yet it takes the defaults' answer (off in production), or off when nothing answered, so a
 * flag-store blip never changes production's behaviour.
 */
export async function webhookAuthV2On(now = Date.now()): Promise<boolean> {
  if (cached && now - cached.at < CACHE_MS) return cached.on;
  try {
    const answer = await webhookAuthReads.flag();
    if (answer.source === "store") {
      cached = { on: answer.on, at: now };
      return answer.on;
    }
    return cached?.on ?? answer.on;
  } catch (e) {
    warn("footbar webhook: auth flag unreadable; last answer kept", {
      error: e instanceof Error ? e.name : "error",
    });
    return cached?.on ?? false;
  }
}

/** Tests only: forget the cached answer. */
export function resetWebhookAuthFlagCache(): void {
  cached = null;
}
