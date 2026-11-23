import { envConfig, type EmailProviderId, type EnvConfig } from "../../../lib/env-config";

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

/**
 * The From a message carries. The addresses come from `envConfig().email.from` only (never written
 * here). A name gives "Elite Academy via Academorix <addr>" (stripped of address syntax); none
 * gives "Academorix <addr>". The reply-to is separate and unchanged: the academy's verified one.
 */
export function fromWithName(
  name: string | null | undefined,
  sender: "academy" | "account" = "academy",
  from: EnvConfig["email"]["from"] = envConfig().email.from,
): string {
  const clean = (name ?? "")
    .replace(/[<>"\r\n@]/g, "")
    .trim()
    .slice(0, 60);
  return clean ? `${clean} via Academorix <${from[sender]}>` : `Academorix <${from[sender]}>`;
}

/**
 * The From the message carries: the sender class decides the domain, the academy's name the display
 * name. `from` is for tests (a given environment's addresses); the default is the running one's.
 */
export const fromFor = (
  input: Pick<EmailInput, "fromName" | "sender">,
  from?: EnvConfig["email"]["from"],
) => fromWithName(input.fromName, input.sender ?? (input.fromName ? "academy" : "account"), from);

/** Tag names and values both: [A-Za-z0-9_-] only (both providers' limit). */
export const tagSafe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");
