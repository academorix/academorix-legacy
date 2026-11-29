import { randomUUID } from "node:crypto";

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

import { buildTestWorld, type TestWorld } from "../../academy/people/testing";
import { rememberTenant } from "./core";
import { assistantWhatsAppInbound, whatsappInbound } from "./events";
import { getOrm } from "./orm";
import {
  FAKE_ASSISTANT_NUMBER_ID,
  FAKE_MESSAGING_NUMBER_ID,
  fakeWhatsApp,
} from "./providers/fake-whatsapp";
import { WINDOW_CLOSED, whatsappSignature } from "./providers/whatsapp";
import { textSuppressed } from "./text-suppressions";
import { handleWhatsAppWebhook } from "./whatsapp";
import {
  ASSISTANT_DEDUPE_PREFIX,
  assistantPhoneNumberId,
  assistantStopConfirmation,
  assistantWhatsAppCredentials,
  assistantWhatsAppMissing,
  handleAssistantInbound,
  sendFromAssistant,
  setAssistantWhatsAppForTests,
} from "./whatsapp-interactive";
import { sendWhatsApp } from "./whatsapp-send";

/*
 * ACA-2733: the Academorix Assistant's own WhatsApp sender, kept apart from the academy messaging
 * number. Threat CS / RP (docs/security/threat-model-ai-surface.md, F-AI-08): a reply to the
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
