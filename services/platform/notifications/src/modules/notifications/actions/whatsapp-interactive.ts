import { isStopKeyword, type WhatsAppMessage as ChannelWhatsAppMessage } from "@academorix/domain";
import { error, warn } from "encore.dev/log";

import { replayVerdict } from "../../../../../../academorix/assistant/src/modules/ai_consent/functions/security/channel-rules";
import { envConfig } from "../../../../../service-kit/env-config";
import {
  assertFakesAllowed,
  fakeProviders,
  PREVIEW_ACCOUNTS,
  PREVIEW_SIGNING,
} from "../../../../../service-kit/provider-mode";
import { readAppSecret } from "../../../../../service-kit/secrets";
import type { SendOutcome } from "../services/channels.service";
import { assistantWhatsAppInbound } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { ProviderError } from "../../providers/services/sms.service";
import {
  WINDOW_CLOSED,
  whatsappSender,
  type WhatsAppCredentials,
  type WhatsAppMessage,
} from "../../providers/functions/whatsapp.function";
import {
  fromChannelMessage,
  interactiveProblems,
  type WhatsAppReply,
} from "../../providers/functions/whatsapp-interactive-message";
import { e164, suppressionHmacs } from "../services/text-suppressions.service";
import {
  ASSISTANT_TEMPLATES,
  assistantTemplateKey,
  assistantTemplateProblems,
  isAssistantTemplateLanguage,
  pickAssistantTemplate,
  templateUsable,
  type AssistantTemplateKey,
  type AssistantTemplatePick,
  type CatalogueRow,
} from "./whatsapp-assistant-templates";
import { assistantCredentialsFrom, assistantMissingFrom } from "./whatsapp-assistant-readiness";
import {
  isStartKeyword,
  SESSION_WINDOW_MS,
  whatsappAppSecret,
  whatsappCredentials,
} from "../../whatsapp/services/whatsapp-send.service";
import { whatsAppAssistantAccessToken as assistantAccessToken } from "../../../infra/secrets";

/*
 * The Academorix Assistant's own WhatsApp sender (ACA-2733), kept apart from the academy
 * messaging number.
 *
 * Why: an inbound reply to the messaging number is relayed to "the person we last messaged on that
 * number" and lands in a staff-family message thread (whatsapp.ts `relayInbound`, then
 * comms/messaging). Those threads are safeguarding evidence. A message to the assistant must never
 * land there, and an academy message thread must never reach the assistant. So the assistant has
 * its own number (a second Phone Number ID on the same Meta app):
 *
 *   - config: `envConfig().whatsapp.assistantPhoneNumberId` per environment, set by the owner;
 *     token `WhatsAppAssistantAccessToken` (a secret; names only). The Meta app secret and the
 *     webhook are shared with the messaging number (one app, one signed webhook).
 *   - inbound: whatsapp.ts verifies the signature once (the same check as ever) and routes each
 *     event by the receiving number (`whatsappSenderFor`, security/channel-rules.ts). An event for
 *     the assistant number comes here and leaves only as `assistant-whatsapp-inbound` for the
 *     assistant channel adapter (ACA-2735). It never touches `whatsapp_contacts`, the academy
 *     suppression list, `deliveries` or the `whatsapp-inbound` topic messaging reads.
 *   - dedupe: once per Meta message id and only while fresh (`replayVerdict`, five minutes; the
 *     same provider message id messaging dedupes by), recorded in `assistant_whatsapp_inbound`.
 *   - STOP / START: the same keywords as the messaging number (`isStopKeyword`, `isStartKeyword`).
 *     STOP switches the assistant number off for that phone (kept as the same keyed HMAC the
 *     suppression list uses, in `assistant_whatsapp_contacts`, which holds no user or academy) and
 *     is confirmed once, from the assistant number; START switches it on again. A plain message
 *     from a stopped phone is dropped. STOP and START are still handed to the adapter, so its own
 *     channel consent can follow (ACA-2755). A STOP on one number never stops the other.
 *   - outbound: `sendFromAssistant` sends only from the assistant number, never to a stopped
 *     phone, and a free-form text only inside the 24-hour window the phone opened.
 *
 * Interactive messages, the window and templates (ACA-2734):
 *   - inbound: a pressed reply button, a picked list row or a template's quick-reply button reaches
 *     the adapter as `reply` (kind, reply id, title) with the message it answers
 *     (`contextMessageId`); typed text never carries a reply and is the only thing STOP / START are
 *     read from. The adapter maps a reply id back to its stored answer and re-checks it as the
 *     person (fallback.ts `replyTarget`); nothing here acts on it.
 *   - inside the 24-hour window: text and interactive messages (reply buttons, lists), each checked
 *     against Meta's limits before it is sent (`interactiveProblems`).
 *   - outside it: only one of the assistant's own templates (whatsapp-assistant-templates.ts), and
 *     only when the catalogue says Meta approved it as UTILITY in that language. The messaging
 *     number's template, a template Meta moved to MARKETING and an unapproved language are refused.
 *   - `sendAssistantReply` sends an answer's channel form (ACA-2731) as session messages while the
 *     window is open, else the approved template that brings the person back, and says which.
 *
 * Tenant and person never come from here: the event carries no academy and no user. The
 * adapter names both from the channel link (ACA-2718), never from the number or the text.
 * Never logs a number, a body or a credential.
 */

