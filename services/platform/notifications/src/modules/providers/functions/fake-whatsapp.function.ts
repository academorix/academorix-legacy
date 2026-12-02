import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import {
  ASSISTANT_TEMPLATE_LANGUAGES,
  ASSISTANT_TEMPLATES,
  catalogueLanguage,
  type CatalogueRow,
} from "../../notifications/actions/whatsapp-assistant-templates";
import {
  setAssistantTemplateCatalogueForTests,
  setAssistantWhatsAppForTests,
} from "../../notifications/actions/whatsapp-interactive";
import { setWhatsAppForTests } from "../../whatsapp/services/whatsapp-send.service";
import { ProviderError, type ProviderErrorCode } from "../services/sms.service";
import {
  overrideWhatsAppSend,
  whatsappSignature,
  type WhatsAppSendInput,
} from "./whatsapp.function";
import { interactiveReplyIds, interactiveText } from "./whatsapp-interactive-message";

/*
 * WhatsApp fake for `encore test`: records every send (typed with the real `WhatsAppSendInput`)
 * and installs fake credentials so `sendWhatsApp` runs its real window / template logic.
 * Webhook verification and parsing stay on the real adapter.
 * Usage: `const wa = fakeWhatsApp(); … wa.assertSent({ to, template: null }); afterEach(wa.restore)`.
 *
 * Each record carries `from`, the Phone Number ID it was sent from. `fakeWhatsApp({ assistant: true })`
 * also installs the assistant's own sender (ACA-2733, whatsapp-interactive.ts) as
 * `FAKE_ASSISTANT_NUMBER_ID`, so a test can prove which number a message left from.
 *
 * ACA-2734: interactive messages are recorded too (`interactive: "button" | "list"`, `replyId`
 * matches a button, a row or a template's quick-reply payload). `templates` installs the assistant
 * template catalogue the sender reads ("approved": every assistant template approved as UTILITY in
 * all fifteen languages; or the rows given), and `fakeWhatsAppInbound` builds a signed webhook for
 * a typed text, a pressed reply button, a picked list row or a template quick-reply, as Meta sends.
 */

/** The fake messaging and assistant Phone Number IDs. */
export const FAKE_MESSAGING_NUMBER_ID = "fake";
export const FAKE_ASSISTANT_NUMBER_ID = "fake-assistant";

/** The fake's fixed Meta app secret (both numbers share one app). */
export const FAKE_APP_SECRET = "fake";

/** A recorded send: the real input plus the number it left from. */
export type FakeWhatsAppSend = WhatsAppSendInput & { from: string };

export interface WhatsAppMatch {
  to?: string;
  /** Substring of a session text, of an interactive body or option, or of any template parameter. */
  contains?: string;
  /** Template name; `null` matches session messages (text and interactive) only. */
  template?: string | null;
  /** An interactive message of this type (reply buttons or a list). */
  interactive?: "button" | "list";
  /** A reply id the message offers: a button, a list row or a template quick-reply payload. */
  replyId?: string;
  /** The Phone Number ID it was sent from. */
  from?: string;
}

/** A scripted failure: `providerCode: WINDOW_CLOSED` simulates Meta's closed 24-hour window. */
export interface WhatsAppFailure {
  code: ProviderErrorCode;
  providerCode?: string;
}

const textOf = (r: WhatsAppSendInput) => {
  const m = r.message;
  if (m.kind === "text") return m.body;
  if (m.kind === "interactive") return interactiveText(m.interactive);
  return m.params.join("\n");
};

const replyIdsOf = (r: WhatsAppSendInput): string[] => {
  const m = r.message;
  if (m.kind === "interactive") return interactiveReplyIds(m.interactive);
  if (m.kind === "template") return (m.buttons ?? []).map((b) => b.payload);
  return [];
};

