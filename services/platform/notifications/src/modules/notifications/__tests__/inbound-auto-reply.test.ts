/**
 * notifications' automatic reply path (ACA-2889 follow-up), against Postgres with a fake Meta
 * (Encore suite, written for ci-box; never run on box 1): `inboundAutoReply` sends the catalogue's
 * generic line as a WhatsApp session text to the member's number, only when that number wrote to
 * the academy within the 24-hour window, never after a STOP, once per idempotency key, and only
 * inside the academy that asks (another academy's member has no number there). Messaging decides
 * whether a reply is due; its suite is comms/messaging/inbound-auto-reply.test.ts.
 */
import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { notifications, people } from "~encore/clients";

import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { idem } from "../../../../../service-kit/testing";
import { rememberTenant } from "../services/core.service";
import { wroteWithinWindow } from "../actions/inbound-auto-reply";
import { getOrm } from "../../../database/orm";
import { setProviderFetchForTests } from "../../providers/services/sms.service";
import { whatsappSignature } from "../../providers/functions/whatsapp.function";
import { inboundAutoReplyText } from "../functions/text-copy.function";
import { handleWhatsAppWebhook } from "../../whatsapp/actions/whatsapp.action";
import {
  sendWhatsApp,
  SESSION_WINDOW_MS,
  setWhatsAppForTests,
} from "../../whatsapp/services/whatsapp-send.service";

const WA = { accessToken: "wa-test-token", appSecret: "wa-test-app-secret", phoneNumberId: "1056" };
/** This file's guardian has a number of its own (a STOP acts in every academy). */
const GUARDIAN_PHONE = "+971 50 444 7102";
const GUARDIAN_E164 = "+971504447102";
const GUARDIAN_WA = "971504447102";

let calls: Record<string, unknown>[] = [];
let wamid = 0;
function fakeMeta() {
  calls = [];
  setProviderFetchForTests(async (_url, init) => {
    const sent: Record<string, unknown> = JSON.parse(String(init.body ?? "{}"));
    calls.push(sent);
    return new Response(JSON.stringify({ messages: [{ id: `wamid.ar${++wamid}` }] }), {
      status: 200,
    });
  });
}

afterEach(() => {
  setProviderFetchForTests(null);
  setWhatsAppForTests(undefined);
});

const inbound = (from: string, text: string) => {
  const rawBody = JSON.stringify({
    entry: [{ changes: [{ value: { messages: [{ from, type: "text", text: { body: text } }] } }] }],
  });
  return {
    headers: { "x-hub-signature-256": `sha256=${whatsappSignature(WA.appSecret, rawBody)}` },
    rawBody,
  };
};

let W: TestWorld;
let B: TestWorld;
let guardian: string;
let childName: string;

const ask = (tenantId: string, key = `auto-reply:${guardian}:${Date.now()}`) =>
  notifications.inboundAutoReply({
    tenantId,
    recipientUserId: guardian,
    channel: "whatsapp",
    idempotencyKey: key,
  });

beforeAll(async () => {
  W = await buildTestWorld("iar");
  B = await buildTestWorld("iarb");
  const base = draft(W.teams.u10.id);
  const g = base.guardians[0];
  if (!g) throw new Error("the draft has a guardian");
  childName = base.athlete.firstName;
  const made = await people.createAthlete(
    { ...base, guardians: [{ ...g, phone: GUARDIAN_PHONE }] },
    { authData: W.frontDesk },
  );
  const first = made.guardians[0];
  if (!first) throw new Error("the athlete has a guardian");
  guardian = first.userId;
  for (const t of [W, B])
    await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
      rememberTenant(em, t.tenantId),
    );
});

describe("the window rule", () => {
  it("only a number that wrote within 24 hours", () => {
    const now = new Date(Date.UTC(2026, 11, 1, 12));
    expect(wroteWithinWindow(null, now)).toBe(false);
    expect(wroteWithinWindow(new Date(now.getTime() - SESSION_WINDOW_MS + 1), now)).toBe(true);
    expect(wroteWithinWindow(new Date(now.getTime() - SESSION_WINDOW_MS), now)).toBe(false);
  });
});

describe("inboundAutoReply", () => {
  it("a number that has not written to the academy: skipped, nothing sent", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    expect((await ask(W.tenantId)).status).toBe("skipped");
    expect(calls).toHaveLength(0);
  });

  it("the number wrote: one session text with the catalogue's words, never the child's name", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    // The academy messaged the number once (its contact row), then the guardian replied.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      sendWhatsApp(em, {
        to: GUARDIAN_E164,
        text: "Training at 6",
        academyName: "Elite",
        locale: "en",
        callbackData: W.tenantId,
      }),
    );
    expect((await handleWhatsAppWebhook(inbound(GUARDIAN_WA, "Is it on?"))).status).toBe(200);
    calls = [];
    const key = `auto-reply:${guardian}:${idem()}`;
    expect((await ask(W.tenantId, key)).status).toBe("sent");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      type: "text",
      to: GUARDIAN_WA,
      text: { body: inboundAutoReplyText(null) },
    });
    expect(JSON.stringify(calls[0])).not.toContain(childName);
    // Idempotent: the same key again is the same answer and no second send.
    expect((await ask(W.tenantId, key)).status).toBe("sent");
    expect(calls).toHaveLength(1);
  });

  it("tenant isolation: another academy has no number for this member, so nothing is sent", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    expect((await ask(B.tenantId)).status).toBe("bounced");
    expect(calls).toHaveLength(0);
  });

  it("after a STOP: skipped", async () => {
    setWhatsAppForTests(WA);
    fakeMeta();
    await handleWhatsAppWebhook(inbound(GUARDIAN_WA, "STOP"));
    calls = [];
    expect((await ask(W.tenantId)).status).toBe("skipped");
    expect(calls).toHaveLength(0);
    await handleWhatsAppWebhook(inbound(GUARDIAN_WA, "START"));
  });
});
