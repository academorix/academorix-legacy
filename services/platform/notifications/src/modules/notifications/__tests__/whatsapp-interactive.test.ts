import { randomUUID } from "node:crypto";

import type {
  WhatsAppMessage as ChannelWhatsAppMessage,
  WhatsAppReplyButton,
} from "@academorix/domain";

import { newPublicId, toPublicId, withTenant } from "@academorix/db";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { rememberTenant } from "../services/core.service";
import { assistantWhatsAppInbound, whatsappInbound } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import {
  FAKE_ASSISTANT_NUMBER_ID,
  FAKE_MESSAGING_NUMBER_ID,
  fakeWhatsApp,
  fakeWhatsAppInbound,
  type FakeInbound,
} from "../../providers/functions/fake-whatsapp.function";
import {
  messageBody,
  WINDOW_CLOSED,
  whatsappCloud,
  whatsappSignature,
} from "../../providers/functions/whatsapp.function";
import type { WhatsAppInteractive } from "../../providers/functions/whatsapp-interactive-message";
import { textSuppressed } from "../services/text-suppressions.service";
import { handleWhatsAppWebhook } from "../../whatsapp/actions/whatsapp.action";
import {
  ASSISTANT_TEMPLATE_COPY,
  ASSISTANT_TEMPLATES,
  catalogueLanguage,
} from "../actions/whatsapp-assistant-templates";
import {
  ASSISTANT_DEDUPE_PREFIX,
  assistantPhoneNumberId,
  assistantStopConfirmation,
  assistantTemplateCatalogue,
  assistantWhatsAppCredentials,
  assistantWhatsAppMissing,
  assistantWindow,
  handleAssistantInbound,
  sendAssistantReply,
  sendAssistantTemplate,
  sendFromAssistant,
  setAssistantWhatsAppForTests,
} from "../actions/whatsapp-interactive";
import { sendWhatsApp } from "../../whatsapp/services/whatsapp-send.service";

/*
 * ACA-2733: the Academorix Assistant's own WhatsApp sender, kept apart from the academy messaging
 * number. Threat CS / RP (apps/academorix/docs/src/internal/security/threat-model-ai-surface.md, F-AI-08): a reply to the
 * messaging number may join a staff-family thread (safeguarding evidence); a message to the
 * assistant number must reach only the assistant channel adapter, and neither sender's message may
 * ever reach the other. Every provider call goes to the WhatsApp fake (fake numbers only); the
 * fake signs with its fixed fake app secret.
 */

let W: TestWorld;
/** The person the academy messaged (any user id: the relay names them, nothing else reads it). */
const GUARDIAN_USER = randomUUID();
/*
 * This file's own guardian number: a WhatsApp STOP to the messaging number acts in every academy,
 * so a number shared with another suite would let one suite's STOP stop the other's sends.
 */
const GUARDIAN_WA = "971504447331";
const GUARDIAN_E164 = `+${GUARDIAN_WA}`;
/** Another phone that writes only to the assistant number in these tests. */
const STRANGER_WA = "971504447332";

const APP_SECRET = "fake"; // the fake's fixed app secret (providers/fake-whatsapp.ts)

let wa: ReturnType<typeof fakeWhatsApp>;
let toMessaging: MockInstance;
let toAssistant: MockInstance;

beforeAll(async () => {
  W = await buildTestWorld("wai");
  await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    rememberTenant(em, W.tenantId),
  );
});

beforeEach(() => {
  toMessaging = vi.spyOn(whatsappInbound, "publish").mockResolvedValue("msg");
  toAssistant = vi.spyOn(assistantWhatsAppInbound, "publish").mockResolvedValue("msg");
});

afterEach(() => {
  wa?.restore();
  setAssistantWhatsAppForTests(undefined);
  vi.restoreAllMocks();
});

const signed = (payload: unknown, secret = APP_SECRET) => {
  const rawBody = JSON.stringify(payload);
  return {
    headers: { "x-hub-signature-256": `sha256=${whatsappSignature(secret, rawBody)}` },
    rawBody,
  };
};