const matches = (r: FakeWhatsAppSend, m: WhatsAppMatch) =>
  (m.from === undefined || r.from === m.from) &&
  (m.to === undefined || r.to === m.to) &&
  (m.contains === undefined || textOf(r).includes(m.contains)) &&
  (m.template === undefined ||
    (m.template === null
      ? r.message.kind !== "template"
      : r.message.kind === "template" && r.message.name === m.template)) &&
  (m.interactive === undefined ||
    (r.message.kind === "interactive" && r.message.interactive.type === m.interactive)) &&
  (m.replyId === undefined || replyIdsOf(r).includes(m.replyId));

/** Every assistant template, approved as UTILITY in all fifteen languages. */
export function approvedAssistantCatalogue(): CatalogueRow[] {
  return Object.values(ASSISTANT_TEMPLATES).flatMap((t) =>
    Object.values(ASSISTANT_TEMPLATE_LANGUAGES).map((code) => ({
      name: t.name,
      language: catalogueLanguage(code),
      status: "APPROVED",
      category: "UTILITY",
    })),
  );
}

export function fakeWhatsApp(
  opts: { assistant?: boolean; templates?: "approved" | readonly CatalogueRow[] } = {},
) {
  const rec = fakeRecorder<FakeWhatsAppSend, WhatsAppMatch, WhatsAppFailure>("WhatsApp", matches);
  setWhatsAppForTests({
    accessToken: "fake",
    appSecret: FAKE_APP_SECRET,
    phoneNumberId: FAKE_MESSAGING_NUMBER_ID,
  });
  if (opts.assistant)
    setAssistantWhatsAppForTests({
      accessToken: "fake-assistant",
      appSecret: FAKE_APP_SECRET,
      phoneNumberId: FAKE_ASSISTANT_NUMBER_ID,
    });
  if (opts.templates !== undefined)
    setAssistantTemplateCatalogueForTests(
      opts.templates === "approved" ? approvedAssistantCatalogue() : opts.templates,
    );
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
      setAssistantTemplateCatalogueForTests(undefined);
    },
  };
}

/** What a person sends, as `fakeWhatsAppInbound` puts it in a webhook. */
export type FakeInbound =
  | { kind: "text"; text: string }
  | { kind: "button_reply"; id: string; title: string }
  | { kind: "list_reply"; id: string; title: string; description?: string }
  | { kind: "quick_reply"; payload: string; text: string };

function messageOf(m: FakeInbound): Record<string, unknown> {
  switch (m.kind) {
    case "text":
      return { type: "text", text: { body: m.text } };
    case "button_reply":
      return {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: m.id, title: m.title } },
      };
    case "list_reply":
      return {
        type: "interactive",
        interactive: {
          type: "list_reply",
          list_reply: {
            id: m.id,
            title: m.title,
            ...(m.description ? { description: m.description } : {}),
          },
        },
      };
    case "quick_reply":
      return { type: "button", button: { payload: m.payload, text: m.text } };
  }
}

/**
 * One inbound message as Meta posts it to the webhook, signed with the fake app secret: from
 * `from` (digits, no "+") to the number `to` names (null: no metadata), at `at` (ms; null: no
 * timestamp), answering `context` (a message id) when given.
 */
export function fakeWhatsAppInbound(input: {
  to: string | null;
  from: string;
  message: FakeInbound;
  id: string;
  at?: number | null;
  context?: string;
  secret?: string;
}): { headers: Record<string, string>; rawBody: string } {
  const at = input.at === undefined ? Date.now() : input.at;
  const rawBody = JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              ...(input.to === null ? {} : { metadata: { phone_number_id: input.to } }),
              messages: [
                {
                  from: input.from,
                  id: input.id,
                  ...(at === null ? {} : { timestamp: String(Math.floor(at / 1000)) }),
                  ...(input.context ? { context: { from: input.from, id: input.context } } : {}),
                  ...messageOf(input.message),
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const secret = input.secret ?? FAKE_APP_SECRET;
  return {
    headers: { "x-hub-signature-256": `sha256=${whatsappSignature(secret, rawBody)}` },
    rawBody,
  };
}
