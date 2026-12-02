import { createHmac } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";
import { assertFakesAllowed, fakeProviders } from "#lib/provider-mode";
import { previewWhatsApp } from "./preview.function";
import { header, ProviderError, providerFetch, type WebhookRequest } from "../services/sms.service";
import {
  contextOf,
  forwardedOf,
  interactivePayload,
  replyOf,
  templateText,
  type MetaInboundMessage,
  type WhatsAppInteractiveMessage,
  type WhatsAppQuickReply,
  type WhatsAppReply,
} from "./whatsapp-interactive-message";

export { templateText };

/*
 * The WhatsApp port: Meta's WhatsApp Cloud API (Graph API). Three message kinds —
 *   template     an approved template (required outside the 24-hour customer-service window),
 *                optionally with quick-reply payloads for its buttons (ACA-2734)
 *   text         a free-form "session" message (only inside the window, after the person wrote)
 *   interactive  reply buttons or a list message (ACA-2734; session only, like text); the pure
 *                rules and reply parsing are in whatsapp-interactive-message.ts
 * Delivery statuses and inbound messages arrive on one signed webhook (X-Hub-Signature-256,
 * HMAC-SHA256 of the raw body under the app secret). Never logs a number, a body or a
 * credential; errors are a ProviderError code plus Meta's numeric code (`whatsapp:131026`).
 * Network goes through `providerFetch` (tests replace it; `encore test` never reaches Meta).
 */

export const GRAPH_VERSION = "v21.0";

export interface WhatsAppCredentials {
  accessToken: string;
  appSecret: string;
  phoneNumberId: string;
}

export type WhatsAppMessage =
  | {
      kind: "template";
      name: string;
      language: string;
      params: string[];
      /** Quick-reply payloads for the template's buttons (echoed back when one is pressed). */
      buttons?: WhatsAppQuickReply[];
    }
  | { kind: "text"; body: string }
  | WhatsAppInteractiveMessage;

export interface WhatsAppSendInput {
  /** E.164 number. */
  to: string;
  message: WhatsAppMessage;
  /** Echoed back on status webhooks (`biz_opaque_callback_data`): routes a status to its academy. */
  callbackData: string | null;
}

export type WhatsAppStatus = "sent" | "delivered" | "read" | "failed";

/*
 * Both of Academorix's numbers (the academy messaging number and the assistant's own, ACA-2733)
 * share this webhook. `phoneNumberId` is the receiving number Meta names in each change
 * (`value.metadata.phone_number_id`); whatsapp.ts routes every event by it. `sentAt` is Meta's
 * message `timestamp` (seconds, read as milliseconds): the assistant refuses a stale one.
 * `reply` is set only for a pressed reply button, a picked list row or a template quick-reply
 * button (ACA-2734), never for typed text; `text` is then the button's or row's title.
 * `contextMessageId` is the message it answers.
 */
export type WhatsAppEvent =
  | {
      kind: "status";
      providerMessageId: string;
      status: WhatsAppStatus;
      callbackData: string | null;
      error: string | null;
      phoneNumberId?: string;
    }
  | {
      kind: "inbound";
      from: string;
      text: string;
      providerMessageId?: string;
      phoneNumberId?: string;
      sentAt?: number;
      reply?: WhatsAppReply;
      contextMessageId?: string;
      /** ACA-2735: Meta marked it forwarded (someone else's words). */
      forwarded?: boolean;
    };

/** Meta error codes that mean the 24-hour window is closed (send a template instead). */
export const WINDOW_CLOSED = "whatsapp:131047";

const AUTH_CODES = new Set([0, 10, 190, 200]);
const RATE_CODES = new Set([4, 80007, 130429, 131048, 131056]);
const RECIPIENT_CODES = new Set([131026, 131021, 131030]);

