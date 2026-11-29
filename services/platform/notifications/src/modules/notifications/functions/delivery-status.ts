import type { DeliveryE } from "../../../database/entities/entities";

/*
 * One delivery status model for every provider webhook (backlog 13.4): Meta, Twilio, Unifonic and
 * Resend all reduce to `ProviderStatus` and go through `applyProviderStatus`, so the log reads the
 * same whatever the channel. Forward-only: queued → sent → delivered → read. `failed` / `bounced`
 * are final; `failed` never overwrites a delivered or read message, a hard `bounced` does; the reason lands in `lastError`.
 */
export type ProviderStatus = "sent" | "delivered" | "read" | "failed" | "bounced";

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/** Mutates `dl` and returns true when the row changed. */
export function applyProviderStatus(
  dl: Pick<DeliveryE, "status" | "attempts" | "lastError" | "nextRetryAt" | "updatedAt">,
  status: ProviderStatus,
  reason: string | null,
  at: Date,
  now = at,
): boolean {
  const cur = dl.status;
  if (cur === "skipped") return false;
  if (status === "failed" || status === "bounced") {
    // A hard bounce is authoritative even after `delivered`; a plain failure is not.
    if (cur === "failed" || cur === "bounced") return false;
    if (status === "failed" && (RANK[cur] ?? 0) >= RANK.delivered!) return false;
    dl.lastError = reason ?? status;
    dl.nextRetryAt = null; // the provider already retried the network
    dl.attempts = [...dl.attempts, { at: at.toISOString(), status, error: dl.lastError }];
  } else {
    if (cur === "failed" || cur === "bounced") return false; // final: a late callback never revives it
    if ((RANK[cur] ?? 0) >= RANK[status]!) return false;
    dl.lastError = null;
    dl.attempts = [...dl.attempts, { at: at.toISOString(), status }];
  }
  dl.status = status;
  dl.updatedAt = now;
  return true;
}