/** The prefix of every assistant inbound dedupe key (the messaging relay's is `whatsapp:`). */
export const ASSISTANT_DEDUPE_PREFIX = "whatsapp-assistant:";

/** The name the STOP confirmation speaks in (never an academy's: the number is Academorix's). */
export const ASSISTANT_SENDER_NAME = "Academorix Assistant";

let testCreds: WhatsAppCredentials | null | undefined;
/** Tests only: pretend the assistant sender is configured (or not). `undefined` restores the real config. */
export function setAssistantWhatsAppForTests(c: WhatsAppCredentials | null | undefined) {
  if (c !== undefined) assertFakesAllowed("setAssistantWhatsAppForTests");
  testCreds = c;
}

/** A preview's fake assistant account: same fixed app secret as the messaging number's. */
const PREVIEW_CREDS: WhatsAppCredentials = {
  accessToken: PREVIEW_ACCOUNTS.whatsappAssistantAccessToken,
  appSecret: PREVIEW_SIGNING.whatsappAppSecret,
  phoneNumberId: PREVIEW_ACCOUNTS.whatsappAssistantPhoneNumberId,
};

/** What is set for the assistant sender, before any check (a value may be ""). */
function assistantSettings(): WhatsAppCredentials {
  if (testCreds !== undefined)
    return testCreds ?? { accessToken: "", appSecret: "", phoneNumberId: "" };
  if (fakeProviders()) return PREVIEW_CREDS;
  return {
    accessToken: readAppSecret(assistantAccessToken) ?? "",
    appSecret: whatsappAppSecret() ?? "",
    phoneNumberId: envConfig().whatsapp.assistantPhoneNumberId,
  };
}

/** The messaging number's Phone Number ID ("" when not configured). */
const messagingPhoneNumberId = () =>
  whatsappCredentials()?.phoneNumberId ?? envConfig().whatsapp.phoneNumberId;

/**
 * The assistant number's Phone Number ID, configured or not ("" when there is none). Routing reads
 * this, not the credentials: an event to the assistant number is the assistant's even while its
 * token is missing, so it is dropped there and never falls through to messaging.
 */
export const assistantPhoneNumberId = (): string => assistantSettings().phoneNumberId;

/**
 * The assistant sender's credentials, or null: no number id, no token, no app secret (empty or the
 * reserved "unset", ACA-2736), or a number id equal to the messaging number's (one number is never
 * both senders).
 */
export function assistantWhatsAppCredentials(): WhatsAppCredentials | null {
  return assistantCredentialsFrom(assistantSettings(), messagingPhoneNumberId());
}

/**
 * What an operator must set before the assistant sender works here (names only). A token or app
 * secret reading the reserved "unset" is missing (ACA-2736, whatsapp-assistant-readiness.ts).
 */
export function assistantWhatsAppMissing(): string[] {
  return assistantMissingFrom(assistantSettings(), messagingPhoneNumberId());
}

/** The language of the STOP confirmation, guessed from the STOP itself. */
const localeOf = (text: string): "en" | "ar" | "ru" =>
  /[؀-ۿ]/.test(text) ? "ar" : /[а-яё]/i.test(text) ? "ru" : "en";