/** A template's components: body parameters (when it has any) and quick-reply payloads. */
function templateComponents(m: Extract<WhatsAppMessage, { kind: "template" }>) {
  return [
    ...(m.params.length
      ? [
          {
            type: "body",
            parameters: m.params.map((text) => ({ type: "text", text: templateText(text) })),
          },
        ]
      : []),
    ...(m.buttons ?? []).map((b) => ({
      type: "button",
      sub_type: "quick_reply",
      index: String(b.index),
      parameters: [{ type: "payload", payload: b.payload }],
    })),
  ];
}

/** The message part of a send (exported for tests). */
export function messageBody(m: WhatsAppMessage): Record<string, unknown> {
  switch (m.kind) {
    case "text":
      return { type: "text", text: { body: m.body.slice(0, 4096), preview_url: false } };
    case "interactive":
      return { type: "interactive", interactive: interactivePayload(m.interactive) };
    case "template":
      return {
        type: "template",
        template: {
          name: m.name,
          language: { code: m.language },
          components: templateComponents(m),
        },
      };
  }
}

function bodyFor(input: WhatsAppSendInput) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to.replace(/^\+/, ""),
    ...(input.callbackData ? { biz_opaque_callback_data: input.callbackData.slice(0, 512) } : {}),
    ...messageBody(input.message),
  };
}

