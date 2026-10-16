import { createHash, createHmac } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";
import { assertFakesAllowed, fakeProvidersSelected, onRestore } from "../../../lib/fakes";
import { header, ProviderError, providerFetch, type WebhookRequest } from "./sms";

/*
 * The WhatsApp port: Meta's WhatsApp Cloud API (Graph API). Two message kinds —
 *   template  an approved template (required outside the 24-hour customer-service window)
 *   text      a free-form "session" message (only inside the window, after the person wrote)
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
  | { kind: "template"; name: string; language: string; params: string[] }
  | { kind: "text"; body: string };

export interface WhatsAppSendInput {
  /** E.164 number. */
  to: string;
  message: WhatsAppMessage;
  /** Echoed back on status webhooks (`biz_opaque_callback_data`): routes a status to its academy. */
  callbackData: string | null;
}

export type WhatsAppStatus = "sent" | "delivered" | "read" | "failed";

export type WhatsAppEvent =
  | {
      kind: "status";
      providerMessageId: string;
      status: WhatsAppStatus;
      callbackData: string | null;
      error: string | null;
    }
  | { kind: "inbound"; from: string; text: string };

/** Meta error codes that mean the 24-hour window is closed (send a template instead). */
export const WINDOW_CLOSED = "whatsapp:131047";

const AUTH_CODES = new Set([0, 10, 190, 200]);
const RATE_CODES = new Set([4, 80007, 130429, 131048, 131056]);
const RECIPIENT_CODES = new Set([131026, 131021, 131030]);

/**
 * Template parameters can't hold new lines, tabs or more than four spaces in a row, and are
 * capped near 1024 characters: fold the text into one line.
 */
export const templateText = (s: string) =>
  s
    .replace(/\s*[\r\n\t]+\s*/g, " · ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 1000);

function bodyFor(input: WhatsAppSendInput) {
  const m = input.message;
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to.replace(/^\+/, ""),
    ...(input.callbackData ? { biz_opaque_callback_data: input.callbackData.slice(0, 512) } : {}),
    ...(m.kind === "text"
      ? { type: "text", text: { body: m.body.slice(0, 4096), preview_url: false } }
      : {
          type: "template",
          template: {
            name: m.name,
            language: { code: m.language },
            components: [
              {
                type: "body",
                parameters: m.params.map((text) => ({ type: "text", text: templateText(text) })),
              },
            ],
          },
        }),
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
            statuses?: {
              id?: string;
              status?: string;
              biz_opaque_callback_data?: string;
              errors?: { code?: number }[];
            }[];
            messages?: {
              from?: string;
              type?: string;
              text?: { body?: string };
              button?: { text?: string };
            }[];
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
        for (const s of c.value?.statuses ?? []) {
          if (!s.id || !["sent", "delivered", "read", "failed"].includes(s.status ?? "")) continue;
          out.push({
            kind: "status",
            providerMessageId: s.id,
            status: s.status as WhatsAppStatus,
            callbackData: s.biz_opaque_callback_data ?? null,
            error: s.errors?.[0]?.code != null ? `whatsapp:${s.errors[0].code}` : null,
          });
        }
        for (const m of c.value?.messages ?? []) {
          const text = m.text?.body ?? m.button?.text;
          if (!m.from || text == null) continue;
          out.push({ kind: "inbound", from: `+${m.from.replace(/^\+/, "")}`, text });
        }
      }
    return out;
  },
};

export type WhatsAppProvider = typeof whatsappCloud;

/** Hex HMAC-SHA256 of the raw body (exported for tests). */
export const whatsappSignature = (appSecret: string, rawBody: string) =>
  createHmac("sha256", appSecret).update(rawBody).digest("hex");

// --- the seam: override (tests) and the preview's `fake` provider --------------------------------

/** The send half of the port: what `whatsappProvider()` swaps. Verification and parsing stay real. */
export type WhatsAppSender = Pick<WhatsAppProvider, "send">;

let override: WhatsAppSender | null = null;

/** The one test seam (docs/plans/provider-fakes.md). Refuses outside `encore test` and previews. */
export function overrideWhatsAppProvider(impl: WhatsAppSender) {
  assertFakesAllowed("overrideWhatsAppProvider");
  override = impl;
  onRestore(restoreWhatsAppProvider);
}

export const restoreWhatsAppProvider = () => {
  override = null;
};

/** A PR preview's `fake` WhatsApp: no call to Meta; the id is stable per message content. */
const previewWhatsApp: WhatsAppSender = {
  async send(input) {
    const seed = `${input.to}:${input.callbackData ?? ""}:${JSON.stringify(input.message)}`;
    return {
      providerMessageId: `wamid.preview.${createHash("sha256").update(seed).digest("hex").slice(0, 24)}`,
    };
  },
};

/** An override, else (PR preview) the `fake` provider, else Meta's Cloud API. */
export const whatsappProvider = (): WhatsAppSender =>
  override ?? (fakeProvidersSelected() ? previewWhatsApp : whatsappCloud);