/** The one confirmation of a STOP to the assistant number, in the STOP's language. */
export function assistantStopConfirmation(locale: "en" | "ar" | "ru"): string {
  return locale === "ar"
    ? `أوقفنا رسائل ${ASSISTANT_SENDER_NAME} على واتساب. أرسل START لتشغيلها من جديد.`
    : locale === "ru"
      ? `Сообщения ${ASSISTANT_SENDER_NAME} в WhatsApp остановлены. Отправьте START, чтобы включить их снова.`
      : `You've stopped the ${ASSISTANT_SENDER_NAME} on WhatsApp. Send START to turn it back on.`;
}

/** A dedupe row older than this can't matter: anything that old is stale anyway. */
const DEDUPE_KEEP_MS = 60 * 60_000;

/** A Postgres array literal of hex HMACs (bound as one value, as text-suppressions.ts does). */
const pgArray = (hmacs: string[]) => `{${hmacs.join(",")}}`;

async function connection() {
  // guard-queries: global assistant_whatsapp_* are global by design (no academy, migration 29)
  return (await getOrm()).em.fork().getConnection();
}

/** Record a Meta message id once; false when it was already seen. Old ids are purged here. */
async function firstSighting(providerMessageId: string, now: Date): Promise<boolean> {
  const conn = await connection();
  await conn.execute(`DELETE FROM assistant_whatsapp_inbound WHERE received_at < ?`, [
    new Date(now.getTime() - DEDUPE_KEEP_MS).toISOString(),
  ]);
  const rows = await conn.execute<{ provider_message_id: string }[]>(
    `INSERT INTO assistant_whatsapp_inbound (provider_message_id, received_at) VALUES (?, ?)
     ON CONFLICT (provider_message_id) DO NOTHING
     RETURNING provider_message_id`,
    [providerMessageId, now.toISOString()],
  );
  return rows.length > 0;
}

/** Undo `firstSighting` for a message that could not be handed on. */
async function forgetSighting(providerMessageId: string): Promise<void> {
  const conn = await connection();
  await conn.execute(`DELETE FROM assistant_whatsapp_inbound WHERE provider_message_id = ?`, [
    providerMessageId,
  ]);
}

export type AssistantControl = "stop" | "start";

/**
 * A message from `number` to the assistant number: the 24-hour window opens, STOP switches the
 * assistant off for the phone (the first opt-out time stays), START switches it on. Returns whether
 * the phone had stopped the assistant before this message. A window older than 24 hours with no
 * STOP is deleted here: it opens nothing any more.
 */
async function touchAssistantContact(
  number: string,
  control: AssistantControl | null,
  now: Date,
): Promise<{ wasStopped: boolean }> {
  const conn = await connection();
  const { write, all } = suppressionHmacs(number);
  const at = now.toISOString();
  await conn.execute(
    `DELETE FROM assistant_whatsapp_contacts
      WHERE opted_out_at IS NULL AND last_inbound_at < ?`,
    [new Date(now.getTime() - SESSION_WINDOW_MS).toISOString()],
  );
  const prior = await conn.execute<{ number_hmac: string; opted_out_at: Date | null }[]>(
    `SELECT number_hmac, opted_out_at FROM assistant_whatsapp_contacts
      WHERE number_hmac = ANY(?::text[])
      ORDER BY opted_out_at NULLS LAST LIMIT 1`,
    [pgArray(all)],
  );
  const row = prior[0];
  const wasStopped = row?.opted_out_at != null;
  const optedOut =
    control === "stop"
      ? (row?.opted_out_at ?? now)
      : control === "start"
        ? null
        : (row?.opted_out_at ?? null);
  const optedOutIso = optedOut ? new Date(optedOut).toISOString() : null;
  if (row)
    await conn.execute(
      `UPDATE assistant_whatsapp_contacts SET last_inbound_at = ?, opted_out_at = ?::timestamptz
        WHERE number_hmac = ?`,
      [at, optedOutIso, row.number_hmac],
    );
  else
    await conn.execute(
      `INSERT INTO assistant_whatsapp_contacts (number_hmac, key_id, last_inbound_at, opted_out_at)
       VALUES (?, ?, ?, ?::timestamptz)
       ON CONFLICT (number_hmac) DO UPDATE SET last_inbound_at = EXCLUDED.last_inbound_at,
         opted_out_at = CASE WHEN ? = 'start' THEN NULL
                             WHEN ? = 'stop' THEN COALESCE(assistant_whatsapp_contacts.opted_out_at, EXCLUDED.opted_out_at)
                             ELSE assistant_whatsapp_contacts.opted_out_at END`,
      [write.hmac, write.kid, at, optedOutIso, control ?? "", control ?? ""],
    );
  return { wasStopped };
}

