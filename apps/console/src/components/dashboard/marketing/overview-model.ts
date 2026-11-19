import type { AudienceView, CampaignSummary, MarketingOverview } from "@academorix/api";

/*
 * Pure rules of the Marketing overview (R1-95): every figure is a count or a rate taken from
 * reads the server already answers. No names of families, no addresses.
 */

/** A whole-number percentage, or null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

export interface LatestResults {
  campaigns: number;
  recipients: number;
  sent: number;
  deliveredRate: number | null;
  openRate: number | null;
  clickRate: number | null;
}

/** The latest campaigns' results rolled into one line; rates are of what was delivered. */
export function latestResults(latest: readonly CampaignSummary[]): LatestResults {
  const sentOnes = latest.filter((c) => c.state === "sent" || c.state === "sending");
  let recipients = 0;
  let sent = 0;
  let delivered = 0;
  let opened = 0;
  let clicked = 0;
  for (const c of sentOnes) {
    recipients += c.results.recipients;
    sent += c.results.sent;
    delivered += c.results.delivered;
    opened += c.results.opened;
    clicked += c.results.clicked;
  }
  return {
    campaigns: sentOnes.length,
    recipients,
    sent,
    deliveredRate: percent(delivered, sent),
    openRate: percent(opened, delivered),
    clickRate: percent(clicked, delivered),
  };
}

/** The earliest scheduled send that is still ahead of `now`. */
export function nextScheduled(
  items: readonly CampaignSummary[],
  now: Date,
): CampaignSummary | null {
  let best: CampaignSummary | null = null;
  let bestAt = Infinity;
  for (const c of items) {
    if (c.state !== "scheduled" || !c.sendAt) continue;
    const at = Date.parse(c.sendAt);
    if (!Number.isFinite(at) || at < now.getTime()) continue;
    if (at < bestAt) {
      best = c;
      bestAt = at;
    }
  }
  return best;
}

export interface AudienceSizes {
  /** The largest audiences first, never-previewed ones last. */
  top: readonly AudienceView[];
  total: number;
  /** Audiences never previewed (no size yet). */
  unsized: number;
}

export function audienceSizes(audiences: readonly AudienceView[], limit = 4): AudienceSizes {
  const sorted = [...audiences].sort((a, b) => (b.lastCount ?? -1) - (a.lastCount ?? -1));
  return {
    top: sorted.slice(0, limit),
    total: audiences.length,
    unsized: audiences.filter((a) => a.lastCount === null).length,
  };
}

/** Consent counts per channel in the given order; channels with no figure are dropped. */
export function consentRows<C extends string>(
  consented: MarketingOverview["consentedRecipients"],
  order: readonly C[],
): readonly { channel: C; count: number }[] {
  const map = consented as Partial<Record<string, number>>;
  return order.flatMap((channel) => {
    const count = map[channel];
    return typeof count === "number" ? [{ channel, count }] : [];
  });
}

/** True when a read was refused for lack of permission (the server's answer decides). */
export function isDenied(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; statusCode?: unknown };
  return e.code === "permission_denied" || e.statusCode === 403;
}
