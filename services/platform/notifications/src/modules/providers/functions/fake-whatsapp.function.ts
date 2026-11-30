import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import { setWhatsAppForTests } from "../../whatsapp/services/whatsapp-send.service";
import { ProviderError, type ProviderErrorCode } from "../services/sms.service";
import { overrideWhatsAppSend, type WhatsAppSendInput } from "./whatsapp.function";

/*
 * WhatsApp fake for `encore test`: records every send (typed with the real `WhatsAppSendInput`)
 * and installs fake credentials so `sendWhatsApp` runs its real window / template logic.
 * Webhook verification and parsing stay on the real adapter.
 * Usage: `const wa = fakeWhatsApp(); … wa.assertSent({ to, template: null }); afterEach(wa.restore)`.
 */

export interface WhatsAppMatch {
  to?: string;
  /** Substring of a session text or of any template parameter. */
  contains?: string;
  /** Template name; `null` matches session texts only. */
  template?: string | null;
}

/** A scripted failure: `providerCode: WINDOW_CLOSED` simulates Meta's closed 24-hour window. */
export interface WhatsAppFailure {
  code: ProviderErrorCode;
  providerCode?: string;
}

const textOf = (r: WhatsAppSendInput) =>
  r.message.kind === "text" ? r.message.body : r.message.params.join("\n");

const matches = (r: WhatsAppSendInput, m: WhatsAppMatch) =>
  (m.to === undefined || r.to === m.to) &&
  (m.contains === undefined || textOf(r).includes(m.contains)) &&
  (m.template === undefined ||
    (m.template === null
      ? r.message.kind === "text"
      : r.message.kind === "template" && r.message.name === m.template));

export function fakeWhatsApp() {
  const rec = fakeRecorder<WhatsAppSendInput, WhatsAppMatch, WhatsAppFailure>("WhatsApp", matches);
  setWhatsAppForTests({ accessToken: "fake", appSecret: "fake", phoneNumberId: "fake" });
  overrideWhatsAppSend({
    async send(input) {
      const f = rec.takeFailure(input);
      if (f) throw new ProviderError(f.code, f.providerCode ?? `fake:${f.code}`);
      return { providerMessageId: `wamid.fake_${rec.record(input)}` };
    },
  });
  return {
    ...rec.api,
    restore() {
      overrideWhatsAppSend(null);
      setWhatsAppForTests(undefined);
    },
  };
}