/** The phone's state with the assistant number: stopped, and when it last wrote. */
async function assistantContact(
  number: string,
): Promise<{ optedOut: boolean; lastInboundAt: Date | null }> {
  const conn = await connection();
  const rows = await conn.execute<{ opted_out_at: Date | null; last_inbound_at: Date | null }[]>(
    `SELECT opted_out_at, last_inbound_at FROM assistant_whatsapp_contacts
      WHERE number_hmac = ANY(?::text[])`,
    [pgArray(suppressionHmacs(number).all)],
  );
  const last = rows
    .map((r) => (r.last_inbound_at ? new Date(r.last_inbound_at).getTime() : 0))
    .reduce((a, b) => Math.max(a, b), 0);
  return {
    optedOut: rows.some((r) => r.opted_out_at != null),
    lastInboundAt: last > 0 ? new Date(last) : null,
  };
}

export type AssistantInboundVerdict =
  /** Handed to the assistant channel adapter (`assistant-whatsapp-inbound`). */
  | "forwarded"
  /** No Meta message id: it can't be processed once, so it isn't processed. */
  | "no_message_id"
  /** Older (or further ahead) than the replay window, or with no time. */
  | "stale"
  /** This Meta message id was already handled. */
  | "duplicate"
  /** A plain message from a phone that stopped the assistant. */
  | "stopped";

/**
 * One verified inbound message to the assistant number (whatsapp.ts routed it here by the
 * receiving number). Exported for tests.
 */
export async function handleAssistantInbound(
  ev: {
    from: string;
    text: string;
    providerMessageId?: string;
    sentAt?: number;
    reply?: WhatsAppReply;
    contextMessageId?: string;
    forwarded?: boolean;
  },
  creds: WhatsAppCredentials,
  now = new Date(),
): Promise<AssistantInboundVerdict> {
  if (!ev.providerMessageId) {
    warn("whatsapp assistant inbound dropped: no message id");
    return "no_message_id";
  }
  const verdict = replayVerdict(
    ev.providerMessageId,
    ev.sentAt ?? Number.NaN,
    new Set<string>(),
    now.getTime(),
  );
  if (verdict !== "accept") {
    warn("whatsapp assistant inbound dropped: stale");
    return "stale";
  }
  if (!(await firstSighting(ev.providerMessageId, now))) return "duplicate";
  const from = e164(ev.from);
  // STOP and START are read from typed text only: a pressed button or picked row is a reply.
  const reply = ev.reply ?? null;
  const control: AssistantControl | null =
    reply !== null
      ? null
      : isStopKeyword(ev.text)
        ? "stop"
        : isStartKeyword(ev.text)
          ? "start"
          : null;
  const { wasStopped } = await touchAssistantContact(from, control, now);
  if (control === "stop")
    try {
      // The phone just wrote: the window is open, a session text is allowed. Sent directly (not
      // through sendFromAssistant, which refuses a stopped phone) and only from the assistant number.
      await whatsappSender().send(
        {
          to: from,
          message: { kind: "text", body: assistantStopConfirmation(localeOf(ev.text)) },
          callbackData: null,
        },
        creds,
      );
    } catch {
      warn("whatsapp assistant opt-out confirmation not sent");
    }
  if (control === null && wasStopped) return "stopped";
  try {
    await assistantWhatsAppInbound.publish({
      version: 1,
      dedupeKey: `${ASSISTANT_DEDUPE_PREFIX}${ev.providerMessageId}`,
      providerMessageId: ev.providerMessageId,
      from,
      text: ev.text,
      control,
      reply,
      contextMessageId: ev.contextMessageId ?? null,
      forwarded: ev.forwarded === true,
      sentAt: new Date(ev.sentAt ?? now.getTime()).toISOString(),
      receivedAt: now.toISOString(),
    });
  } catch (e) {
    // Not handed on: forget the id, so Meta's retry of this webhook (it gets a 500) is processed.
    await forgetSighting(ev.providerMessageId);
    throw e;
  }
  return "forwarded";
}

