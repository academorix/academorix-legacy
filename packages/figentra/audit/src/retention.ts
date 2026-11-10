/**
 * Retention classes. Each action carries one; the event's `retainUntil` is
 * derived at write time so the sweep is a plain `WHERE retain_until < now()`.
 *
 * Purging the oldest events of a chain moves its anchor: `verifyChain()` takes
 * the purged tail's last hash as `anchor`, so a sweep never reads as tampering.
 * The periods are defaults for UAE / KSA; a tenant may lengthen, never shorten.
 */
/** An ISO 8601 instant (`2026-09-01T10:00:00.000Z`). */
export type Iso = string;

export type RetentionClass = "standard" | "financial" | "safeguarding" | "security" | "access";

export interface RetentionSpec {
  label: string;
  /** Whole years after `occurredAt`. */
  years: number;
  why: string;
}

export const RETENTION_CLASSES: Record<RetentionClass, RetentionSpec> = {
  standard: {
    label: "Standard",
    years: 3,
    why: "Operational changes to people, teams and seasons.",
  },
  financial: {
    label: "Financial",
    years: 10,
    why: "Invoices, payments, refunds and wallet movements — tax and commercial record keeping.",
  },
  safeguarding: {
    label: "Safeguarding",
    years: 25,
    why: "Medical, pickup, incident and safeguarding records of minors — kept into adulthood.",
  },
  security: { label: "Security", years: 1, why: "Sign-ins, sessions and access changes." },
  access: {
    label: "Access log",
    years: 3,
    why: 'Staff reads of sensitive records (the family\'s "who viewed" view).',
  },
};

export function retainUntil(occurredAt: Iso, cls: RetentionClass, extraYears = 0): Iso {
  const d = new Date(occurredAt);
  d.setUTCFullYear(d.getUTCFullYear() + RETENTION_CLASSES[cls].years + Math.max(0, extraYears));
  return d.toISOString();
}

export function isPastRetention(event: { retainUntil: Iso }, now: Date): boolean {
  return new Date(event.retainUntil).getTime() < now.getTime();
}
