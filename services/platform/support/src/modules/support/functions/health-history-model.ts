/*
 * Backlog I3: the ops dashboard's health history. Pure: what one hourly sample keeps of the
 * health answer, and how samples read back (oldest first, one per hour, gaps left as gaps).
 */

/** How long samples are kept, and the longest history the dashboard asks for. */
export const HEALTH_KEEP_DAYS = 30;
export const HEALTH_MAX_DAYS = 14;

export interface HealthSampleWire {
  sampledAt: string;
  /** The platform state word (`operational` | `maintenance`); null when config couldn't answer. */
  platform: string | null;
  /** Failed deliveries over the 24 h before the sample, all channels; null = unknown. */
  failedDeliveries: number | null;
  overdueQueued: number | null;
  failedJobs: number | null;
  openTickets: number | null;
}

export interface HealthNow {
  deliveries: {
    failed24h: { channel: string; count: number }[];
    overdueQueued: number;
    failedJobs24h: { kind: string; count: number }[];
  } | null;
  platform: { state: string } | null;
  openTickets: number | null;
}

const sum = (xs: readonly { count: number }[]) => xs.reduce((n, x) => n + x.count, 0);

/** The hour a sample belongs to (UTC, minutes cut), so a retried sweep writes the same row. */
export function sampleHour(now: Date): Date {
  const d = new Date(now);
  d.setUTCMinutes(0, 0, 0);
  return d;
}

/** Counts only: channel / kind breakdowns are summed, nothing else is kept. */
export function toSample(h: HealthNow, now: Date): HealthSampleWire {
  return {
    sampledAt: sampleHour(now).toISOString(),
    platform: h.platform?.state ?? null,
    failedDeliveries: h.deliveries ? sum(h.deliveries.failed24h) : null,
    overdueQueued: h.deliveries ? h.deliveries.overdueQueued : null,
    failedJobs: h.deliveries ? sum(h.deliveries.failedJobs24h) : null,
    openTickets: h.openTickets,
  };
}

/** Days asked for, clamped to 1…HEALTH_MAX_DAYS (default 7). */
export function historyDays(asked: number | undefined): number {
  if (asked === undefined || !Number.isFinite(asked)) return 7;
  return Math.min(HEALTH_MAX_DAYS, Math.max(1, Math.trunc(asked)));
}

/** Whether a sample shows trouble: what the dashboard marks in the strip. */
export function sampleTrouble(s: HealthSampleWire): boolean {
  return (
    s.platform === "maintenance" ||
    (s.failedDeliveries ?? 0) > 0 ||
    (s.overdueQueued ?? 0) > 0 ||
    (s.failedJobs ?? 0) > 0
  );
}