let testCatalogue: readonly CatalogueRow[] | undefined;
/**
 * Tests only: the template catalogue the assistant reads instead of `whatsapp_templates` (the fake
 * installs it). `undefined` restores the real catalogue.
 */
export function setAssistantTemplateCatalogueForTests(rows: readonly CatalogueRow[] | undefined) {
  if (rows !== undefined) assertFakesAllowed("setAssistantTemplateCatalogueForTests");
  testCatalogue = rows;
}

/** The catalogue rows of the assistant's templates (synced hourly from Meta, whatsapp-templates.ts). */
export async function assistantTemplateCatalogue(): Promise<CatalogueRow[]> {
  if (testCatalogue !== undefined) return [...testCatalogue];
  const conn = await connection();
  // guard-queries: global whatsapp_templates is global by design (one business account, migration 6)
  return conn.execute<CatalogueRow[]>(
    `SELECT name, language, status, category FROM whatsapp_templates WHERE name = ANY(?::text[])`,
    [pgArray(Object.values(ASSISTANT_TEMPLATES).map((t) => t.name))],
  );
}

/** A phone's 24-hour window with the assistant number. */
export interface AssistantWindow {
  /** A free-form message (text, buttons, list) may be sent now. */
  open: boolean;
  /** The phone stopped the assistant: nothing is sent at all. */
  stopped: boolean;
  /** When the phone last wrote to the assistant number (null: never, or longer ago than kept). */
  lastInboundAt: Date | null;
  /** When the window closes (null while it is closed). */
  closesAt: Date | null;
}

/** The window the phone `to` opened by writing to the assistant number. */
export async function assistantWindow(to: string, now = new Date()): Promise<AssistantWindow> {
  const contact = await assistantContact(e164(to));
  const closesAt =
    contact.lastInboundAt === null
      ? null
      : new Date(contact.lastInboundAt.getTime() + SESSION_WINDOW_MS);
  const open = closesAt !== null && now.getTime() < closesAt.getTime();
  return {
    open: open && !contact.optedOut,
    stopped: contact.optedOut,
    lastInboundAt: contact.lastInboundAt,
    closesAt: open ? closesAt : null,
  };
}

/** Why the assistant may not send a template (null: it may). */
async function templateRefusal(
  message: Extract<WhatsAppMessage, { kind: "template" }>,
): Promise<string | null> {
  const key = assistantTemplateKey(message.name);
  if (key === null) return "whatsapp:not_an_assistant_template";
  if (!isAssistantTemplateLanguage(message.language)) return "whatsapp:template_language";
  if (assistantTemplateProblems(key, message.params, message.buttons).length)
    return "whatsapp:template_params";
  if (!templateUsable(message.name, message.language, await assistantTemplateCatalogue()))
    return "whatsapp:template_not_approved";
  return null;
}

/**
 * One message from the assistant number (never the messaging number) to `to`. Refused for a
 * phone that stopped the assistant; for a text or interactive message outside the 24-hour window
 * the phone opened by writing; for an interactive message over one of Meta's limits; and for any
 * template but the assistant's own, approved by Meta as UTILITY in that language.
 */
export async function sendFromAssistant(
  input: { to: string; message: WhatsAppMessage; callbackData?: string | null },
  now = new Date(),
): Promise<SendOutcome> {
  const creds = assistantWhatsAppCredentials();
  if (!creds) {
    error("whatsapp assistant message not sent: the assistant sender is not configured here", {
      missing: assistantWhatsAppMissing(),
    });
    return {
      status: "failed",
      error: `not configured: set ${assistantWhatsAppMissing().join(", ")}`,
    };
  }
  const to = e164(input.to);
  const window = await assistantWindow(to, now);
  if (window.stopped)
    return { status: "skipped", error: "recipient replied STOP to the assistant on WhatsApp" };
  const m = input.message;
  if (m.kind === "interactive" && interactiveProblems(m.interactive).length)
    return { status: "failed", error: "whatsapp:invalid_interactive" };
  if (m.kind !== "template" && !window.open) return { status: "failed", error: WINDOW_CLOSED };
  if (m.kind === "template") {
    const refusal = await templateRefusal(m);
    if (refusal) return { status: "failed", error: refusal };
  }
  try {
    const r = await whatsappSender().send(
      { to, message: m, callbackData: input.callbackData ?? null },
      creds,
    );
    return { status: "sent", providerRef: r.providerMessageId };
  } catch (e) {
    if (!(e instanceof ProviderError)) return { status: "failed", error: "whatsapp:error" };
    if (e.code === "AUTH")
      error("whatsapp refused the assistant's access token", { code: e.providerCode });
    return {
      status: e.code === "RECIPIENT_INVALID" ? "bounced" : "failed",
      error: e.providerCode,
    };
  }
}

