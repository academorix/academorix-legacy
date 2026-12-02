import { createVerify } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { assistant } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { applyEmailEvent, type Kind } from "./email-webhooks.action";
import type { WebhookRequest } from "../../providers/services/sms.service";
import { json, readBody, type WebhookResult } from "./webhooks.action";

/*
 * Amazon SES delivery events (the SES twin of `email-webhooks.ts`):
 *
 *   POST /notifications/webhooks/ses   PUBLIC (Amazon SNS → us)
 *
 * SES publishes Bounce / Complaint / Delivery events through a configuration set to an SNS topic
 * that has this URL as an HTTPS subscription. There is no shared secret: the message is signed
 * by SNS, so before anything in it is acted on:
 *
 *   1. the signing certificate URL must be EXACTLY `https://sns.<email.ses.region>.amazonaws.com/
 *      SimpleNotificationService-<hex>.pem` (no port, user info, query or fragment; a loose
 *      `sns.*.amazonaws.com` pattern would admit the S3 bucket "sns", whose owner could serve a
 *      certificate of their own and sign anything);
 *   2. the signature (version 1 SHA1 or version 2 SHA256 over the documented string) must verify
 *      against that certificate — a mismatch answers 401 and changes nothing;
 *   3. the topic ARN must be `arn:aws:sns:<email.ses.region>:<email.ses.accountId>:<topic>` (and
 *      `<topic>` is `email.ses.topic` when that is set): anyone can make an SNS topic that signs
 *      validly, so a foreign topic answers 403. It is checked BEFORE the certificate is fetched
 *      (the ARN is signed, so the signature still covers it), so a stranger's message costs no fetch.
 *
 * A SubscriptionConfirmation is confirmed (one GET of its `SubscribeURL`, which must itself be
 * on that region's SNS host) only after all three. Without `email.ses.accountId` every request
 * answers 503 and logs a warning at most once a minute (SNS retries, so nothing is lost once it is
 * set). `email.ses.topic` pins the topic name too (empty = any topic of the account). After the
 * signature and topic pass, a message whose Timestamp is unparsable, over an hour old or over five
 * minutes ahead is answered 200 `{ignored:true}` with one warning (SNS re-sends with the ORIGINAL
 * Timestamp for about an hour, so the window cannot be shorter; it bounds a captured message's
 * replay). A repeated message needs no memory of its own: see `applyEmailEvent`, where a repeat
 * changes nothing.
 *
 * The events carry the same tags as Resend's (`tenant` + `delivery`, set by `ses.ts`), so an event
 * finds its academy and delivery row with no cross-tenant lookup, then goes through the same
 * `applyEmailEvent` as Resend: delivered → `delivered`; Permanent bounce → `bounced` + address
 * suppressed; complaint → address suppressed for marketing + marketing opt-out. Transient
 * bounces are SES's to retry. Never logs an address, a message id or a body.
 *
 * ACA-2738, the Academorix Assistant by email: SES also RECEIVES mail for the assistant's address
 * (`email.assistantInbound`), and a receipt rule publishes each email to its own SNS topic in the
 * same account and region, subscribed to this same URL. A message from that topic passes the same
 * three checks (it counts as trusted only when its ARN names exactly that topic); its "Received"
 * notifications are handed, as SNS delivered them, to the assistant (`receiveAssistantEmail`,
 * internal), which applies the channel's own rules (SPF / DKIM / DMARC, a linked sender, once).
 * Nothing else from that topic is acted on, and a "Received" notification from any other topic is
 * ignored. The hand-over's failure is logged once a minute without content and still answered 200
 * (the assistant records every email once; SNS resending it would run nothing).
 */

interface SnsMessage {
  Type?: string;
  MessageId?: string;
  TopicArn?: string;
  Message?: string;
  Subject?: string;
  Timestamp?: string;
  Token?: string;
  SubscribeURL?: string;
  SignatureVersion?: string;
  Signature?: string;
  SigningCertURL?: string;
}