/** One inbound text, as Meta sends it, to the number `to` names (null: no metadata at all). */
function message(
  to: string | null,
  from: string,
  text: string,
  opts: { id?: string; at?: number | null } = {},
) {
  const at = opts.at === undefined ? Date.now() : opts.at;
  return signed({
    entry: [
      {
        changes: [
          {
            value: {
              ...(to === null ? {} : { metadata: { phone_number_id: to } }),
              messages: [
                {
                  from,
                  id: opts.id ?? `wamid.${newPublicId("event")}`,
                  ...(at === null ? {} : { timestamp: String(Math.floor(at / 1000)) }),
                  type: "text",
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });
}

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/**
 * The academy messages the guardian through the messaging number: the real send (it opens the
 * academy's contact row) and the delivery row the inbound relay finds "the person we last messaged
 * on that number" by. Returns the delivery's id (uuid) and Meta's message id.
 */
async function academyMessagedGuardian(): Promise<{ deliveryId: string; providerRef: string }> {
  return withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
    const { outcome, toHash } = await sendWhatsApp(em, {
      to: GUARDIAN_E164,
      text: "Open day on Saturday",
      academyName: "Elite",
      locale: "en",
      callbackData: W.tenantId,
    });
    expect(outcome.status).toBe("sent");
    const providerRef = outcome.status === "sent" ? outcome.providerRef : "";
    const rows = await em.execute<{ id: string }[]>(
      `WITH n AS (
         INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body,
                                    data, actions, mandatory, in_inbox, dedupe_key, created_at)
         VALUES (gen_random_uuid(), ${TENANT}, ?::uuid, 'transactional', 'test', 'Open day',
                 'Open day on Saturday', '{}'::jsonb, '[]'::jsonb, false, true, ?, now())
         RETURNING id)
       INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode,
                               status, attempts, provider_ref, send_at, created_at, updated_at,
                               provider, account_model, to_hash)
       SELECT gen_random_uuid(), ${TENANT}, n.id, ?::uuid, 'whatsapp', 'instant', 'sent',
              '[]'::jsonb, ?, now(), now(), now(), 'whatsapp_cloud', 'managed', ? FROM n
       RETURNING id::text AS id`,
      [GUARDIAN_USER, `wai:${randomUUID()}`, GUARDIAN_USER, providerRef, toHash],
    );
    const deliveryId = rows[0]?.id ?? "";
    expect(deliveryId).not.toBe("");
    return { deliveryId, providerRef };
  });
}

/** A delivery's status and error, read straight from the academy's rows. */
async function deliveryState(deliveryId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute<{ status: string; last_error: string | null }[]>(
      `SELECT status, last_error FROM deliveries WHERE id = ?::uuid AND tenant_id = ${TENANT}`,
      [deliveryId],
    ),
  );
  return rows[0] ?? null;
}

/** The academy's own WhatsApp state for the guardian's number (messaging side only). */
async function academyContact() {
  const rows = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.execute<{ last_inbound_at: Date | null; opted_out_at: Date | null }[]>(
      `SELECT last_inbound_at, opted_out_at FROM whatsapp_contacts
        WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
      [sha256Hex(GUARDIAN_E164)],
    ),
  );
  return rows[0] ?? null;
}

const academySuppressed = async () =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    textSuppressed(em, "whatsapp", GUARDIAN_E164),
  );

const academySend = async () =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    sendWhatsApp(em, {
      to: GUARDIAN_E164,
      text: "Training at 6",
      academyName: "Elite",
      locale: "en",
      callbackData: W.tenantId,
    }),
  );

const assistantText = (to: string, body: string) =>
  sendFromAssistant({ to, message: { kind: "text", body } });

/** Lift any STOP this file left on the assistant number for a phone (START is the only way). */
async function startAssistant(from: string) {
  await handleWhatsAppWebhook(message(FAKE_ASSISTANT_NUMBER_ID, from, "START"));
}

describe("the assistant sender is configured apart from the messaging number", () => {
  it("is off while nothing is set, and names what to set (names only)", () => {
    setAssistantWhatsAppForTests(null);
    expect(assistantWhatsAppCredentials()).toBeNull();
    expect(assistantPhoneNumberId()).toBe("");
    expect(assistantWhatsAppMissing()).toEqual([
      "WhatsApp assistant phone number id (env-config)",
      "WhatsAppAssistantAccessToken",
      "WhatsAppAppSecret",
    ]);
  });

  it("never shares the messaging number: the same id counts as not configured", () => {
    wa = fakeWhatsApp();
    setAssistantWhatsAppForTests({
      accessToken: "fake-assistant",
      appSecret: APP_SECRET,
      phoneNumberId: FAKE_MESSAGING_NUMBER_ID,
    });
    expect(assistantWhatsAppCredentials()).toBeNull();
    expect(assistantWhatsAppMissing()).toContain(
      "a WhatsApp assistant phone number id other than the messaging number's (env-config)",
    );
  });

  it("without its token the number id still routes, but nothing is processed", () => {
    wa = fakeWhatsApp();
    setAssistantWhatsAppForTests({
      accessToken: "",
      appSecret: APP_SECRET,
      phoneNumberId: FAKE_ASSISTANT_NUMBER_ID,
    });
    expect(assistantPhoneNumberId()).toBe(FAKE_ASSISTANT_NUMBER_ID);
    expect(assistantWhatsAppCredentials()).toBeNull();
    expect(assistantWhatsAppMissing()).toEqual(["WhatsAppAssistantAccessToken"]);
  });
});

describe("a message on one sender never reaches the other (ACA-2733)", () => {
  it("a message to the assistant number reaches only the assistant adapter, never a messaging thread", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await academyMessagedGuardian();
    const windowOf = async () => String((await academyContact())?.last_inbound_at ?? null);
    const before = await windowOf();
    const id = `wamid.${newPublicId("event")}`;
    const res = await handleWhatsAppWebhook(
      message(FAKE_ASSISTANT_NUMBER_ID, GUARDIAN_WA, "What is on this week?", { id }),
    );
    expect(res.status).toBe(200);
    // The academy that last messaged the number is never handed the message.
    expect(toMessaging).not.toHaveBeenCalled();
    expect(toAssistant).toHaveBeenCalledTimes(1);
    const sent = toAssistant.mock.calls[0]?.[0];
    expect(sent).toEqual({
      version: 1,
      dedupeKey: `${ASSISTANT_DEDUPE_PREFIX}${id}`,
      providerMessageId: id,
      from: GUARDIAN_E164,
      text: "What is on this week?",
      control: null,
      // A plain typed message answers no earlier one and carries no tapped reply.
      contextMessageId: null,
      reply: null,
      forwarded: false,
      sentAt: expect.any(String),
      receivedAt: expect.any(String),
    });
    // No academy and no person: the adapter takes both from the channel link only.
    expect(Object.keys(sent ?? {})).not.toContain("tenantId");
    expect(Object.keys(sent ?? {})).not.toContain("senderUserId");
    // The academy's own WhatsApp state for the number is untouched (no window opened there).
    expect(await windowOf()).toBe(before);
    expect(wa.sent()).toHaveLength(1); // only the academy's own message, nothing in reply
    expect(wa.sent()[0]?.from).toBe(FAKE_MESSAGING_NUMBER_ID);
  });

  it("a reply to the messaging number still joins messaging, never the assistant", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await academyMessagedGuardian();
    const res = await handleWhatsAppWebhook(
      message(FAKE_MESSAGING_NUMBER_ID, GUARDIAN_WA, "See you there"),
    );
    expect(res.status).toBe(200);
    expect(toAssistant).not.toHaveBeenCalled();
    expect(toMessaging).toHaveBeenCalledTimes(1);
    expect(toMessaging.mock.calls[0]?.[0]).toMatchObject({
      version: 1,
      tenantId: W.tenantId,
      senderUserId: toPublicId("user", GUARDIAN_USER),
      text: "See you there",
    });
    expect((await academyContact())?.last_inbound_at).not.toBeNull();
  });

  it("messaging inbound is unchanged while no assistant number is configured (no number id needed)", async () => {
    wa = fakeWhatsApp();
    await academyMessagedGuardian();
    await handleWhatsAppWebhook(message(null, GUARDIAN_WA, "Thanks coach"));
    expect(toMessaging).toHaveBeenCalledTimes(1);
    expect(toAssistant).not.toHaveBeenCalled();
  });

  it("before the assistant id is configured, a message naming another number reaches neither and stops nothing", async () => {
    // The assistant number is on the shared Meta app before its id reaches env-config (F-AI-08).
    wa = fakeWhatsApp();
    setAssistantWhatsAppForTests(null);
    expect(assistantPhoneNumberId()).toBe("");
    await academyMessagedGuardian();
    const windowBefore = String((await academyContact())?.last_inbound_at ?? null);
    for (const to of [FAKE_ASSISTANT_NUMBER_ID, "999000111"])
      for (const text of ["Hello", "STOP"]) {
        const res = await handleWhatsAppWebhook(message(to, GUARDIAN_WA, text));
        expect(res.status).toBe(200);
      }
    // Never relayed into the thread of the academy that last messaged the phone, nor the adapter.
    expect(toMessaging).not.toHaveBeenCalled();
    expect(toAssistant).not.toHaveBeenCalled();
    // The STOP wrote no suppression and no opt-out, and nothing was sent in reply.
    expect(await academySuppressed()).toBe(false);
    expect((await academyContact())?.opted_out_at ?? null).toBeNull();
    expect(String((await academyContact())?.last_inbound_at ?? null)).toBe(windowBefore);
    expect(wa.sent()).toHaveLength(1); // only the academy's own message
    expect((await academySend()).outcome.status).toBe("sent");
  });

  it("once the assistant number exists, an event for another number, or none, reaches neither", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await academyMessagedGuardian();
    for (const to of ["999000111", null]) {
      const res = await handleWhatsAppWebhook(message(to, GUARDIAN_WA, "Hello"));
      expect(res.status).toBe(200);
    }
    expect(toMessaging).not.toHaveBeenCalled();
    expect(toAssistant).not.toHaveBeenCalled();
  });

  it("the assistant number without its token: its message is dropped, never relayed to messaging", async () => {
    wa = fakeWhatsApp();
    setAssistantWhatsAppForTests({
      accessToken: "",
      appSecret: APP_SECRET,
      phoneNumberId: FAKE_ASSISTANT_NUMBER_ID,
    });
    await academyMessagedGuardian();
    await handleWhatsAppWebhook(message(FAKE_ASSISTANT_NUMBER_ID, GUARDIAN_WA, "Hello"));
    expect(toMessaging).not.toHaveBeenCalled();
    expect(toAssistant).not.toHaveBeenCalled();
  });

  it("an assistant id equal to the messaging id is never an assistant: the message stays messaging's", async () => {
    wa = fakeWhatsApp();
    setAssistantWhatsAppForTests({
      accessToken: "fake-assistant",
      appSecret: APP_SECRET,
      phoneNumberId: FAKE_MESSAGING_NUMBER_ID,
    });
    await academyMessagedGuardian();
    await handleWhatsAppWebhook(message(FAKE_MESSAGING_NUMBER_ID, GUARDIAN_WA, "Thanks"));
    expect(toAssistant).not.toHaveBeenCalled();
    expect(toMessaging).toHaveBeenCalledTimes(1);
  });

  it("the assistant number's statuses never touch an academy's delivery", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const { deliveryId, providerRef } = await academyMessagedGuardian();
    const res = await handleWhatsAppWebhook(
      signed({
        entry: [
          {
            changes: [
              {
                value: {
                  metadata: { phone_number_id: FAKE_ASSISTANT_NUMBER_ID },
                  statuses: [
                    {
                      id: providerRef,
                      status: "failed",
                      biz_opaque_callback_data: `${W.tenantId}:${toPublicId("delivery", deliveryId)}`,
                      errors: [{ code: 131026 }],
                    },
                  ],
                },
              },
            ],
          },
        ],
      }),
    );
    expect(res.status).toBe(200);
    expect(await deliveryState(deliveryId)).toEqual({ status: "sent", last_error: null });
  });

  it("an unsigned or wrongly signed webhook reaches neither sender (the same signature check)", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const good = message(FAKE_ASSISTANT_NUMBER_ID, STRANGER_WA, "hi");
    expect((await handleWhatsAppWebhook({ headers: {}, rawBody: good.rawBody })).status).toBe(401);
    const forged = signed(JSON.parse(good.rawBody), "not-the-app-secret");
    expect((await handleWhatsAppWebhook(forged)).status).toBe(401);
    expect(toAssistant).not.toHaveBeenCalled();
    expect(toMessaging).not.toHaveBeenCalled();
  });
});

describe("each assistant message once, and only while fresh (threat RP)", () => {
  it("a redelivered message id is handed on once", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const id = `wamid.${newPublicId("event")}`;
    const req = message(FAKE_ASSISTANT_NUMBER_ID, STRANGER_WA, "hello", { id });
    await handleWhatsAppWebhook(req);
    await handleWhatsAppWebhook(req);
    expect(toAssistant).toHaveBeenCalledTimes(1);
    const creds = assistantWhatsAppCredentials();
    expect(creds).not.toBeNull();
    if (!creds) return;
    expect(
      await handleAssistantInbound(
        { from: `+${STRANGER_WA}`, text: "hello", providerMessageId: id, sentAt: Date.now() },
        creds,
      ),
    ).toBe("duplicate");
  });

  it("a message that could not be handed on is processed again when Meta retries", async () => {
    wa = fakeWhatsApp({ assistant: true });
    toAssistant.mockRejectedValueOnce(new Error("pub/sub unavailable"));
    const req = message(FAKE_ASSISTANT_NUMBER_ID, STRANGER_WA, "retry me");
    expect((await handleWhatsAppWebhook(req).catch(() => ({ status: 500 }))).status).toBe(500);
    expect((await handleWhatsAppWebhook(req)).status).toBe(200);
    expect(toAssistant).toHaveBeenCalledTimes(2);
    expect(toMessaging).not.toHaveBeenCalled();
  });

  it("refuses a stale message, one from the future, one with no time and one with no id", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const sixMinutes = 6 * 60_000;
    await handleWhatsAppWebhook(
      message(FAKE_ASSISTANT_NUMBER_ID, STRANGER_WA, "old", { at: Date.now() - sixMinutes }),
    );
    await handleWhatsAppWebhook(
      message(FAKE_ASSISTANT_NUMBER_ID, STRANGER_WA, "ahead", { at: Date.now() + sixMinutes }),
    );
    await handleWhatsAppWebhook(
      message(FAKE_ASSISTANT_NUMBER_ID, STRANGER_WA, "no time", { at: null }),
    );
    expect(toAssistant).not.toHaveBeenCalled();
    const creds = assistantWhatsAppCredentials();
    if (!creds) throw new Error("the fake installs the assistant sender");
    expect(
      await handleAssistantInbound(
        { from: `+${STRANGER_WA}`, text: "x", sentAt: Date.now() },
        creds,
      ),
    ).toBe("no_message_id");
    expect(toAssistant).not.toHaveBeenCalled();
  });
});

describe("STOP and START on each number stay on that number", () => {
  it("STOP to the assistant stops the assistant only, confirmed once from the assistant number", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await academyMessagedGuardian();
    const sentBefore = wa.sent().length;
    await handleWhatsAppWebhook(message(FAKE_ASSISTANT_NUMBER_ID, GUARDIAN_WA, "STOP"));
    // One confirmation, from the assistant number, in its own name.
    expect(wa.sent()).toHaveLength(sentBefore + 1);
    wa.assertSent({
      from: FAKE_ASSISTANT_NUMBER_ID,
      to: GUARDIAN_E164,
      contains: assistantStopConfirmation("en"),
      template: null,
    });
    expect(
      wa
        .sent()
        .slice(sentBefore)
        .some((r) => r.from === FAKE_MESSAGING_NUMBER_ID),
    ).toBe(false);
    // The STOP itself goes to the adapter (its channel consent follows), marked as STOP.
    expect(toAssistant).toHaveBeenCalledTimes(1);
    expect(toAssistant.mock.calls[0]?.[0]).toMatchObject({ control: "stop", text: "STOP" });
    expect(toMessaging).not.toHaveBeenCalled();
    // The academy's messaging is untouched: no STOP there, no suppression, its send still goes.
    expect((await academyContact())?.opted_out_at ?? null).toBeNull();
    expect(await academySuppressed()).toBe(false);
    expect((await academySend()).outcome.status).toBe("sent");
    // A plain message from the stopped phone goes nowhere; the assistant can't write to it.
    toAssistant.mockClear();
    await handleWhatsAppWebhook(message(FAKE_ASSISTANT_NUMBER_ID, GUARDIAN_WA, "hello?"));
    expect(toAssistant).not.toHaveBeenCalled();
    expect(toMessaging).not.toHaveBeenCalled();
    expect((await assistantText(GUARDIAN_E164, "Your schedule")).status).toBe("skipped");
    // START switches the assistant on again; the next reply leaves from the assistant number.
    await startAssistant(GUARDIAN_WA);
    expect(toAssistant).toHaveBeenCalledTimes(1);
    expect(toAssistant.mock.calls[0]?.[0]).toMatchObject({ control: "start" });
    const reply = await assistantText(GUARDIAN_E164, "Your schedule");
    expect(reply.status).toBe("sent");
    wa.assertSent({ from: FAKE_ASSISTANT_NUMBER_ID, to: GUARDIAN_E164, contains: "Your schedule" });
  });

  it("STOP to the messaging number stops the academy's messages only, never the assistant", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await academyMessagedGuardian();
    // The phone writes to the assistant first, opening the assistant's window.
    await handleWhatsAppWebhook(message(FAKE_ASSISTANT_NUMBER_ID, GUARDIAN_WA, "hi assistant"));
    toAssistant.mockClear();
    const sentBefore = wa.sent().length;
    await handleWhatsAppWebhook(message(FAKE_MESSAGING_NUMBER_ID, GUARDIAN_WA, "STOP"));
    // The academy confirms from the messaging number; nothing reaches the assistant.
    expect(
      wa
        .sent()
        .slice(sentBefore)
        .every((r) => r.from === FAKE_MESSAGING_NUMBER_ID),
    ).toBe(true);
    expect(toAssistant).not.toHaveBeenCalled();
    expect((await academySend()).outcome.status).toBe("skipped");
    // The assistant still answers on its own number.
    const reply = await assistantText(GUARDIAN_E164, "Your schedule");
    expect(reply.status).toBe("sent");
    wa.assertSent({ from: FAKE_ASSISTANT_NUMBER_ID, contains: "Your schedule" });
    // Leave the academy's number as it was for the other tests.
    await handleWhatsAppWebhook(message(FAKE_MESSAGING_NUMBER_ID, GUARDIAN_WA, "START"));
    expect((await academySend()).outcome.status).toBe("sent");
  });

  it("answers in the STOP's language", () => {
    expect(assistantStopConfirmation("ar")).toContain("START");
    expect(assistantStopConfirmation("ru")).toContain("START");
    expect(assistantStopConfirmation("en")).toContain("Academorix Assistant");
  });
});

describe("sending from the assistant number", () => {
  it("never sends from the messaging number, and only inside the window the phone opened", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const fresh = "+971504447339";
    // Never wrote: no window, a free-form text is refused before Meta is asked.
    expect(await assistantText(fresh, "hello")).toEqual({ status: "failed", error: WINDOW_CLOSED });
    expect(wa.sent()).toHaveLength(0);
    await handleWhatsAppWebhook(message(FAKE_ASSISTANT_NUMBER_ID, fresh.slice(1), "hi"));
    expect((await assistantText(fresh, "hello")).status).toBe("sent");
    expect(wa.sent().map((r) => r.from)).toEqual([FAKE_ASSISTANT_NUMBER_ID]);
  });

  it("refuses while the assistant sender is not configured, naming what to set", async () => {
    wa = fakeWhatsApp();
    const out = await assistantText(GUARDIAN_E164, "hello");
    expect(out.status).toBe("failed");
    expect(out.status === "failed" ? out.error : "").toContain("WhatsAppAssistantAccessToken");
    expect(wa.sent()).toHaveLength(0);
  });
});

/*
 * ACA-2734: interactive messages, the 24-hour window and the assistant's templates. Every phone
 * below is this block's own (the assistant's contact state is global by design).
 */

/** A message the person sends to the assistant number, signed as Meta signs it. */
const toAssistantNumber = (from: string, m: FakeInbound, context?: string) =>
  fakeWhatsAppInbound({
    to: FAKE_ASSISTANT_NUMBER_ID,
    from,
    message: m,
    id: `wamid.${newPublicId("event")}`,
    ...(context ? { context } : {}),
  });

/** The phone writes to the assistant number: its 24-hour window opens. */
const openWindow = (phone: string) =>
  handleWhatsAppWebhook(toAssistantNumber(phone.replace(/^\+/, ""), { kind: "text", text: "hi" }));

const replyButton = (id: string, title: string): WhatsAppReplyButton => ({
  type: "reply",
  reply: { id, title },
});

const approveButtons: WhatsAppInteractive = {
  type: "button",
  body: { text: "Send the reminder to 4 families?" },
  footer: { text: "Written by Academorix AI" },
  action: { buttons: [replyButton("ax.b1", "Approve"), replyButton("ax.b2", "Cancel")] },
};

/** What the assistant adapter was handed last. */
const lastHandedOn = () => toAssistant.mock.calls.at(-1)?.[0];

describe("a pressed button or picked row reaches the assistant adapter as a reply (ACA-2734)", () => {
  it("a reply button arrives with its reply id, its title and the message it answers", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const res = await handleWhatsAppWebhook(
      toAssistantNumber(
        "971504447340",
        { kind: "button_reply", id: "ax.b1", title: "Approve" },
        "wamid.assistant-sent-1",
      ),
    );
    expect(res.status).toBe(200);
    expect(toAssistant).toHaveBeenCalledTimes(1);
    expect(lastHandedOn()).toMatchObject({
      from: "+971504447340",
      text: "Approve",
      control: null,
      reply: { kind: "button_reply", id: "ax.b1", title: "Approve" },
      contextMessageId: "wamid.assistant-sent-1",
    });
    expect(toMessaging).not.toHaveBeenCalled();
  });

  it("a list row and a template's quick reply arrive as replies too", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await handleWhatsAppWebhook(
      toAssistantNumber("971504447341", { kind: "list_reply", id: "ax.b0.3", title: "Maya" }),
    );
    expect(lastHandedOn()?.reply).toEqual({ kind: "list_reply", id: "ax.b0.3", title: "Maya" });
    await handleWhatsAppWebhook(
      toAssistantNumber("971504447341", {
        kind: "quick_reply",
        payload: "ax.t.answer.1",
        text: "Show answer",
      }),
    );
    expect(lastHandedOn()?.reply).toEqual({
      kind: "quick_reply",
      id: "ax.t.answer.1",
      title: "Show answer",
    });
  });

  it("typed text never carries a reply, even when it reads like a reply id", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await handleWhatsAppWebhook(toAssistantNumber("971504447342", { kind: "text", text: "ax.b1" }));
    expect(lastHandedOn()).toMatchObject({ text: "ax.b1", reply: null, contextMessageId: null });
  });

  it("a button titled STOP is a reply, never an opt-out: only typed text stops the assistant", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const phone = "971504447343";
    await handleWhatsAppWebhook(
      toAssistantNumber(phone, { kind: "button_reply", id: "ax.b0", title: "STOP" }),
    );
    expect(lastHandedOn()).toMatchObject({ control: null, reply: { id: "ax.b0" } });
    expect((await assistantWindow(`+${phone}`)).stopped).toBe(false);
    expect((await assistantText(`+${phone}`, "Still here")).status).toBe("sent");
  });

  it("a reply from a phone that stopped the assistant is dropped", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const phone = "971504447344";
    await handleWhatsAppWebhook(toAssistantNumber(phone, { kind: "text", text: "STOP" }));
    toAssistant.mockClear();
    await handleWhatsAppWebhook(
      toAssistantNumber(phone, { kind: "button_reply", id: "ax.b1", title: "Approve" }),
    );
    expect(toAssistant).not.toHaveBeenCalled();
    await startAssistant(phone);
  });

  it("a reply sent to the messaging number never reaches the assistant", async () => {
    wa = fakeWhatsApp({ assistant: true });
    await handleWhatsAppWebhook(
      fakeWhatsAppInbound({
        to: FAKE_MESSAGING_NUMBER_ID,
        from: "971504447345",
        message: { kind: "button_reply", id: "ax.b1", title: "Approve" },
        id: `wamid.${newPublicId("event")}`,
      }),
    );
    expect(toAssistant).not.toHaveBeenCalled();
  });

  it("the provider reads Meta's reply types into the event and nothing else", () => {
    const { rawBody } = fakeWhatsAppInbound({
      to: FAKE_ASSISTANT_NUMBER_ID,
      from: "971504447346",
      message: { kind: "list_reply", id: "ax.b0.1", title: "Omar", description: "Under-10" },
      id: "wamid.x1",
      context: "wamid.sent",
    });
    const [ev] = whatsappCloud.parseWebhook(rawBody);
    expect(ev).toMatchObject({
      kind: "inbound",
      text: "Omar",
      reply: { kind: "list_reply", id: "ax.b0.1", title: "Omar" },
      contextMessageId: "wamid.sent",
      phoneNumberId: FAKE_ASSISTANT_NUMBER_ID,
    });
    const typed = fakeWhatsAppInbound({
      to: FAKE_ASSISTANT_NUMBER_ID,
      from: "971504447346",
      message: { kind: "text", text: "hello" },
      id: "wamid.x2",
    });
    const [plain] = whatsappCloud.parseWebhook(typed.rawBody);
    expect(plain?.kind === "inbound" ? plain.reply : "status").toBeUndefined();
  });
});

describe("free-form messages only inside the 24-hour window (ACA-2734)", () => {
  it("reply buttons are refused before the phone writes, and sent from the assistant number after", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const phone = "+971504447347";
    const send = () =>
      sendFromAssistant({
        to: phone,
        message: { kind: "interactive", interactive: approveButtons },
      });
    expect(await send()).toEqual({ status: "failed", error: WINDOW_CLOSED });
    wa.assertNothingSent();
    await openWindow(phone);
    expect((await send()).status).toBe("sent");
    wa.assertSent({
      to: phone,
      from: FAKE_ASSISTANT_NUMBER_ID,
      interactive: "button",
      replyId: "ax.b2",
    });
  });

  it("the window closes 24 hours after the phone last wrote", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const phone = "+971504447348";
    await openWindow(phone);
    const w = await assistantWindow(phone);
    expect(w.open).toBe(true);
    expect(w.closesAt).not.toBeNull();
    const later = new Date(Date.now() + 25 * 60 * 60_000);
    expect((await assistantWindow(phone, later)).open).toBe(false);
    expect(
      await sendFromAssistant({ to: phone, message: { kind: "text", body: "late" } }, later),
    ).toEqual({ status: "failed", error: WINDOW_CLOSED });
    expect((await assistantWindow("+971504447349")).open).toBe(false);
  });

  it("an interactive message over one of Meta's limits is never sent, even inside the window", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const phone = "+971504447350";
    await openWindow(phone);
    const four: WhatsAppInteractive = {
      ...approveButtons,
      action: { buttons: ["a", "b", "c", "d"].map((t, i) => replyButton(`ax.b${i}`, t)) },
    };
    expect(
      await sendFromAssistant({ to: phone, message: { kind: "interactive", interactive: four } }),
    ).toEqual({ status: "failed", error: "whatsapp:invalid_interactive" });
    wa.assertNothingSent();
  });

  it("the provider sends the interactive object and a template's quick-reply payload as Meta reads them", () => {
    expect(messageBody({ kind: "interactive", interactive: approveButtons })).toMatchObject({
      type: "interactive",
      interactive: { type: "button", action: { buttons: [{ reply: { id: "ax.b1" } }, {}] } },
    });
    expect(
      messageBody({
        kind: "template",
        name: ASSISTANT_TEMPLATES.answer_ready.name,
        language: "ar",
        params: [],
        buttons: [{ index: 0, payload: "ax.t.answer.1" }],
      }),
    ).toEqual({
      type: "template",
      template: {
        name: ASSISTANT_TEMPLATES.answer_ready.name,
        language: { code: "ar" },
        components: [
          {
            type: "button",
            sub_type: "quick_reply",
            index: "0",
            parameters: [{ type: "payload", payload: "ax.t.answer.1" }],
          },
        ],
      },
    });
  });
});

describe("outside the window only an approved assistant Utility template goes (ACA-2734)", () => {
  it("sends the approved template in the reader's language with its quick-reply payload", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const phone = "+971504447351";
    const out = await sendAssistantTemplate(phone, {
      key: "morning_brief",
      locale: "ar",
      params: ["29 نوفمبر"],
      replyId: "ax.t.brief.1",
    });
    expect(out.status).toBe("sent");
    expect(out.template).toMatchObject({
      name: ASSISTANT_TEMPLATES.morning_brief.name,
      language: "ar",
    });
    wa.assertSent({
      to: phone,
      from: FAKE_ASSISTANT_NUMBER_ID,
      template: ASSISTANT_TEMPLATES.morning_brief.name,
      replyId: "ax.t.brief.1",
      contains: "29 نوفمبر",
    });
  });

  it("falls back to English while the reader's language is not approved yet", async () => {
    const english = Object.values(ASSISTANT_TEMPLATES).map((t) => ({
      name: t.name,
      language: "en",
      status: "APPROVED",
      category: "UTILITY",
    }));
    wa = fakeWhatsApp({ assistant: true, templates: english });
    const out = await sendAssistantTemplate("+971504447352", { key: "answer_ready", locale: "de" });
    expect(out.status).toBe("sent");
    expect(out.template?.language).toBe("en");
  });

  it("refuses when nothing is approved, or Meta moved it to marketing", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: [] });
    expect(
      await sendAssistantTemplate("+971504447353", { key: "answer_ready", locale: "en" }),
    ).toEqual({ status: "failed", error: "whatsapp:template_not_approved", template: null });
    wa.restore();
    wa = fakeWhatsApp({
      assistant: true,
      templates: [
        {
          name: ASSISTANT_TEMPLATES.answer_ready.name,
          language: "en",
          status: "APPROVED",
          category: "MARKETING",
        },
      ],
    });
    expect(
      (await sendAssistantTemplate("+971504447353", { key: "answer_ready", locale: "en" })).status,
    ).toBe("failed");
    wa.assertNothingSent();
  });

  it("never sends the messaging template, an unlisted language, wrong parameters or a record id payload", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const to = "+971504447354";
    const template = (name: string, language: string, params: string[], payload?: string) =>
      sendFromAssistant({
        to,
        message: {
          kind: "template",
          name,
          language,
          params,
          ...(payload ? { buttons: [{ index: 0, payload }] } : {}),
        },
      });
    expect(await template("academy_update", "en", ["Elite", "hi"])).toEqual({
      status: "failed",
      error: "whatsapp:not_an_assistant_template",
    });
    expect(await template(ASSISTANT_TEMPLATES.answer_ready.name, "en_US", [])).toEqual({
      status: "failed",
      error: "whatsapp:template_language",
    });
    expect(await template(ASSISTANT_TEMPLATES.answer_ready.name, "en", ["Maya"])).toEqual({
      status: "failed",
      error: "whatsapp:template_params",
    });
    expect(
      await template(ASSISTANT_TEMPLATES.morning_brief.name, "en", ["call +971 50 444 7354"]),
    ).toEqual({ status: "failed", error: "whatsapp:template_params" });
    expect(await template(ASSISTANT_TEMPLATES.answer_ready.name, "en", [], "ath_123")).toEqual({
      status: "failed",
      error: "whatsapp:template_params",
    });
    wa.assertNothingSent();
  });

  it("never sends a template to a phone that stopped the assistant", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const phone = "971504447355";
    await handleWhatsAppWebhook(toAssistantNumber(phone, { kind: "text", text: "STOP" }));
    const before = wa.sent().length;
    expect(
      (await sendAssistantTemplate(`+${phone}`, { key: "answer_ready", locale: "en" })).status,
    ).toBe("skipped");
    expect(wa.sent()).toHaveLength(before);
    await startAssistant(phone);
  });

  it("reads approval from the synced catalogue (whatsapp_templates)", async () => {
    wa = fakeWhatsApp({ assistant: true });
    const conn = (await getOrm()).em.fork().getConnection();
    const name = ASSISTANT_TEMPLATES.approval_waiting.name;
    // synced far ahead, so a template sync running beside this test never deletes the row.
    await conn.execute(
      `INSERT INTO whatsapp_templates (name, language, status, category, rejected_reason, synced_at)
       VALUES (?, ?, 'APPROVED', 'UTILITY', NULL, '2999-01-01T00:00:00Z')
       ON CONFLICT (name, language) DO UPDATE SET status = 'APPROVED', category = 'UTILITY'`,
      [name, catalogueLanguage("fil")],
    );
    try {
      expect(await assistantTemplateCatalogue()).toContainEqual({
        name,
        language: "fi",
        status: "APPROVED",
        category: "UTILITY",
      });
      const out = await sendAssistantTemplate("+971504447356", {
        key: "approval_waiting",
        locale: "fil",
      });
      expect(out.status).toBe("sent");
      expect(out.template?.language).toBe("fil");
    } finally {
      await conn.execute(`DELETE FROM whatsapp_templates WHERE name = ?`, [name]);
    }
  });
});

describe("an answer goes as session messages in the window, else the template (ACA-2734)", () => {
  const answer: ChannelWhatsAppMessage[] = [
    { type: "text", text: { body: "Four families have not paid for November." } },
    { type: "interactive", interactive: approveButtons },
  ];

  it("inside the window every message goes, in order", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const phone = "+971504447357";
    await openWindow(phone);
    const r = await sendAssistantReply(phone, answer, { key: "answer_ready", locale: "en" });
    expect(r.mode).toBe("session");
    expect(r.pending).toBe(0);
    expect(r.outcomes.map((o) => o.status)).toEqual(["sent", "sent"]);
    expect(wa.sent().map((x) => x.message.kind)).toEqual(["text", "interactive"]);
    wa.assertNotSent({ template: ASSISTANT_TEMPLATES.answer_ready.name });
  });

  it("outside the window only the template goes, and the answer waits", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const phone = "+971504447358";
    const r = await sendAssistantReply(phone, answer, {
      key: "answer_ready",
      locale: "ar",
      replyId: "ax.t.answer.9",
    });
    expect(r.mode).toBe("template");
    expect(r.pending).toBe(2);
    expect(wa.sent()).toHaveLength(1);
    wa.assertSent({
      to: phone,
      template: ASSISTANT_TEMPLATES.answer_ready.name,
      replyId: "ax.t.answer.9",
    });
    // The AI name in Arabic (owner, 2 Dec 2026, FIG-88, ACA-2947).
    expect(ASSISTANT_TEMPLATE_COPY.ar.answer_ready.body).toContain("أكاديموريكس AI");
  });

  it("when Meta says the window closed mid-answer, the template goes once and the rest waits", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const phone = "+971504447359";
    await openWindow(phone);
    wa.failNext({ code: "UNKNOWN", providerCode: WINDOW_CLOSED }, { interactive: "button" });
    const r = await sendAssistantReply(phone, answer, { key: "answer_ready", locale: "en" });
    expect(r.mode).toBe("template");
    expect(r.pending).toBe(1);
    expect(r.outcomes.map((o) => o.status)).toEqual(["sent", "sent"]);
    expect(wa.sent().map((x) => x.message.kind)).toEqual(["text", "template"]);
  });

  it("outside the window with no approved template, nothing goes", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: [] });
    const r = await sendAssistantReply("+971504447360", answer, {
      key: "answer_ready",
      locale: "en",
    });
    expect(r.mode).toBe("none");
    expect(r.pending).toBe(2);
    wa.assertNothingSent();
  });

  it("a phone that stopped the assistant gets nothing", async () => {
    wa = fakeWhatsApp({ assistant: true, templates: "approved" });
    const phone = "971504447361";
    await handleWhatsAppWebhook(toAssistantNumber(phone, { kind: "text", text: "STOP" }));
    const before = wa.sent().length;
    const r = await sendAssistantReply(`+${phone}`, answer, { key: "answer_ready", locale: "en" });
    expect(r.mode).toBe("none");
    expect(r.outcomes[0]?.status).toBe("skipped");
    expect(wa.sent()).toHaveLength(before);
    await startAssistant(phone);
  });
});
