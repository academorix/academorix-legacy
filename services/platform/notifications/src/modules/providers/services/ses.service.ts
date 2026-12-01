import { createHash } from "node:crypto";

import { error } from "encore.dev/log";

import {
  fromPlain,
  replyToFor,
  tagSafe,
  type EmailInput,
  type EmailProvider,
  type SendOutcome,
} from "../functions/email.function";
import { signV4 } from "../functions/sigv4.function";
import { ProviderError, providerFetch, type ProviderErrorCode } from "./sms.service";

/*
 * Amazon SES v2 adapter (`POST /v2/email/outbound-emails`, SigV4 on `node:crypto`, no AWS SDK).
 *
 * The message goes as RAW MIME so everything Resend carried keeps working exactly: From (the
 * academy's name), Reply-To, any custom header (`List-Unsubscribe`, `List-Unsubscribe-Post` on
 * marketing mail), attachments (the `.ics` of a session, an invoice PDF), Bcc (the SES
 * `Destination`, never a header) and tags (`EmailTags`: `tenant` + `delivery`, echoed on the SNS
 * events that `ses-webhook.ts` reads). SES has no idempotency key: a retry after a lost answer
 * can send twice, where Resend would have deduplicated.
 *
 * Never logs a key, an address, a subject or a body. The region is configuration; nothing here
 * assumes SES exists in it: an unreachable endpoint or an unverified identity is a provider
 * error (`failed`), never a send through another provider.
 */

export interface SesConfig {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  /** "" = none (no bounce / complaint / delivery events reach `ses-webhook.ts`). */
  configurationSet: string;
}

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const RESERVED = new Set([
  "from",
  "to",
  "cc",
  "bcc",
  "subject",
  "reply-to",
  "date",
  "message-id",
  "mime-version",
  "content-type",
  "content-transfer-encoding",
]);

const CRLF = "\r\n";
const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const wrap = (b: string) => b.replace(/(.{76})/g, `$1${CRLF}`).replace(/\r\n$/, "");
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");

/** RFC 2047 encoded words (≤ 75 chars each, never splitting a character) for a non-ASCII header value. */
export function encodeWords(value: string, sep = `${CRLF} `): string {
  const v = oneLine(value);
  if (isAscii(v)) return v;
  const words: string[] = [];
  let cur = "";
  for (const ch of v) {
    if (Buffer.byteLength(cur + ch) > 42) {
      words.push(cur);
      cur = "";
    }
    cur += ch;
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${b64(w)}?=`).join(sep);
}

/** `Name <address>` with the display name encoded when it needs it. */
export function formatFrom(from: string, sep = `${CRLF} `): string {
  const m = /^(.*?)\s*<([^<>\r\n]+)>$/.exec(from);
  if (!m) return oneLine(from);
  const name = oneLine(m[1]!.trim());
  if (!name) return m[2]!;
  const shown = !isAscii(name)
    ? encodeWords(name, sep)
    : /[()<>[\]:;@\\,."]/.test(name)
      ? `"${name.replace(/(["\\])/g, "\\$1")}"`
      : name;
  return `${shown} <${m[2]}>`;
}

/** The raw MIME message (CRLF lines): multipart/mixed → multipart/alternative (text, html) + attachments. */
export function buildMime(input: EmailInput): string {
  const seed = createHash("sha256").update(input.idempotencyKey).digest("hex").slice(0, 24);
  const mixed = `=_acad_m_${seed}`;
  const alt = `=_acad_a_${seed}`;
  const head: string[] = [
    `From: ${formatFrom(fromPlain(input))}`,
    `To: ${oneLine(input.to)}`,
    ...(replyToFor(input) ? [`Reply-To: ${oneLine(replyToFor(input)!)}`] : []),
    `Subject: ${encodeWords(input.subject)}`,
    "MIME-Version: 1.0",
  ];
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    if (!/^[A-Za-z0-9-]+$/.test(name) || RESERVED.has(name.toLowerCase())) continue;
    head.push(`${name}: ${oneLine(value)}`);
  }
  head.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
  const part = (type: string, text: string) =>
    [
      `--${alt}`,
      `Content-Type: ${type}; charset=UTF-8`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap(b64(text)),
    ].join(CRLF);
  const body = [
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    part("text/plain", input.text),
    part("text/html", input.html),
    `--${alt}--`,
    "",
  ].join(CRLF);
  const attachments = (input.attachments ?? []).map((a) => {
    const type = oneLine(a.content_type ?? "application/octet-stream");
    const name = encodeWords(a.filename).replace(/"/g, "'");
    return [
      `--${mixed}`,
      `Content-Type: ${type}; name="${name}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${name}"`,
      "",
      wrap(a.content.replace(/\s+/g, "")),
      "",
    ].join(CRLF);
  });
  return `${head.join(CRLF)}${CRLF}${CRLF}${body}${CRLF}${attachments.join(CRLF)}${attachments.length ? CRLF : ""}--${mixed}--${CRLF}`;
}

export interface SesRequestBody {
  FromEmailAddress: string;
  Destination: { ToAddresses: string[]; BccAddresses?: string[] };
  Content: { Raw: { Data: string } };
  EmailTags?: { Name: string; Value: string }[];
  ConfigurationSetName?: string;
}

