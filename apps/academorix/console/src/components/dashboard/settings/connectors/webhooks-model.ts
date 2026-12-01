import type { WebhookDeliveryStatus } from "@academorix/api";

import type { FormValues } from "#components/dashboard/crud/index";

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

/* ---- Developer workbench: endpoint health (R1-80) ---------------------------------------- */

/** What the health card says about one endpoint, from the deliveries the log page holds. */
export type EndpointHealthState = "healthy" | "degraded" | "failing" | "quiet" | "paused";

export interface EndpointHealth {
  endpointId: string;
  state: EndpointHealthState;
  /** Finished deliveries (delivered + failed) in the sample. */
  finished: number;
  delivered: number;
  failed: number;
  /** Pending or retrying right now. */
  inFlight: number;
  /** Whole percent of finished deliveries that arrived, null with none finished. */
  successPercent: number | null;
  /** Median time of the deliveries that report one, in milliseconds. */
  medianMs: number | null;
  /** The newest failure's short code (or HTTP status) and time; never a response body. */
  lastFailure: { code: string; at: string } | null;
}

interface HealthEndpoint {
  id: string;
  enabled: boolean;
}

interface HealthDelivery {
  endpointId: string;
  status: WebhookDeliveryStatus;
  lastStatusCode: number | null;
  lastError: string | null;
  durationMs: number | null;
  lastAttemptAt: string | null;
  createdAt: string;
}

const median = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
};

/**
 * One line per endpoint. Failing: the newest finished delivery failed, or under half arrived.
 * Degraded: some failed (under 95% arrived). Quiet: nothing finished in the sample. A paused
 * endpoint says paused whatever its history.
 */
export function endpointHealth(
  endpoints: readonly HealthEndpoint[],
  deliveries: readonly HealthDelivery[],
): EndpointHealth[] {
  return endpoints.map((e) => {
    const mine = deliveries
      .filter((d) => d.endpointId === e.id)
      .sort((a, b) =>
        (b.lastAttemptAt ?? b.createdAt).localeCompare(a.lastAttemptAt ?? a.createdAt),
      );
    const finished = mine.filter((d) => d.status === "succeeded" || d.status === "failed");
    const delivered = finished.filter((d) => d.status === "succeeded").length;
    const failed = finished.length - delivered;
    const newestFailure = mine.find((d) => d.status === "failed");
    const successPercent =
      finished.length === 0 ? null : Math.floor((delivered * 100) / finished.length);
    let state: EndpointHealthState;
    if (!e.enabled) state = "paused";
    else if (successPercent === null) state = "quiet";
    else if (finished[0]!.status === "failed" || successPercent < 50) state = "failing";
    else if (successPercent < 95) state = "degraded";
    else state = "healthy";
    return {
      endpointId: e.id,
      state,
      finished: finished.length,
      delivered,
      failed,
      inFlight: mine.length - finished.length,
      successPercent,
      medianMs: median(mine.flatMap((d) => (d.durationMs === null ? [] : [d.durationMs]))),
      lastFailure: newestFailure
        ? {
            code:
              newestFailure.lastError ??
              (newestFailure.lastStatusCode === null
                ? "unknown"
                : `http_${newestFailure.lastStatusCode}`),
            at: newestFailure.lastAttemptAt ?? newestFailure.createdAt,
          }
        : null,
    };
  });
}

/** The card's lead: the worst state among the endpoints that are on. */
export function overallHealth(rows: readonly EndpointHealth[]): EndpointHealthState | null {
  const on = rows.filter((r) => r.state !== "paused");
  if (rows.length === 0) return null;
  if (on.length === 0) return "paused";
  for (const s of ["failing", "degraded", "healthy"] as const)
    if (on.some((r) => r.state === s)) return s;
  return "quiet";
}