export interface SesWebhookDeps {
  /** `email.ses.region` / `email.ses.accountId`: the one topic the webhook trusts. */
  region: string;
  accountId: string;
  /** `email.ses.topic`: the one topic name trusted ("" = any topic of the account). */
  topic?: string;
  /**
   * ACA-2738 `email.assistantInbound.topic`: the topic SES's receipt rule publishes the assistant's
   * mail to ("" or absent = no inbound mail is handed on).
   */
  inboundTopic?: string;
  /** ACA-2738: hand one "Received" notification (the SNS message body) to the assistant. */
  inbound?: (message: string) => Promise<void>;
  /** The PEM at a (host-checked) certificate URL. */
  fetchCert: (url: string) => Promise<string>;
  /** One GET of a (host-checked) SubscribeURL. */
  confirm: (url: string) => Promise<boolean>;
  /** The logger (default: Encore's). Tests inject a recorder to prove no address ever reaches it. */
  log?: { error: typeof error; warn: typeof warn };
}

/**
 * The normalised certificate URL when it is exactly `https://sns.<region>.amazonaws.com/
 * SimpleNotificationService-<hex>.pem` for the CONFIGURED region, else null. Nothing else is
 * ever fetched.
 */
export function snsCertUrl(raw: string, region: string): string | null {
  try {
    const u = new URL(raw);
    if (
      u.protocol !== "https:" ||
      u.hostname !== `sns.${region}.amazonaws.com` ||
      u.port ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !/^\/SimpleNotificationService-[0-9a-f]+\.pem$/.test(u.pathname)
    )
      return null;
    return `https://${u.hostname}${u.pathname}`;
  } catch {
    return null;
  }
}

export const isSnsCertUrl = (raw: string, region: string) => snsCertUrl(raw, region) !== null;

const NOTIFICATION_FIELDS = ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"];
const CONFIRMATION_FIELDS = [
  "Message",
  "MessageId",
  "SubscribeURL",
  "Timestamp",
  "Token",
  "TopicArn",
  "Type",
];

/** The string SNS signs: `Name\nValue\n` per field, in the documented (alphabetical) order. */
export function snsStringToSign(m: SnsMessage): string | null {
  const fields = m.Type === "Notification" ? NOTIFICATION_FIELDS : CONFIRMATION_FIELDS;
  let out = "";
  for (const f of fields) {
    const v = (m as Record<string, string | undefined>)[f];
    if (v === undefined) {
      if (f === "Subject") continue; // optional on a Notification
      return null;
    }
    out += `${f}\n${v}\n`;
  }
  return out;
}

/** True when `Signature` verifies over the string to sign under the certificate (or public key) PEM. */
export function verifySnsSignature(m: SnsMessage, pem: string): boolean {
  const toSign = snsStringToSign(m);
  if (toSign === null || !m.Signature) return false;
  const alg =
    m.SignatureVersion === "1" ? "RSA-SHA1" : m.SignatureVersion === "2" ? "RSA-SHA256" : null;
  if (!alg) return false;
  try {
    return createVerify(alg).update(toSign, "utf8").verify(pem, m.Signature, "base64");
  } catch {
    return false;
  }
}

const topicMatches = (
  arn: string,
  d: Pick<SesWebhookDeps, "region" | "accountId" | "topic" | "inboundTopic">,
) => {
  if (isInboundTopic(arn, d)) return true;
  const prefix = `arn:aws:sns:${d.region}:${d.accountId}:`;
  if (!arn.startsWith(prefix)) return false;
  const name = arn.slice(prefix.length);
  return d.topic ? name === d.topic : /^[A-Za-z0-9_-]{1,256}$/.test(name);
};

/** ACA-2738: the ARN is exactly the assistant's inbound topic (none configured = never). */
const isInboundTopic = (
  arn: string,
  d: Pick<SesWebhookDeps, "region" | "accountId" | "inboundTopic">,
): boolean =>
  !!d.inboundTopic &&
  /^[A-Za-z0-9_-]{1,256}$/.test(d.inboundTopic) &&
  arn === `arn:aws:sns:${d.region}:${d.accountId}:${d.inboundTopic}`;

const HOUR = 3_600_000;
const AHEAD = 300_000;
const CERT_MAX_BYTES = 16 * 1024;
const WARN_EVERY = 60_000;

/** A warning at most once a minute per key: anyone can POST here, so a flood must not flood the log. */
const lastWarn = new Map<string, number>();
function warnOnce(
  key: string,
  now: Date,
  log: Pick<NonNullable<SesWebhookDeps["log"]>, "warn">,
  text: string,
) {
  const last = lastWarn.get(key);
  if (last !== undefined && now.getTime() - last < WARN_EVERY) return;
  lastWarn.set(key, now.getTime());
  log.warn(text);
}
/** Tests: forget the once-a-minute throttle state. */
export const resetSesWebhookThrottleForTests = () => lastWarn.clear();

