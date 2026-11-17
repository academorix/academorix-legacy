// Academorix file contract:
// Purpose: domain, part of this unit.
// Boundary: what domain declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";

/*
 * Outbound webhooks — the pure part (ADR 0022): the public event catalog, the mappers from our
 * pub/sub events to catalog payloads, Standard Webhooks signing, endpoint URL rules and the retry
 * budget. No Encore import, so it is unit-tested directly.
 *
 * Payloads carry ids and non-personal facts only: no names, dates of birth, contact data,
 * medical or safeguarding data. An integrator reads details through the API with its own key.
 */

export const WEBHOOK_EVENTS = [
  { type: "athlete.registered", group: "people" },
  { type: "invoice.issued", group: "billing" },
  { type: "invoice.paid", group: "billing" },
  { type: "invoice.voided", group: "billing" },
  { type: "attendance.submitted", group: "attendance" },
  { type: "webhook.test", group: "webhooks" },
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number]["type"];

const TYPES = new Set<string>(WEBHOOK_EVENTS.map((e) => e.type));
export const isEventType = (v: string): v is WebhookEventType => TYPES.has(v);

/** One catalog event ready to fan out: `key` is stable per source event (redelivery is a no-op). */
export interface WebhookEvent {
  type: WebhookEventType;
  key: string;
  tenantId: string;
  occurredAt: string;
  data: Record<string, unknown>;
}

// --- mappers from the owners' topics (shapes kept structural: no import of their events.ts here) ---

export function fromAthleteRegistered(m: {
  dedupeKey: string;
  tenantId: string;
  scopeId: string;
  athleteId: string;
  enrollment: {
    enrollmentId: string;
    teamId: string;
    seasonId: string;
    sportKey: string;
    startedOn: string;
  } | null;
  source: string;
  occurredAt: string;
}): WebhookEvent {
  return {
    type: "athlete.registered",
    key: `athlete.registered:${m.dedupeKey}`,
    tenantId: m.tenantId,
    occurredAt: m.occurredAt,
    data: {
      athleteId: m.athleteId,
      scopeId: m.scopeId,
      source: m.source,
      enrollment: m.enrollment && {
        enrollmentId: m.enrollment.enrollmentId,
        teamId: m.enrollment.teamId,
        seasonId: m.enrollment.seasonId,
        sportKey: m.enrollment.sportKey,
        startedOn: m.enrollment.startedOn,
      },
    },
  };
}

const INVOICE_KINDS = {
  issued: "invoice.issued",
  paid: "invoice.paid",
  voided: "invoice.voided",
} as const;

/** Only issued / paid / voided are public; dunning steps stay internal (null). */
export function fromInvoiceChanged(m: {
  dedupeKey: string;
  tenantId: string;
  kind: string;
  invoiceId: string;
  number: string;
  athleteId: string | null;
  total: { amountMinor: number; currency: string };
  amountDue: { amountMinor: number; currency: string };
  dueOn: string;
  occurredAt: string;
}): WebhookEvent | null {
  const type = INVOICE_KINDS[m.kind as keyof typeof INVOICE_KINDS];
  if (!type) return null;
  return {
    type,
    key: `${type}:${m.dedupeKey}`,
    tenantId: m.tenantId,
    occurredAt: m.occurredAt,
    data: {
      invoiceId: m.invoiceId,
      number: m.number,
      athleteId: m.athleteId,
      total: { amountMinor: m.total.amountMinor, currency: m.total.currency },
      amountDue: { amountMinor: m.amountDue.amountMinor, currency: m.amountDue.currency },
      dueOn: m.dueOn,
    },
  };
}

export function fromAttendanceSubmitted(m: {
  dedupeKey: string;
  tenantId: string;
  eventId: string;
  teamId: string;
  state: string;
  counts: { present: number; late: number; absent: number; excused: number };
  occurredAt: string;
}): WebhookEvent {
  return {
    type: "attendance.submitted",
    key: `attendance.submitted:${m.dedupeKey}`,
    tenantId: m.tenantId,
    occurredAt: m.occurredAt,
    data: {
      sessionId: m.eventId,
      teamId: m.teamId,
      state: m.state,
      counts: { ...m.counts },
    },
  };
}