export const whatsappCloud = {
  id: "whatsapp_cloud" as const,

  /** @throws ProviderError */
  async send(
    input: WhatsAppSendInput,
    creds: WhatsAppCredentials,
  ): Promise<{ providerMessageId: string }> {
    let r: Response;
    try {
      r = await providerFetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(creds.phoneNumberId)}/messages`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${creds.accessToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(bodyFor(input)),
        },
      );
    } catch {
      throw new ProviderError("UNKNOWN", "whatsapp:network");
    }
    const json = (await r.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { code?: number };
      simulated?: boolean;
    };
    const id = json.messages?.[0]?.id ?? (json.simulated ? `wamid.simulated.${Date.now()}` : null);
    if (r.ok && id) return { providerMessageId: id };
    const code = json.error?.code ?? r.status;
    const providerCode = `whatsapp:${code}`;
    if (r.status === 401 || AUTH_CODES.has(code)) throw new ProviderError("AUTH", providerCode);
    if (RATE_CODES.has(code)) throw new ProviderError("RATE_LIMIT", providerCode);
    if (RECIPIENT_CODES.has(code)) throw new ProviderError("RECIPIENT_INVALID", providerCode);
    throw new ProviderError("UNKNOWN", providerCode);
  },

  /** `X-Hub-Signature-256: sha256=<hex HMAC of the raw body under the app secret>`. */
  verifyWebhook(req: Pick<WebhookRequest, "headers" | "rawBody">, appSecret: string): boolean {
    const sig = header(req.headers, "x-hub-signature-256");
    if (!sig || !appSecret) return false;
    return safeEqual(sig, `sha256=${whatsappSignature(appSecret, req.rawBody)}`);
  },

  parseWebhook(rawBody: string): WhatsAppEvent[] {
    let body: {
      entry?: {
        changes?: {
          value?: {
            metadata?: { phone_number_id?: string };
            statuses?: {
              id?: string;
              status?: string;
              biz_opaque_callback_data?: string;
              errors?: { code?: number }[];
            }[];
            messages?: (MetaInboundMessage & {
              from?: string;
              id?: string;
              timestamp?: string;
              text?: { body?: string };
            })[];
          };
        }[];
      }[];
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      return [];
    }
    const out: WhatsAppEvent[] = [];
    for (const e of body.entry ?? [])
      for (const c of e.changes ?? []) {
        const receiver = c.value?.metadata?.phone_number_id;
        const to =
          typeof receiver === "string" && receiver !== "" ? { phoneNumberId: receiver } : {};
        for (const s of c.value?.statuses ?? []) {
          if (!s.id || !["sent", "delivered", "read", "failed"].includes(s.status ?? "")) continue;
          out.push({
            kind: "status",
            providerMessageId: s.id,
            status: s.status as WhatsAppStatus,
            callbackData: s.biz_opaque_callback_data ?? null,
            error: s.errors?.[0]?.code != null ? `whatsapp:${s.errors[0].code}` : null,
            ...to,
          });
        }
        for (const m of c.value?.messages ?? []) {
          // A typed text is never a reply; a pressed button or picked row carries its title as text.
          const reply = m.type === "text" ? null : replyOf(m);
          const text = m.text?.body ?? m.button?.text ?? reply?.title;
          if (!m.from || text == null) continue;
          const seconds = Number(m.timestamp);
          const context = contextOf(m);
          out.push({
            kind: "inbound",
            from: `+${m.from.replace(/^\+/, "")}`,
            text,
            providerMessageId: m.id,
            ...to,
            ...(m.timestamp && Number.isFinite(seconds) ? { sentAt: seconds * 1000 } : {}),
            ...(reply ? { reply } : {}),
            ...(context ? { contextMessageId: context } : {}),
            ...(forwardedOf(m) ? { forwarded: true } : {}),
          });
        }
      }
    return out;
  },
};

export interface RemoteTemplate {
  name: string;
  language: string;
  /** Meta's review state: APPROVED | PENDING | REJECTED | PAUSED | DISABLED | … */
  status: string;
  category: string;
  rejectedReason: string | null;
}

interface TemplatePage {
  data?: {
    name?: string;
    language?: string;
    status?: string;
    category?: string;
    rejected_reason?: string;
  }[];
}

/** Meta's `message_templates` page → our rows (exported for tests). */
export function parseTemplates(json: TemplatePage): RemoteTemplate[] {
  const out: RemoteTemplate[] = [];
  for (const t of json.data ?? [])
    if (t.name && t.language && t.status)
      out.push({
        name: t.name,
        language: t.language.slice(0, 2),
        status: t.status,
        category: t.category ?? "UTILITY",
        rejectedReason:
          t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
      });
  return out;
}

/** Every template of a WhatsApp Business Account, with Meta's approval status. @throws ProviderError */
export async function listTemplates(
  businessAccountId: string,
  creds: Pick<WhatsAppCredentials, "accessToken">,
): Promise<RemoteTemplate[]> {
  const out: RemoteTemplate[] = [];
  let url: string | null =
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(businessAccountId)}/message_templates?limit=100&fields=name,language,status,category,rejected_reason`;
  // shortcut: capped at 10 pages (1000 templates); a business account has far fewer.
  for (let page = 0; url && page < 10; page++) {
    let r: Response;
    try {
      r = await providerFetch(url, { headers: { authorization: `Bearer ${creds.accessToken}` } });
    } catch {
      throw new ProviderError("UNKNOWN", "whatsapp:network");
    }
    const json = (await r.json().catch(() => ({}))) as TemplatePage & {
      paging?: { next?: string };
      error?: { code?: number };
    };
    if (!r.ok)
      throw new ProviderError(
        r.status === 401 ? "AUTH" : "UNKNOWN",
        `whatsapp:${json.error?.code ?? r.status}`,
      );
    out.push(...parseTemplates(json));
    url = json.paging?.next ?? null;
  }
  return out;
}

export type WhatsAppProvider = typeof whatsappCloud;

let override: Pick<WhatsAppProvider, "send"> | null = null;

/**
 * The test seam (provider-fakes brief): swap `send` for a fake. Refuses outside `encore test`
 * and previews.
 */
export function overrideWhatsAppSend(impl: Pick<WhatsAppProvider, "send"> | null) {
  if (impl) assertFakesAllowed("overrideWhatsAppSend");
  override = impl;
}

/**
 * Sends go through here so `fakeWhatsApp()` can record them (a preview records every send in
 * its inbox, providers/preview.ts); webhooks stay on `whatsappCloud`.
 */
export const whatsappSender = (): Pick<WhatsAppProvider, "send"> =>
  override ?? (fakeProviders() ? previewWhatsApp : whatsappCloud);

/** Hex HMAC-SHA256 of the raw body (exported for tests). */
export const whatsappSignature = (appSecret: string, rawBody: string) =>
  createHmac("sha256", appSecret).update(rawBody).digest("hex");
