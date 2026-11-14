import { createVerify } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import { envConfig } from "../../lib/env-config";
import { applyEmailEvent, type Kind } from "./email-webhooks";
import type { WebhookRequest } from "./providers/sms";
import { json, readBody, type WebhookResult } from "./webhooks";

/*
 * Amazon SES delivery events (the SES twin of `email-webhooks.ts`):
 *
 *   POST /notifications/webhooks/ses   PUBLIC (Amazon SNS → us)
 *
 * SES publishes Bounce / Complaint / Delivery events through a configuration set to an SNS topic
 * that has this URL as an HTTPS subscription. There is no shared secret: the message is signed
 * by SNS, so before anything in it is acted on:
 *
 *   1. the signing certificate URL must be https on `sns.<region>.amazonaws.com` (a `.pem`);
 *   2. the signature (version 1 SHA1 or version 2 SHA256 over the documented string) must verify
 *      against that certificate — a mismatch answers 401 and changes nothing;
 *   3. the topic ARN must be `arn:aws:sns:<email.ses.region>:<email.ses.accountId>:<topic>`: anyone
 *      can make an SNS topic that signs validly, so a foreign topic answers 403.
 *
 * A SubscriptionConfirmation is confirmed (one GET of its `SubscribeURL`, which must itself be
 * on that region's SNS host) only after all three. Without `email.ses.accountId` every request
 * answers 503 and logs an error (SNS retries, so nothing is lost once it is set).
 *
 * The events carry the same tags as Resend's (`tenant` + `delivery`, set by `ses.ts`), so an event
 * finds its academy and delivery row with no cross-tenant lookup, then goes through the same
 * `applyEmailEvent` as Resend: delivered → `delivered`; Permanent bounce → `bounced` + address
 * suppressed; complaint → address suppressed for marketing + marketing opt-out. Transient
 * bounces are SES's to retry. Never logs an address, a message id or a body.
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
  /** The PEM at a (host-checked) certificate URL. */
  fetchCert: (url: string) => Promise<string>;
  /** One GET of a (host-checked) SubscribeURL. */
  confirm: (url: string) => Promise<boolean>;
  /** The logger (default: Encore's). Tests inject a recorder to prove no address ever reaches it. */
  log?: { error: typeof error; warn: typeof warn };
}

/** https://sns.<region>.amazonaws.com/….pem — nothing else is ever fetched. */
export function isSnsCertUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      /^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(u.hostname) &&
      !u.port &&
      !u.username &&
      !u.password &&
      u.pathname.endsWith(".pem")
    );
  } catch {
    return false;
  }
}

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

const topicMatches = (arn: string, d: Pick<SesWebhookDeps, "region" | "accountId">) =>
  arn.startsWith(`arn:aws:sns:${d.region}:${d.accountId}:`) &&
  /^[A-Za-z0-9_-]{1,256}$/.test(arn.slice(`arn:aws:sns:${d.region}:${d.accountId}:`.length));

interface SesEvent {
  eventType?: string;
  mail?: { messageId?: string; timestamp?: string; tags?: Record<string, string[] | string> };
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
function sesKind(e: SesEvent): { kind: Kind; address: string | null; at?: string } | null {
  switch (e.eventType) {
    case "Delivery":
      return {
        kind: "delivered",
        address: e.delivery?.recipients?.[0] ?? null,
        at: e.delivery?.timestamp,
      };
    case "Bounce":
      return e.bounce?.bounceType === "Permanent"
        ? {
            kind: "bounced",
            address: e.bounce.bouncedRecipients?.[0]?.emailAddress ?? null,
            at: e.bounce.timestamp,
          }
        : null;
    case "Complaint":
      return {
        kind: "complained",
        address: e.complaint?.complainedRecipients?.[0]?.emailAddress ?? null,
        at: e.complaint?.timestamp,
      };
    default:
      return null;
  }
}

/** The verified handling of one SNS delivery (exported for tests: the config and the network are passed in). */
export async function handleSesWebhook(
  req: Pick<WebhookRequest, "rawBody">,
  deps: SesWebhookDeps | null,
  now = new Date(),
): Promise<WebhookResult> {
  if (!deps?.accountId || !deps.region) {
    (deps?.log ?? { error }).error(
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
  if (!isSnsCertUrl(m.SigningCertURL)) return json(401, { error: "unauthorized" });
  let pem: string;
  try {
    pem = await deps.fetchCert(m.SigningCertURL);
  } catch {
    log.error("ses webhook: the SNS signing certificate could not be fetched");
    return json(503, { error: "temporarily unavailable" });
  }
  if (!verifySnsSignature(m, pem)) return json(401, { error: "unauthorized" });
  // Signed — by someone's SNS. Only our account + region's topic may talk to us.
  if (!topicMatches(m.TopicArn, deps)) {
    log.warn("ses webhook refused: a validly signed message from another topic");
    return json(403, { error: "forbidden" });
  }
  if (m.Type === "SubscriptionConfirmation") {
    let ok = false;
    try {
      const u = m.SubscribeURL ? new URL(m.SubscribeURL) : null;
      if (
        u &&
        u.protocol === "https:" &&
        u.hostname === `sns.${deps.region}.amazonaws.com` &&
        !u.port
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
    address: mapped.address,
    at,
    now,
  });
  return json(200, { ok: true });
}

const certCache = new Map<string, string>();

async function fetchCert(url: string): Promise<string> {
  const hit = certCache.get(url);
  if (hit) return hit;
  const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!r.ok) throw new Error("certificate fetch failed");
  const pem = await r.text();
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
  { expose: true, auth: false, method: "POST", path: "/notifications/webhooks/ses" },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      const { region, accountId } = envConfig().email.ses;
      result = await handleSesWebhook(
        { rawBody: await readBody(req) },
        accountId ? { region, accountId, fetchCert, confirm } : null,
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