/** The JSON body an endpoint receives. `id` is the `webhook-id` (same across retries / replays). */
export function envelope(
  messageId: string,
  e: Pick<WebhookEvent, "type" | "occurredAt" | "data">,
): string {
  return JSON.stringify({
    id: messageId,
    type: e.type,
    version: 1,
    occurredAt: e.occurredAt,
    data: e.data,
  });
}

// --- Standard Webhooks signing (https://www.standardwebhooks.com) ---------------------------------

const SECRET_PREFIX = "whsec_";

/** A fresh signing secret, shown to the academy once. */
export const newSigningSecret = (): string => SECRET_PREFIX + randomBytes(24).toString("base64");

const secretKey = (secret: string): Buffer =>
  Buffer.from(
    secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret,
    "base64",
  );

/** `v1,<base64 HMAC-SHA256(id.timestamp.body)>` — the `webhook-signature` header value. */
export function sign(
  secret: string,
  messageId: string,
  timestampSec: number,
  body: string,
): string {
  const mac = createHmac("sha256", secretKey(secret))
    .update(`${messageId}.${timestampSec}.${body}`)
    .digest("base64");
  return `v1,${mac}`;
}

/** What a receiver does (documented for integrators, used in our tests). */
export function verify(
  secret: string,
  headers: { id: string; timestamp: string; signature: string },
  body: string,
  nowSec: number,
  toleranceSec = 300,
): boolean {
  const ts = Number(headers.timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSec - ts) > toleranceSec) return false;
  const want = Buffer.from(sign(secret, headers.id, ts, body));
  return headers.signature
    .split(" ")
    .some((s) => s.length === want.length && timingSafeEqual(Buffer.from(s), want));
}

// --- endpoint URLs -----------------------------------------------------------------------------------

/**
 * A reason the URL is refused, or null. https only, no credentials, no IP literal, no local names.
 * A public hostname that resolves to a private address passes here; the worker re-checks every
 * resolved address at connect time (`isPublicAddress`, dispatch.ts), which also stops DNS rebinding.
 */
export function endpointUrlProblem(raw: string): string | null {
  if (raw.length > 2048) return "url is too long";
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "url is not valid";
  }
  if (u.protocol !== "https:") return "url must use https";
  if (u.username || u.password) return "url must not contain credentials";
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) return "url must use a hostname, not an IP address";
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/.test(host))
    return "url must be a public hostname";
  return null;
}

/** Non-public ranges (RFC 6890 special-purpose, private, loopback, link-local, multicast, NAT64, 6to4). */
const NON_PUBLIC = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  NON_PUBLIC.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 127], // :: and ::1
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  NON_PUBLIC.addSubnet(net, prefix, "ipv6");

/** True only for a globally routable unicast address; anything unparseable is not public. */
export function isPublicAddress(address: string): boolean {
  const ip = address.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip)?.[1];
  if (mapped) return isPublicAddress(mapped);
  if (ip.startsWith("::ffff:")) return false; // hex-form IPv4-mapped: refuse rather than decode
  const family = isIP(ip);
  if (family === 4) return !NON_PUBLIC.check(ip, "ipv4");
  if (family === 6) return !NON_PUBLIC.check(ip, "ipv6");
  return false;
}

// --- retries -------------------------------------------------------------------------------------------

/** Attempts in all (the first + Encore's retries, backing off 30 s → 1 h). */
export const MAX_ATTEMPTS = 8;

export type DeliveryStatus = "pending" | "retrying" | "succeeded" | "failed";

export const afterAttempt = (attempts: number, ok: boolean): DeliveryStatus =>
  ok ? "succeeded" : attempts >= MAX_ATTEMPTS ? "failed" : "retrying";

/** Event selection from a client: known types only, deduplicated, at least one. */
export function normalizeEvents(events: readonly string[]): WebhookEventType[] | string {
  const out = [...new Set(events)];
  if (!out.length) return "select at least one event";
  const bad = out.find((e) => !isEventType(e));
  return bad ? `unknown event type ${bad.slice(0, 40)}` : (out as WebhookEventType[]);
}
