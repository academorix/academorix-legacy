/**
 * The automatic reply's outbound path (ACA-2889 follow-up, CTO 30 Nov 2026):
 * `POST /internal/notifications/inbound-auto-reply`, internal only, called by messaging
 * (whatsapp-inbound.ts) after it held a family member's reply while the academy has messaging
 * switched off itself. Messaging decides whether a reply is due (the academy's own stored OFF only,
 * at most once per sender per 24 hours, its ledger); this endpoint only delivers it:
 *
 * - On the channel the reply came in on (`whatsapp` today), through the same WhatsApp path every
 *   notice uses (`sendWhatsApp`: the suppression list, STOP, the session window, the pacing), to the
 *   member's number in this academy (`phoneOf`) and ONLY when that number wrote to the academy
 *   within WhatsApp's 24-hour window (`whatsapp_contacts.last_inbound_at`): a number that did not
 *   just write is never sent this text.
 * - The words are the text catalogue's (`inboundAutoReplyText`, en / ar / ru, the academy's
 *   language): generic, never a child's name, never the academy's own copy.
 * - Idempotent per key (messaging's `auto-reply:<sender>:<window start>`): a retried call is one send.
 * - Never logs or returns the number or the words: the answer is a status word.
 */
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent } from "../../../../../service-kit/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { academyOf, dispatchPaceEntries, phoneOf } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import { paceFor, takeSendToken } from "../services/rate-limits.service";
import { inboundAutoReplyText } from "../functions/text-copy.function";
import {
  callbackDataFor,
  SESSION_WINDOW_MS,
  sendWhatsApp,
} from "../../whatsapp/services/whatsapp-send.service";

/** The channels an inbound reply can come in on (WhatsApp today). */
export type InboundChannel = "whatsapp";

/** What happened to one automatic reply: a status word, never the number or the words. */
export type InboundAutoReplyStatus = "sent" | "failed" | "bounced" | "skipped";

export interface InboundAutoReplyRequest {
  /** The academy (messaging's own, from the inbound event: never client input). */
  tenantId: string;
  /** The family member whose reply was held. */
  recipientUserId: string;
  channel: InboundChannel;
  /** One per sender and 24-hour window (`auto-reply:<sender>:<window start ms>`). */
  idempotencyKey: string;
}

/**
 * Whether the number wrote to the academy within WhatsApp's 24-hour window at `now`: the only case
 * the automatic reply goes out (a reply to the person who just wrote, never a cold message).
 */
export function wroteWithinWindow(lastInboundAt: Date | null, now: Date): boolean {
  return lastInboundAt !== null && now.getTime() - lastInboundAt.getTime() < SESSION_WINDOW_MS;
}

export const inboundAutoReply = api(
  { expose: false, method: "POST", path: "/internal/notifications/inbound-auto-reply" },
  async (req: InboundAutoReplyRequest): Promise<{ status: InboundAutoReplyStatus }> =>
    guard(async () => {
      if (req.channel !== "whatsapp")
        throw coded.invalidArgument(
          "notifications_auto_reply_channel",
          "the automatic reply goes out on WhatsApp only",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: req.tenantId,
          op: "inboundAutoReply",
          actor: "messaging",
          key: req.idempotencyKey,
        },
        async () => ({ status: await deliver(req) }),
      );
    }),
);

/** One automatic reply on WhatsApp, inside the academy (RLS), or the reason it did not go. */
async function deliver(req: InboundAutoReplyRequest): Promise<InboundAutoReplyStatus> {
  const to = await phoneOf(req.tenantId, req.recipientUserId);
  if (!to) return note("bounced", "no mobile number for the member in this academy");
  const academy = await academyOf(req.tenantId);
  const now = new Date();
  const status = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
    const [contact] = await em.execute<{ last_inbound_at: Date | string | null }[]>(
      `SELECT last_inbound_at FROM whatsapp_contacts
        WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
      [sha256Hex(to)],
    );
    const wrote = contact?.last_inbound_at ? new Date(contact.last_inbound_at) : null;
    if (!wroteWithinWindow(wrote, now)) return "skipped" as const;
    await takeSendToken("whatsapp", paceFor("whatsapp", await dispatchPaceEntries()));
    const r = await sendWhatsApp(
      em,
      {
        to,
        text: inboundAutoReplyText(academy.defaultLocale),
        academyName: academy.name,
        locale: academy.defaultLocale,
        callbackData: callbackDataFor(req.tenantId, null),
      },
      now,
    );
    return r.outcome.status;
  });
  return note(status, status === "skipped" ? "the number did not write in the window" : null);
}

/** One log line per automatic reply: the status and a reason word, never a number or a name. */
function note(status: InboundAutoReplyStatus, reason: string | null): InboundAutoReplyStatus {
  info("notifications: inbound automatic reply", reason ? { status, reason } : { status });
  return status;
}
