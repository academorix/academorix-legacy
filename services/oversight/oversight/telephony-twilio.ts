import { createHmac } from "node:crypto";

import {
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
 * Twilio Programmable Voice (the CTO decision's second adapter, ACA-890). Twilio POSTs the voice webhook
 * and the status callback form-encoded (`CallSid`, `From`, `CallStatus`, `Timestamp` on status
 * callbacks) and signs each with `X-Twilio-Signature`: base64 HMAC-SHA1, keyed with the account's auth
 * token, over the full public URL followed by every POST parameter's name and value, names sorted. The
 * reply is TwiML.
 *
 * Unused until the owner opens the account and sets the token; Unifonic is chosen first when both are
 * set (`pickTelephonyVendor`).
 */

const STATUSES: Readonly<Record<string, ProviderCallState>> = {
  queued: "ringing",
  ringing: "ringing",
  "in-progress": "answered",
  completed: "completed",
  busy: "missed",
  "no-answer": "missed",
  canceled: "missed",
  failed: "failed",
};

/** Twilio's call id: `CA` and 32 hex digits. */
export const TWILIO_CALL_SID = /^CA[0-9a-f]{32}$/;

/** The largest body the webhook reads. */
export const TWILIO_MAX_BODY = 16 * 1024;

/** The form parameters of a body, in order; a repeated name keeps every value. */
export function formParams(rawBody: string): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of new URLSearchParams(rawBody)) out.push([k, v]);
  return out;
}

/** Twilio's request signature for `url` and the POST parameters. */
export function twilioSignature(
  authToken: string,
  url: string,
  params: [string, string][],
): string {
  const sorted = [...params].sort(([a, av], [b, bv]) =>
    a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0,
  );
  const data = url + sorted.map(([k, v]) => k + v).join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

/** Text made safe inside a TwiML element or attribute. */
export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export const twilioAdapter: TelephonyAdapter = {
  vendor: "twilio",

  parseWebhook(input, credentials): WebhookOutcome {
    const token = credentialOf("twilio", credentials);
    if (!token) return { ok: false, reason: "unauthenticated" };
    if (input.rawBody.length > TWILIO_MAX_BODY) return { ok: false, reason: "malformed" };
    const params = formParams(input.rawBody);
    const sig = input.headers["x-twilio-signature"];
    if (!sig || !sameSecret(sig, twilioSignature(token, input.url, params)))
      return { ok: false, reason: "unauthenticated" };
    const get = (name: string): string | null => params.find(([k]) => k === name)?.[1] ?? null;
    const sid = get("CallSid");
    const status = get("CallStatus");
    const state = status ? STATUSES[status] : undefined;
    if (!sid || !TWILIO_CALL_SID.test(sid) || !state) return { ok: false, reason: "malformed" };
    return {
      ok: true,
      events: [
        {
          vendor: "twilio",
          providerCallId: sid,
          state,
          callerMasked: maskCallerNumber(get("From")),
          at: eventTime(get("Timestamp"), input.now),
        },
      ],
    };
  },

  reply(instruction: CallInstruction): InstructionReply {
    const problem = instructionProblem(instruction);
    if (problem !== null) throw new Error(`telephony: invalid instruction (${problem})`);
    const verb =
      instruction.kind === "queue"
        ? `<Pause length="${instruction.holdSeconds}"/><Redirect method="POST">${xmlEscape(instruction.redirectUrl)}</Redirect>`
        : instruction.kind === "connect"
          ? `<Dial><Client>${xmlEscape(instruction.agentRef)}</Client></Dial>`
          : "<Hangup/>";
    return {
      contentType: "text/xml",
      body: `<?xml version="1.0" encoding="UTF-8"?><Response>${verb}</Response>`,
    };
  },
};
