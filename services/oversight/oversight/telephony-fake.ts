import {
  PROVIDER_CALL_ID,
  PROVIDER_CALL_STATES,
  eventTime,
  instructionProblem,
  maskCallerNumber,
  type CallInstruction,
  type InstructionReply,
  type ProviderCallState,
  type TelephonyAdapter,
  type WebhookOutcome,
} from "./telephony";

/*
 * The local telephony fake (ACA-890): what `encore run` and the tests use instead of a vendor, so the call
 * desk can be driven end to end without an account. It is only ever chosen where fakes are allowed
 * (`pickTelephonyVendor({ allowFake })`: local runs and tests, never a cloud environment), and it still
 * wants its marker header so a stray request is not mistaken for a call.
 *
 *   request  POST { callId, state, from?, at? }  with `X-Telephony-Fake: local`
 *   reply    the instruction as JSON
 */

export const FAKE_MARKER_HEADER = "x-telephony-fake";
export const FAKE_MARKER = "local";

export const fakeAdapter: TelephonyAdapter = {
  vendor: "fake",

  parseWebhook(input): WebhookOutcome {
    if (input.headers[FAKE_MARKER_HEADER] !== FAKE_MARKER)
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
    const state = body.state;
    if (
      typeof body.callId !== "string" ||
      !PROVIDER_CALL_ID.test(body.callId) ||
      typeof state !== "string" ||
      !(PROVIDER_CALL_STATES as readonly string[]).includes(state)
    )
      return { ok: false, reason: "malformed" };
    return {
      ok: true,
      events: [
        {
          vendor: "fake",
          providerCallId: body.callId,
          state: state as ProviderCallState,
          callerMasked: maskCallerNumber(typeof body.from === "string" ? body.from : null),
          at: eventTime(body.at, input.now),
        },
      ],
    };
  },

  reply(instruction: CallInstruction): InstructionReply {
    const problem = instructionProblem(instruction);
    if (problem !== null) throw new Error(`telephony: invalid instruction (${problem})`);
    return { contentType: "application/json", body: JSON.stringify(instruction) };
  },
};
