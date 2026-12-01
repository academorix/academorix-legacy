import { createHmac } from "node:crypto";

import {
  PROVIDER_CALL_ID,
  credentialOf,
  eventTime,
  instructionProblem,
  maskCallerNumber,
  sameSecret,
  type CallInstruction,
  type InstructionReply,
  type ProviderCallState,
  type TelephonyAdapter,
  type WebhookOutcome,
} from "./telephony";

/*
 * Unifonic Voice (the CTO decision's first vendor, ACA-890), through a Unifonic Flow Studio flow on the
 * authority's number. The flow is ours to design, so the webhook body is ours too: at each step the
 * flow's HTTP widget POSTs one JSON event to this service's call desk webhook and branches on the JSON
 * it gets back (a Split widget on `action`).
 *
 *   request  { event, callId, from?, at? }          event: ringing | answered | completed | no_answer |
 *                                                   busy | canceled | failed
 *   reply    { action: "queue", holdSeconds, next } (play the hold music, then call `next` again)
 *            { action: "connect", agent }           (put the caller through to that softphone)
 *            { action: "hangup" }
 *
 * The webhook is believed the same way the SMS delivery reports are (services/platform/notifications
 * providers/unifonic.ts): `Authorization: Bearer <secret>` set on the widget, or `X-Unifonic-Signature` =
 * hex HMAC-SHA256(secret, raw body). Anything else is refused. The secret is set by a human when the
 * account opens; until then this adapter is never chosen (`pickTelephonyVendor`).
 */

const EVENTS: Readonly<Record<string, ProviderCallState>> = {
  ringing: "ringing",
  answered: "answered",
  completed: "completed",
  no_answer: "missed",
  busy: "missed",
  canceled: "missed",
  failed: "failed",
};

/** The largest body the webhook reads. */
export const UNIFONIC_MAX_BODY = 8 * 1024;

export function unifonicSignature(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

function authenticated(
  headers: Readonly<Record<string, string | undefined>>,
  rawBody: string,
  secret: string,
): boolean {
  const auth = headers.authorization;
  if (auth && /^Bearer\s+/i.test(auth) && sameSecret(auth.replace(/^Bearer\s+/i, ""), secret))
    return true;
  const sig = headers["x-unifonic-signature"];
  return !!sig && sameSecret(sig.toLowerCase(), unifonicSignature(secret, rawBody));
}

export const unifonicAdapter: TelephonyAdapter = {
  vendor: "unifonic",

  parseWebhook(input, credentials): WebhookOutcome {
    const secret = credentialOf("unifonic", credentials);
    if (!secret) return { ok: false, reason: "unauthenticated" };
    if (input.rawBody.length > UNIFONIC_MAX_BODY) return { ok: false, reason: "malformed" };
    if (!authenticated(input.headers, input.rawBody, secret))
      return { ok: false, reason: "unauthenticated" };
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(input.rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return { ok: false, reason: "malformed" };
      body = parsed as Record<string, unknown>;
    } catch {
      return { ok: false, reason: "malformed" };
    }
    const event = typeof body.event === "string" ? EVENTS[body.event] : undefined;
    const callId = body.callId;
    if (!event || typeof callId !== "string" || !PROVIDER_CALL_ID.test(callId))
      return { ok: false, reason: "malformed" };
    return {
      ok: true,
      events: [
        {
          vendor: "unifonic",
          providerCallId: callId,
          state: event,
          callerMasked: maskCallerNumber(typeof body.from === "string" ? body.from : null),
          at: eventTime(body.at, input.now),
        },
      ],
    };
  },

  reply(instruction: CallInstruction): InstructionReply {
    const problem = instructionProblem(instruction);
    if (problem !== null) throw new Error(`telephony: invalid instruction (${problem})`);
    const body =
      instruction.kind === "queue"
        ? {
            action: "queue",
            holdSeconds: instruction.holdSeconds,
            next: instruction.redirectUrl,
          }
        : instruction.kind === "connect"
          ? { action: "connect", agent: instruction.agentRef }
          : { action: "hangup" };
    return { contentType: "application/json", body: JSON.stringify(body) };
  },
};
