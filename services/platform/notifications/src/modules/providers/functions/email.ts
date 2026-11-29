import { envConfig, type EmailProviderId, type EnvConfig } from "../../../../../../lib/env-config";

/*
 * The email port. One input, one outcome, two adapters — Resend (`resend.ts`) and Amazon SES
 * (`ses.ts`) — chosen by configuration (`envConfig().email.provider`), never by code. An adapter
 * never throws for a provider error, never logs an address, a body or a key: the outcome carries
 * a short code (`resend:<name>`, `ses:<code>:<aws error>`). There is no fallback between
 * adapters: all personal data must stay where the owner configured it (UAE), so a provider that
 * cannot send answers `failed` and the delivery log retries it on the normal policy.
 */

export type SendOutcome =
  | { status: "sent"; providerRef: string }
  | { status: "failed" | "bounced" | "skipped"; error: string };

export interface EmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  /** Display name shown before the address (marketing: the academy's from-name). */
  fromName?: string | null;
  /**
   * Which sender class this mail belongs to (ACA-2163). `academy`: mail sent for an academy
   * (notifications, digests, campaigns, lead and family mail) — From the sending subdomain.
   * `account`: Academorix's own mail (sign-in, verification, billing to an academy) — From the
   * root. Default: `academy` when `fromName` is set, else `account`.
   */
  sender?: "academy" | "account";
  replyTo?: string | null;
  /** Blind copies (finance e-mails: the academy's accounts team). */
  bcc?: string[];
  /** Extra headers, e.g. `List-Unsubscribe` on marketing mail (spec 048). */
  headers?: Record<string, string>;
  /**
   * Provider tags, echoed back on its webhooks (`email-webhooks.ts`, `ses-webhook.ts`): `tenant` +
   * `delivery` let a delivered / bounced event find its delivery row. Values: [A-Za-z0-9_-] only.
   */
  tags?: Record<string, string>;
  /** Attachments: `content` is base64 (e.g. the `.ics` of a session). */
  attachments?: { filename: string; content: string; content_type?: string }[];
}

export interface EmailProvider<Credentials> {
  readonly id: EmailProviderId;
  send(input: EmailInput, credentials: Credentials): Promise<SendOutcome>;
}

type Sender = "academy" | "account";
type FromAddresses = EnvConfig["email"]["from"];

/** The sender class of a message: explicit, else `academy` when it carries an academy name. */
export const senderOf = (input: Pick<EmailInput, "fromName" | "sender">): Sender =>
  input.sender ?? (input.fromName ? "academy" : "account");

/**
 * The display name, made safe for a header: no `<`, `>` or `@` (a name must never look like an
 * address), no control characters, at most 60 characters counted as code points (a surrogate pair
 * is never cut in half), then trimmed. Quotes and backslashes stay: the quoted-string escapes them.
 */
export function displayName(name: string | null | undefined): string {
  const clean = (name ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[<>@\u0000-\u001f\u007f]/g, "")
    .trim();
  return Array.from(clean).slice(0, 60).join("").trim();
}

/** The name and the bare address of the From a message carries (addresses come from `envConfig().email.from` only). */
export function fromParts(
  input: Pick<EmailInput, "fromName" | "sender">,
  from: FromAddresses = envConfig().email.from,
): { name: string; address: string } {
  const clean = displayName(input.fromName);
  return {
    name: clean ? `${clean} via Academorix` : "Academorix",
    address: from[senderOf(input)],
  };
}

/** An RFC 5322 display name: a plain phrase as it is, anything else (comma, quote, `()`, `:`, `;`, non-ASCII) as a quoted-string. */
export const quotedName = (name: string): string =>
  /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~ ]+$/.test(name) ? name : `"${name.replace(/(["\\])/g, "\\$1")}"`;

/**
 * The From header Resend gets: `"Smith, Jones FC via Academorix" <address>` (address from the env config,
 * (quoted when the name needs it). The reply-to is separate: `replyToFor`.
 */
export function fromFor(
  input: Pick<EmailInput, "fromName" | "sender">,
  from?: FromAddresses,
): string {
  const p = fromParts(input, from);
  return `${quotedName(p.name)} <${p.address}>`;
}

/** The unquoted `Name <address>` the SES adapter encodes itself (`ses.ts` `formatFrom`). */
export function fromPlain(
  input: Pick<EmailInput, "fromName" | "sender">,
  from?: FromAddresses,
): string {
  const p = fromParts(input, from);
  return `${p.name} <${p.address}>`;
}

/** `fromWithName(name, sender, from)`: the quoted From for a display name (kept for callers and tests). */
export const fromWithName = (
  name: string | null | undefined,
  sender: Sender = "academy",
  from?: FromAddresses,
) => fromFor({ fromName: name, sender }, from);

/**
 * Reply-To: the one the caller gave (the academy's verified reply-to, spec 057, or a lead's
 * address), else for academy mail `notifications@<root>`: `mail.academorix.com` has no inbox, so
 * a family's reply to a notification must not bounce. Account mail has none unless given.
 */
export function replyToFor(
  input: Pick<EmailInput, "fromName" | "sender" | "replyTo">,
  from: FromAddresses = envConfig().email.from,
): string | null {
  if (input.replyTo) return input.replyTo;
  return senderOf(input) === "academy" ? from.account : null;
}

/** Tag names and values both: [A-Za-z0-9_-] only (both providers' limit). */
export const tagSafe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");
