import { createHmac, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";

/**
 * Inbound webhooks: the one shared verifier (ACA-2984, ADR 0047 amendment "Inbound webhook
 * standard", Proposed).
 *
 * Every signed delivery that reaches Academorix from a Connection or a partner app is checked here,
 * once, instead of each Connection writing its own check. The standard is Standard Webhooks v1, the
 * same scheme our outbound deliveries use (ADR 0022, `sign` / `verify` in `domain.function.ts`):
 *
 * - headers `webhook-id`, `webhook-timestamp`, `webhook-signature`;
 * - `webhook-signature` holds one or more space-separated `v1,<base64 HMAC-SHA256>` values;
 * - the MAC is over `<webhook-id>.<webhook-timestamp>.<raw body bytes>`, so it binds the timestamp
 *   and the exact body (and the id the receiver dedupes on);
 * - the key is a per-academy or per-app secret (`whsec_<base64>`); during a rotation the caller
 *   passes the current and the previous secret and either one verifies;
 * - the timestamp must be within 5 minutes of now, before or after (the replay window);
 * - optionally the sender's published egress IPs: when the caller passes `allowedSources`, a
 *   delivery from any other address is refused before the MAC is computed.
 *
 * Pure: no Encore import, no I/O, no clock (the caller passes `nowSec`), so it is unit-tested
 * directly. Reading the secret (sealed, never logged), deduping on the returned `messageId` and
 * rate limiting stay with the caller. Nothing calls this yet: no existing Connection is moved onto
 * it by ACA-2984.
 */

/** The replay window in seconds: a timestamp further than this from now, either way, is refused. */
export const INBOUND_REPLAY_WINDOW_SEC = 300;

/** The largest body the verifier will MAC (1 MiB); a bigger delivery is refused unread. */
export const INBOUND_MAX_BODY_BYTES = 1_048_576;

/** The most signatures read from one `webhook-signature` header (rotation needs two). */
export const INBOUND_MAX_SIGNATURES = 8;

/** The three Standard Webhooks headers, lower case. */
export const INBOUND_HEADERS = {
  id: "webhook-id",
  timestamp: "webhook-timestamp",
  signature: "webhook-signature",
} as const;

/** Why a delivery was refused. A stable, value-free code: safe to log and to count. */
export type InboundRefusal =
  | "no_secret"
  | "missing_header"
  | "malformed_header"
  | "stale_timestamp"
  | "body_too_large"
  | "source_not_allowed"
  | "bad_signature";

/** The verifier's answer: the id to dedupe on when it passes, a refusal code when it does not. */
export type InboundVerdict =
  | { ok: true; messageId: string; timestampSec: number }
  | { ok: false; reason: InboundRefusal };

/** A header bag as Node and Encore raw endpoints hand it over (names in any case). */
export type InboundHeaders = Readonly<Record<string, string | readonly string[] | undefined>>;

/** What the caller knows about one delivery and its sender. */
export interface InboundDelivery {
  /** The request headers. */
  headers: InboundHeaders;
  /** The raw body exactly as received: the MAC is over these bytes, never a re-serialised copy. */
  body: string | Uint8Array;
  /** The secrets that may have signed it: the current one first, the previous one during a rotation. */
  secrets: readonly string[];
  /** Now, in whole Unix seconds (passed in so the check is deterministic). */
  nowSec: number;
  /** The connecting address, when the caller has it (needed only with `allowedSources`). */
  remoteAddress?: string | null;
  /** Optional egress allow-list: CIDRs (`203.0.113.0/24`, `2001:db8::/32`) or single addresses. */
  allowedSources?: readonly string[];
  /** Override of the 5-minute window, in seconds. Only a test or a documented provider sets it. */
  toleranceSec?: number;
}

const SECRET_PREFIX = "whsec_";
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,256}$/;
const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const MAX_SIGNATURE_HEADER = 2048;

/**
 * Checks one inbound delivery against the standard. Order: secret present, headers present and
 * well formed, body size, egress allow-list, replay window, then the MAC (constant-time compare).
 *
 * @param delivery - The headers, raw body, candidate secrets and clock of one delivery.
 * @returns `{ ok: true, messageId, timestampSec }` or `{ ok: false, reason }`.
 */
