import type { WebhookDeliveryStatus } from "@academorix/api";

import type { FormValues } from "../../crud/types";

/* Pure helpers for the webhooks settings page (rows 20.29 + 2.35) — no React, node-testable. */

export type DeliveryChip = "active" | "pending" | "processing" | "failed";

const CHIP: Record<WebhookDeliveryStatus, DeliveryChip> = {
  succeeded: "active",
  pending: "pending",
  retrying: "processing",
  failed: "failed",
};

export const deliveryLifecycle = (s: WebhookDeliveryStatus): DeliveryChip => CHIP[s];

/** A delivery still in Encore's retry loop is not replayed; a finished one may be. */
export const isReplayable = (s: WebhookDeliveryStatus): boolean =>
  s === "succeeded" || s === "failed";

/**
 * The create / update body from the drawer's values, or null while it is not sendable: an
 * https URL (the server re-checks it, including private addresses) and at least one event.
 */
export function endpointInput(
  v: FormValues,
): { url: string; events: string[]; description: string | null } | null {
  const url = typeof v.url === "string" ? v.url.trim() : "";
  const events = Array.isArray(v.events) ? [...(v.events as readonly string[])] : [];
  const description = typeof v.description === "string" ? v.description.trim() : "";
  if (!url.startsWith("https://") || url.length > 2048 || events.length === 0) return null;
  if (description.length > 200) return null;
  return { url, events, description: description || null };
}
