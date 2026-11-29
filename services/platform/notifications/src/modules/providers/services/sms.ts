import type { SmsProviderId } from "@academorix/domain";
import { appMeta } from "encore.dev";

import { assertFakesAllowed } from "../../../../../../lib/provider-mode";

/*
 * The SMS port (spec 048, design "ChannelProvider" narrowed to SMS for Phase 1). One interface,
 * two adapters — Unifonic and Twilio — so switching an academy's provider changes no campaign,
 * template or audience (7.6). Adapters never log a number, a body or a credential; errors are
 * a code (`ProviderError.code`) plus the provider's own short code.
 *
 * Network access goes through `providerFetch` so tests replace it (`setProviderFetchForTests`):
 * `encore test` never reaches a provider and needs no secret. Without a test double, test runs
 * answer a simulated success (like Expo push).
 */

export type ProviderErrorCode =
  | "AUTH"
  | "SENDER_INVALID"
  | "RECIPIENT_INVALID"
  | "RATE_LIMIT"
  | "UNKNOWN";

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    /** The provider's own short code (`twilio:20003`), never a credential or a number. */
    readonly providerCode: string,
  ) {
    super(`${code} (${providerCode})`);
  }
}

/** Decrypted credentials — only ever held in memory inside send / verify / webhook paths. */
export type SmsCredentials = Readonly<Record<string, string>>;

export interface SmsSendInput {
  /** E.164 number. */
  to: string;
  /** Sender ID / number / Messaging Service SID. */
  from: string;
  body: string;
  idempotencyKey: string;
  /** Delivery-status callback URL (signed by the provider). */
  statusCallbackUrl: string | null;
}

export interface SmsSendResult {
  providerMessageId: string;
  /** Billable segments as the provider counts them. */
  units: number;
}

export type SmsDeliveryStatus = "sent" | "delivered" | "failed" | "bounced";

export interface WebhookRequest {
  /** The full public URL the provider called (Twilio signs it). */
  url: string;
  headers: Record<string, string>;
  rawBody: string;
}

export type ParsedWebhook =
  | { kind: "status"; providerMessageId: string; status: SmsDeliveryStatus; units: number | null }
  | { kind: "inbound"; from: string; text: string }
  | null;

export interface CredentialField {
  name: string;
  label: string;
  /** Secret fields are masked inputs; every field is write-only once stored. */
  secret: boolean;
}

export interface SmsProvider {
  readonly id: SmsProviderId;
  /** The BYO form's fields (names only). */
  readonly credentialFields: readonly CredentialField[];
  /** Sender format check (no network). */
  validateSender(from: string): boolean;
  /** A read-only provider call proving the credentials work. @throws ProviderError */
  verifyCredentials(creds: SmsCredentials): Promise<void>;
  /** @throws ProviderError */
  send(input: SmsSendInput, creds: SmsCredentials): Promise<SmsSendResult>;
  /** Signature check over the raw request; false ⇒ the webhook answers 401 (7.8). */
  verifyWebhook(req: WebhookRequest, creds: SmsCredentials): boolean;
  parseWebhook(req: WebhookRequest): ParsedWebhook;
  /**
   * Whether the provider itself already answers this opt-out keyword (Twilio's built-in STOP
   * handling) — then we must not reply a second time (6.4 "once").
   */
  repliesToKeyword(text: string): boolean;
}

// --- network seam --------------------------------------------------------------------------------

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
let testFetch: FetchLike | null = null;

/** Tests only: route provider HTTP calls to a fake. `null` restores the default. */
export function setProviderFetchForTests(f: FetchLike | null) {
  assertFakesAllowed("setProviderFetchForTests");
  testFetch = f;
}

export async function providerFetch(url: string, init: RequestInit): Promise<Response> {
  if (testFetch) return testFetch(url, init);
  if (appMeta().environment.type === "test")
    // No network in `encore test`: a simulated accepted message.
    return new Response(JSON.stringify({ simulated: true }), { status: 200 });
  return fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
}

/** E.164: "+" then 8–15 digits. */
export const isE164 = (n: string) => /^\+[1-9]\d{7,14}$/.test(n);

/** Lower-cased header lookup. */
export const header = (h: Record<string, string>, name: string) =>
  h[name] ??
  h[name.toLowerCase()] ??
  Object.entries(h).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