/** The `SendEmail` request body (exported for tests). */
export function buildSesRequest(input: EmailInput, configurationSet: string): SesRequestBody {
  return {
    // One line: the API field is not a header, so encoded words are joined by a space.
    FromEmailAddress: formatFrom(fromPlain(input), " "),
    Destination: {
      ToAddresses: [input.to],
      ...(input.bcc?.length ? { BccAddresses: input.bcc } : {}),
    },
    Content: { Raw: { Data: b64(buildMime(input)) } },
    ...(input.tags
      ? {
          EmailTags: Object.entries(input.tags).map(([Name, Value]) => ({
            Name: tagSafe(Name),
            Value: tagSafe(Value),
          })),
        }
      : {}),
    ...(configurationSet ? { ConfigurationSetName: configurationSet } : {}),
  };
}

/** AWS's error type from the `x-amzn-errortype` header or the body's `__type` / `code`. */
const awsErrorType = (r: Response, body: Record<string, unknown>): string => {
  const raw = r.headers.get("x-amzn-errortype") ?? String(body.__type ?? body.code ?? "");
  return (raw.split(":")[0] ?? "").split("#").pop() ?? "";
};

/** Map an SES answer to the shared `ProviderError` codes. */
export function mapSesError(status: number, type: string, message: string): ProviderError {
  const providerCode = `ses:${type || `http_${status}`}`;
  const code = ((): ProviderErrorCode => {
    if (
      [
        "UnrecognizedClientException",
        "InvalidSignatureException",
        "IncompleteSignature",
        "AccessDeniedException",
        "ExpiredTokenException",
        "InvalidClientTokenId",
        "MissingAuthenticationToken",
        "SignatureDoesNotMatch",
      ].includes(type) ||
      status === 401
    )
      return "AUTH";
    if (
      [
        "AccountSuspendedException",
        "SendingPausedException",
        "MailFromDomainNotVerifiedException",
        "NotFoundException",
      ].includes(type)
    )
      return "SENDER_INVALID";
    if (
      ["TooManyRequestsException", "ThrottlingException", "LimitExceededException"].includes(type)
    )
      return "RATE_LIMIT";
    // A 400 BadRequestException naming a bad address is the twin of Resend's 422: final, not retried.
    if (
      type === "BadRequestException" &&
      /illegal address|invalid address|invalid email/i.test(message)
    )
      return "RECIPIENT_INVALID";
    if (type === "MessageRejected") {
      // Both are 400s whose text tells them apart; the text is matched, never logged.
      if (/illegal address|invalid address|invalid email/i.test(message))
        return "RECIPIENT_INVALID";
      if (/not verified|identit|sandbox|not authorized|region|not available/i.test(message))
        return "SENDER_INVALID";
    }
    return "UNKNOWN";
  })();
  return new ProviderError(code, providerCode);
}

const ENDPOINT_PATH = "/v2/email/outbound-emails";

/** Send one message. @throws ProviderError (a non-2xx answer) or a network error. */
export async function sesSend(
  input: EmailInput,
  cfg: SesConfig,
  now = new Date(),
): Promise<{ messageId: string }> {
  const host = `email.${cfg.region}.amazonaws.com`;
  const body = JSON.stringify(buildSesRequest(input, cfg.configurationSet));
  const signed = signV4({
    method: "POST",
    host,
    path: ENDPOINT_PATH,
    contentType: "application/json",
    body,
    region: cfg.region,
    service: "ses",
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    now,
  });
  const r = await providerFetch(`https://${host}${ENDPOINT_PATH}`, {
    method: "POST",
    headers: { ...signed, host },
    body,
  });
  const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (r.ok && typeof json.MessageId === "string") return { messageId: json.MessageId };
  throw mapSesError(r.status, awsErrorType(r, json), String(json.message ?? json.Message ?? ""));
}

/** The SES adapter: outcomes only, never a throw; nothing sensitive in a log line. */
export const sesEmail: EmailProvider<SesConfig> = {
  id: "ses",
  async send(input, cfg): Promise<SendOutcome> {
    if (!REGION.test(cfg.region)) {
      error("email not sent: email.ses.region is not an AWS region name");
      return { status: "failed", error: "ses:bad_region" };
    }
    try {
      const { messageId } = await sesSend(input, cfg);
      return { status: "sent", providerRef: messageId };
    } catch (e) {
      if (e instanceof ProviderError) {
        if (e.code === "AUTH" || e.code === "SENDER_INVALID")
          // Identity not verified, account paused, key refused: an outage until the owner fixes it.
          error("email not sent: SES refused the sender or the credentials", {
            code: e.code,
            providerCode: e.providerCode,
            region: cfg.region,
          });
        return {
          status: e.code === "RECIPIENT_INVALID" ? "bounced" : "failed",
          error: `ses:${e.code}:${e.providerCode.replace(/^ses:/, "")}`,
        };
      }
      // fetch's TypeError("fetch failed") carries the OS code as `cause.code`.
      const cause = (e as { cause?: { code?: string } } | null)?.cause?.code;
      if (cause === "ENOTFOUND") {
        error("email not sent: no SES endpoint answers for this region (is SES offered there?)", {
          region: cfg.region,
        });
        return { status: "failed", error: "ses:region_unavailable" };
      }
      return { status: "failed", error: "ses:network" };
    }
  },
};
