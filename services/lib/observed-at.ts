import { APIError } from "encore.dev/api";

const OBSERVED_PAST_MS = 12 * 3_600_000;
const OBSERVED_FUTURE_MS = 5 * 60_000;

/**
 * `observedAt` of an offline-queued write (desk check-in, attendance mark): bounded so a stale or
 * skewed device can't backdate the log. Absent = now.
 */
export function observedAtOrNow(iso: string | undefined, now = Date.now()): Date {
  if (iso === undefined) return new Date(now);
  const t = Date.parse(iso);
  if (Number.isNaN(t) || t < now - OBSERVED_PAST_MS || t > now + OBSERVED_FUTURE_MS)
    throw APIError.invalidArgument("observedAt must be within the last 12 hours");
  return new Date(t);
}
