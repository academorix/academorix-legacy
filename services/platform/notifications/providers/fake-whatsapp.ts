import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import { setAssistantWhatsAppForTests } from "../whatsapp-interactive";
import { setWhatsAppForTests } from "../whatsapp-send";
import { ProviderError, type ProviderErrorCode } from "./sms";
import { overrideWhatsAppSend, type WhatsAppSendInput } from "./whatsapp";

/*
 * WhatsApp fake for `encore test`: records every send (typed with the real `WhatsAppSendInput`)
 * and installs fake credentials so `sendWhatsApp` runs its real window / template logic.
 * Webhook verification and parsing stay on the real adapter.
 * Usage: `const wa = fakeWhatsApp(); … wa.assertSent({ to, template: null }); afterEach(wa.restore)`.
 *
 * Each record carries `from`, the Phone Number ID it was sent from. `fakeWhatsApp({ assistant: true })`
 * also installs the assistant's own sender (ACA-2733, whatsapp-interactive.ts) as
 * `FAKE_ASSISTANT_NUMBER_ID`, so a test can prove which number a message left from.
 */

/** The fake messaging and assistant Phone Number IDs. */
export const FAKE_MESSAGING_NUMBER_ID = "fake";
export const FAKE_ASSISTANT_NUMBER_ID = "fake-assistant";

/** A recorded send: the real input plus the number it left from. */
export type FakeWhatsAppSend = WhatsAppSendInput & { from: string };

export interface WhatsAppMatch {
  to?: string;
  /** Substring of a session text or of any template parameter. */
  contains?: string;
  /** Template name; `null` matches session texts only. */
  template?: string | null;
  /** The Phone Number ID it was sent from. */
  from?: string;
}

/** A scripted failure: `providerCode: WINDOW_CLOSED` simulates Meta's closed 24-hour window. */
export interface WhatsAppFailure {
  code: ProviderErrorCode;
  providerCode?: string;
}

const textOf = (r: WhatsAppSendInput) =>
  r.message.kind === "text" ? r.message.body : r.message.params.join("\n");

const matches = (r: FakeWhatsAppSend, m: WhatsAppMatch) =>
  (m.from === undefined || r.from === m.from) &&
  (m.to === undefined || r.to === m.to) &&
  (m.contains === undefined || textOf(r).includes(m.contains)) &&
  (m.template === undefined ||
    (m.template === null
      ? r.message.kind === "text"
      : r.message.kind === "template" && r.message.name === m.template));

export function fakeWhatsApp(opts: { assistant?: boolean } = {}) {
  const rec = fakeRecorder<FakeWhatsAppSend, WhatsAppMatch, WhatsAppFailure>("WhatsApp", matches);
  setWhatsAppForTests({
    accessToken: "fake",
    appSecret: "fake",
    phoneNumberId: FAKE_MESSAGING_NUMBER_ID,
  });
  if (opts.assistant)
    setAssistantWhatsAppForTests({
      accessToken: "fake-assistant",
      appSecret: "fake",
      phoneNumberId: FAKE_ASSISTANT_NUMBER_ID,
    });
  overrideWhatsAppSend({
    async send(input, creds) {
      const sent: FakeWhatsAppSend = { ...input, from: creds.phoneNumberId };
      const f = rec.takeFailure(sent);
      if (f) throw new ProviderError(f.code, f.providerCode ?? `fake:${f.code}`);
      return { providerMessageId: `wamid.fake_${rec.record(sent)}` };
    },
  });
  return {
    ...rec.api,
    restore() {
      overrideWhatsAppSend(null);
      setWhatsAppForTests(undefined);
      setAssistantWhatsAppForTests(undefined);
    },
  };
}