export function verifyInboundDelivery(delivery: InboundDelivery): InboundVerdict {
  const keys = delivery.secrets.map(secretKey).filter((k): k is Buffer => k !== null);
  if (keys.length === 0) return refuse("no_secret");

  const id = header(delivery.headers, INBOUND_HEADERS.id);
  const timestamp = header(delivery.headers, INBOUND_HEADERS.timestamp);
  const signature = header(delivery.headers, INBOUND_HEADERS.signature);
  if (id === null || timestamp === null || signature === null) return refuse("missing_header");
  if (
    !ID_PATTERN.test(id) ||
    !TIMESTAMP_PATTERN.test(timestamp) ||
    signature.length > MAX_SIGNATURE_HEADER
  )
    return refuse("malformed_header");

  const body =
    typeof delivery.body === "string" ? Buffer.from(delivery.body, "utf8") : delivery.body;
  if (body.byteLength > INBOUND_MAX_BODY_BYTES) return refuse("body_too_large");

  if (delivery.allowedSources !== undefined) {
    if (!sourceAllowed(delivery.remoteAddress ?? null, delivery.allowedSources))
      return refuse("source_not_allowed");
  }

  const timestampSec = Number(timestamp);
  const tolerance = delivery.toleranceSec ?? INBOUND_REPLAY_WINDOW_SEC;
  if (!Number.isSafeInteger(timestampSec) || Math.abs(delivery.nowSec - timestampSec) > tolerance)
    return refuse("stale_timestamp");

  const offered = signatures(signature);
  if (offered.length === 0) return refuse("malformed_header");

  const signed = Buffer.concat([Buffer.from(`${id}.${timestamp}.`, "utf8"), body]);
  for (const key of keys) {
    const want = createHmac("sha256", key).update(signed).digest();
    if (offered.some((mac) => mac.length === want.length && timingSafeEqual(mac, want)))
      return { ok: true, messageId: id, timestampSec };
  }
  return refuse("bad_signature");
}

/**
 * True when `address` is inside one of `allowed` (CIDR or single address, IPv4 or IPv6). An
 * unknown or unparseable address, or an empty list, is never allowed. An IPv4-mapped IPv6 address
 * (`::ffff:198.51.100.7`) is checked as its IPv4 form.
 *
 * @param address - The connecting address, or null when the caller does not have it.
 * @param allowed - The sender's published egress ranges.
 * @returns Whether the delivery may come from this address.
 */
export function sourceAllowed(address: string | null, allowed: readonly string[]): boolean {
  if (address === null) return false;
  const lower = address.toLowerCase();
  const ip = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower)?.[1] ?? lower;
  const family = isIP(ip);
  if (family === 0) return false;
  const list = new BlockList();
  let entries = 0;
  for (const entry of allowed) {
    const [net, bits] = entry.trim().toLowerCase().split("/");
    const netFamily = isIP(net ?? "");
    if (netFamily === 0 || net === undefined) continue;
    const max = netFamily === 4 ? 32 : 128;
    const prefix = bits === undefined ? max : Number(bits);
    if (
      !Number.isInteger(prefix) ||
      prefix < 0 ||
      prefix > max ||
      (bits !== undefined && !/^\d+$/.test(bits))
    )
      continue;
    list.addSubnet(net, prefix, netFamily === 4 ? "ipv4" : "ipv6");
    entries += 1;
  }
  if (entries === 0) return false;
  return list.check(ip, family === 4 ? "ipv4" : "ipv6");
}

/** The HMAC key of a `whsec_<base64>` secret (the prefix is optional); null when empty. */
function secretKey(secret: string): Buffer | null {
  const raw = secret.startsWith(SECRET_PREFIX) ? secret.slice(SECRET_PREFIX.length) : secret;
  const key = Buffer.from(raw, "base64");
  return key.length === 0 ? null : key;
}

/** One header value by case-insensitive name; a repeated header or an empty value counts as absent. */
function header(headers: InboundHeaders, name: string): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    const one = typeof value === "string" ? value : value?.length === 1 ? value[0] : undefined;
    const trimmed = one?.trim() ?? "";
    return trimmed === "" ? null : trimmed;
  }
  return null;
}

/** The decoded `v1` MACs in a `webhook-signature` header; other versions are ignored. */
function signatures(value: string): Buffer[] {
  const out: Buffer[] = [];
  for (const part of value.split(" ")) {
    if (out.length >= INBOUND_MAX_SIGNATURES) break;
    const [version, mac] = part.split(",", 2);
    if (version !== "v1" || mac === undefined || !/^[A-Za-z0-9+/]+={0,2}$/.test(mac)) continue;
    out.push(Buffer.from(mac, "base64"));
  }
  return out;
}

/** A refusal verdict. */
const refuse = (reason: InboundRefusal): InboundVerdict => ({ ok: false, reason });