interface SesEvent {
  eventType?: string;
  mail?: {
    messageId?: string;
    timestamp?: string;
    destination?: string[];
    tags?: Record<string, string[] | string>;
  };
  open?: { timestamp?: string };
  click?: { timestamp?: string };
  bounce?: {
    bounceType?: string;
    timestamp?: string;
    bouncedRecipients?: { emailAddress?: string }[];
  };
  complaint?: { timestamp?: string; complainedRecipients?: { emailAddress?: string }[] };
  delivery?: { timestamp?: string; recipients?: string[] };
}

const tag = (e: SesEvent, name: string): string | undefined => {
  const v = e.mail?.tags?.[name];
  return Array.isArray(v) ? v[0] : v;
};

/** Map one SES event to the shared kind; Transient / Undetermined bounces are SES's to retry. */
function sesKind(e: SesEvent): { kind: Kind; addresses: string[]; at?: string } | null {
  const list = (xs: ({ emailAddress?: string } | undefined)[] | undefined) =>
    (xs ?? []).flatMap((x) => (x?.emailAddress ? [x.emailAddress] : []));
  switch (e.eventType) {
    case "Delivery":
      return {
        kind: "delivered",
        addresses: e.delivery?.recipients ?? [],
        at: e.delivery?.timestamp,
      };
    case "Bounce":
      return e.bounce?.bounceType === "Permanent"
        ? { kind: "bounced", addresses: list(e.bounce.bouncedRecipients), at: e.bounce.timestamp }
        : null;
    case "Complaint":
      return {
        kind: "complained",
        addresses: list(e.complaint?.complainedRecipients),
        at: e.complaint?.timestamp,
      };
    // Open / Click name no recipient: the message's destination is the candidate list (the row's
    // hash picks the right one, as for Resend's opened / clicked).
    case "Open":
      return { kind: "opened", addresses: e.mail?.destination ?? [], at: e.open?.timestamp };
    case "Click":
      return { kind: "clicked", addresses: e.mail?.destination ?? [], at: e.click?.timestamp };
    default:
      return null;
  }
}

/** ACA-2738: whether an SNS message body is SES's "Received" notification (read, nothing kept). */
function isReceivedNotification(message: string): boolean {
  try {
    const v: unknown = JSON.parse(message);
    return typeof v === "object" && v !== null && "notificationType" in v
      ? v.notificationType === "Received"
      : false;
  } catch {
    return false;
  }
}