/** Which assistant template to send outside the window, and with what. */
export interface AssistantTemplateRequest {
  key: AssistantTemplateKey;
  /** The reader's language tag (the member's `appearance.language`). */
  locale: string | null;
  /** The template's parameters (the morning brief's date); never a name or a record. */
  params?: string[];
  /**
   * The quick-reply payload Meta echoes back when the button is pressed (`ax.…`, never a record
   * id); null sends the button without one (a press then arrives as a plain reply).
   */
  replyId?: string | null;
}

export type AssistantTemplateOutcome = SendOutcome & { template: AssistantTemplatePick | null };

/**
 * The assistant's approved template for `request` to `to`: the reader's language when approved as
 * UTILITY, else English when that is, else nothing (`whatsapp:template_not_approved`).
 */
export async function sendAssistantTemplate(
  to: string,
  request: AssistantTemplateRequest,
  now = new Date(),
): Promise<AssistantTemplateOutcome> {
  const pick = pickAssistantTemplate(
    request.key,
    request.locale,
    await assistantTemplateCatalogue(),
  );
  if (!pick) return { status: "failed", error: "whatsapp:template_not_approved", template: null };
  const outcome = await sendFromAssistant(
    {
      to,
      message: {
        kind: "template",
        name: pick.name,
        language: pick.language,
        params: request.params ?? [],
        ...(request.replyId ? { buttons: [{ index: 0, payload: request.replyId }] } : {}),
      },
    },
    now,
  );
  return { ...outcome, template: outcome.status === "sent" ? pick : null };
}

export interface AssistantReplyResult {
  /**
   * `session`: the answer's messages went out (all, or until one failed); `template`: the window
   * was closed (or Meta said it was), so the approved template went instead and the answer waits
   * for the person to reply; `none`: nothing could be sent.
   */
  mode: "session" | "template" | "none";
  /** One outcome per message tried, in order (the template's last when it went). */
  outcomes: AssistantTemplateOutcome[];
  /** How many of the answer's messages were not sent (to send once the person replies). */
  pending: number;
}

/**
 * An answer's WhatsApp form (`channelFallback("whatsapp", …)`, ACA-2731) to `to` from the assistant
 * number. Inside the window every message goes in order; outside it (or when Meta answers that the
 * window closed) only the approved `fallback` template goes, and the answer stays pending. A phone
 * that stopped the assistant gets nothing.
 */
export async function sendAssistantReply(
  to: string,
  messages: readonly ChannelWhatsAppMessage[],
  fallback: AssistantTemplateRequest,
  now = new Date(),
): Promise<AssistantReplyResult> {
  const window = await assistantWindow(to, now);
  if (window.stopped)
    return {
      mode: "none",
      outcomes: [
        {
          status: "skipped",
          error: "recipient replied STOP to the assistant on WhatsApp",
          template: null,
        },
      ],
      pending: messages.length,
    };
  const viaTemplate = async (
    sent: AssistantTemplateOutcome[],
    pending: number,
  ): Promise<AssistantReplyResult> => {
    const t = await sendAssistantTemplate(to, fallback, now);
    return { mode: t.status === "sent" ? "template" : "none", outcomes: [...sent, t], pending };
  };
  if (!window.open) return viaTemplate([], messages.length);
  const outcomes: AssistantTemplateOutcome[] = [];
  for (const [i, m] of messages.entries()) {
    const out = await sendFromAssistant({ to, message: fromChannelMessage(m) }, now);
    if (out.status !== "sent" && out.error === WINDOW_CLOSED)
      // The window closed between our record and Meta's: the template once, the rest waits.
      return viaTemplate(outcomes, messages.length - i);
    outcomes.push({ ...out, template: null });
    if (out.status !== "sent")
      return {
        mode: outcomes.length > 1 ? "session" : "none",
        outcomes,
        pending: messages.length - i,
      };
  }
  return { mode: "session", outcomes, pending: 0 };
}