/** The verified handling of one SNS delivery (exported for tests: the config and the network are passed in). */
export async function handleSesWebhook(
  req: Pick<WebhookRequest, "rawBody">,
  deps: SesWebhookDeps | null,
  now = new Date(),
): Promise<WebhookResult> {
  if (!deps?.accountId || !deps.region) {
    // Anyone can POST here: a warning, at most once a minute, never one error per request.
    warnOnce(
      "unconfigured",
      now,
      deps?.log ?? { warn },
      "ses webhook refused: email.ses.accountId is not set in this environment",
    );
    return json(503, { error: "not configured" });
  }
  const log = deps.log ?? { error, warn };
  let m: SnsMessage;
  try {
    m = JSON.parse(req.rawBody) as SnsMessage;
  } catch {
    return json(400, { error: "invalid body" });
  }
  if (!m || typeof m !== "object") return json(400, { error: "invalid body" });
  if (
    typeof m.SigningCertURL !== "string" ||
    typeof m.Signature !== "string" ||
    typeof m.TopicArn !== "string" ||
    typeof m.Type !== "string"
  )
    return json(401, { error: "unauthorized" });
  const certUrl = snsCertUrl(m.SigningCertURL, deps.region);
  if (!certUrl) return json(401, { error: "unauthorized" });
  // Before any fetch: the ARN is part of what is signed, so the verification below still covers it.
  if (!topicMatches(m.TopicArn, deps)) {
    log.warn("ses webhook refused: a message from another topic");
    return json(403, { error: "forbidden" });
  }
  let pem: string;
  try {
    pem = await deps.fetchCert(certUrl);
  } catch {
    warnOnce("fetch", now, log, "ses webhook: the SNS signing certificate could not be fetched");
    return json(503, { error: "temporarily unavailable" });
  }
  if (!verifySnsSignature(m, pem)) return json(401, { error: "unauthorized" });
  // Signed by an SNS topic that is ours. Replays: only a message inside the window is acted on.
  const sent = m.Timestamp ? Date.parse(m.Timestamp) : Number.NaN;
  if (Number.isNaN(sent) || now.getTime() - sent > HOUR || sent - now.getTime() > AHEAD) {
    log.warn("ses webhook: a message outside the one-hour timestamp window was ignored");
    return json(200, { ok: true, ignored: true });
  }
  if (m.Type === "SubscriptionConfirmation") {
    let ok = false;
    try {
      const u = m.SubscribeURL ? new URL(m.SubscribeURL) : null;
      if (
        u &&
        u.protocol === "https:" &&
        u.hostname === `sns.${deps.region}.amazonaws.com` &&
        !u.port &&
        !u.username &&
        !u.password &&
        !u.hash &&
        u.pathname === "/" &&
        u.searchParams.get("Action") === "ConfirmSubscription" &&
        u.searchParams.get("TopicArn") === m.TopicArn
      )
        ok = await deps.confirm(u.toString());
    } catch {
      ok = false;
    }
    if (!ok) {
      log.error("ses webhook: the SNS subscription could not be confirmed");
      return json(503, { error: "temporarily unavailable" });
    }
    return json(200, { ok: true, confirmed: true });
  }
  if (m.Type !== "Notification" || typeof m.Message !== "string")
    return json(200, { ok: true, ignored: true });
  // ACA-2738: the assistant's inbound topic carries received mail only, handed on as it came.
  if (isInboundTopic(m.TopicArn, deps)) {
    if (!deps.inbound || !isReceivedNotification(m.Message))
      return json(200, { ok: true, ignored: true });
    try {
      await deps.inbound(m.Message);
    } catch {
      warnOnce("inbound", now, log, "ses webhook: an assistant email could not be handed over");
    }
    return json(200, { ok: true, received: true });
  }
  let ev: SesEvent;
  try {
    ev = JSON.parse(m.Message) as SesEvent;
  } catch {
    return json(200, { ok: true, ignored: true });
  }
  const mapped = sesKind(ev);
  const tenantId = tag(ev, "tenant");
  const messageId = ev.mail?.messageId;
  if (!mapped || !tenantId || !messageId) return json(200, { ok: true, ignored: true });
  try {
    fromPublicId("tenant", tenantId);
  } catch {
    return json(200, { ok: true, ignored: true });
  }
  const stamp = mapped.at ?? ev.mail?.timestamp;
  const at = stamp && !Number.isNaN(Date.parse(stamp)) ? new Date(stamp) : now;
  await applyEmailEvent({
    source: "ses",
    kind: mapped.kind,
    tenantId,
    providerRef: messageId,
    deliveryId: tag(ev, "delivery"),
    addresses: mapped.addresses,
    at,
    now,
  });
  return json(200, { ok: true });
}

const certCache = new Map<string, string>();

/** The body, refusing more than `max` bytes (an honest certificate is ~1.6 kB). */
async function readCapped(r: Response, max: number): Promise<string> {
  const len = Number(r.headers.get("content-length") ?? 0);
  if (len > max || !r.body) throw new Error("certificate too large");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error("certificate too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function fetchCert(url: string): Promise<string> {
  const hit = certCache.get(url);
  if (hit) return hit;
  const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!r.ok) throw new Error("certificate fetch failed");
  const pem = await readCapped(r, CERT_MAX_BYTES);
  if (certCache.size > 8) certCache.clear();
  certCache.set(url, pem);
  return pem;
}

async function confirm(url: string): Promise<boolean> {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
  return r.ok;
}

/** `POST /notifications/webhooks/ses` — PUBLIC (SNS → us): SNS-signed and topic-checked; 401 / 403 otherwise. */
export const sesWebhook = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/notifications/webhooks/ses",
  },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      const { ses, assistantInbound } = envConfig().email;
      const { region, accountId, topic } = ses;
      const inboundTopic = assistantInbound.address ? assistantInbound.topic : "";
      result = await handleSesWebhook(
        { rawBody: await readBody(req) },
        accountId
          ? {
              region,
              accountId,
              topic,
              inboundTopic,
              inbound: async (message) => {
                await assistant.receiveAssistantEmail({ message });
              },
              fetchCert,
              confirm,
            }
          : null,
      );
    } catch (e) {
      error("ses webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = json(500, { error: "temporarily unavailable" });
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);
