import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, safety, scheduling } from "~encore/clients";

import { idem } from "../../lib/testing";
import { oneOff, type OpsWorld } from "../../academy/scheduling/test-world";
import { careWorld } from "../../care/safety/test-world";
import type { AuthData } from "../../lib/auth-data";
import { BOOKING_NOT_FOUND, cancelSubject, runCancel } from "./agent/tools/billing";
import { canonicalArgs } from "./confirm-rule";
import { consumeConfirmation, issueConfirmation } from "./confirmations";
import { AI_CONSENT_MISSING } from "./ai-consent";
import { handleMcp, MCP_AI_OFF, MCP_PROTOCOL_VERSION } from "./mcp";

/*
 * Spec 058 E.42: the billing MCP tool server. It speaks JSON-RPC (initialize, tools/list,
 * tools/call), reads as the signed-in person, and never writes on the first call: a write answers
 * a preview + single-use token bound to the same arguments, and only the second call with that
 * token books or cancels — through the product's own endpoints and permission checks.
 *
 * The world is the care world (the ops world with its athletes in safety); the guardian's child
 * has an AI "yes" in the Consent Centre (C9) until the C9 block withdraws it.
 */

type Caller = AuthData & { tenantID: string; userID: string };

let w: OpsWorld;
let session = "";
let n = 0;
const rpc = (a: OpsWorld["guardian"], method: string, params?: Record<string, unknown>) =>
  handleMcp(a, { jsonrpc: "2.0", id: ++n, method, ...(params ? { params } : {}) });
const call = async (a: OpsWorld["guardian"], name: string, args: Record<string, unknown>) => {
  const r = await rpc(a, "tools/call", { name, arguments: args });
  if (!r || !("result" in r)) throw new Error(`rpc error: ${JSON.stringify(r)}`);
  return r.result as {
    content: { text: string }[];
    isError?: boolean;
    structuredContent?: { confirmationToken?: string; needsConfirmation?: boolean };
  };
};

/** The guardian's AI decision for their child (C9), through the Consent Centre. */
const childAi = (granted: boolean) =>
  safety.setConsent(
    { idempotencyKey: idem(), athleteId: w.u10.athletes[0]!, kind: "ai", granted },
    { authData: w.guardian },
  );

const aiSwitch = (enabled: boolean) =>
  ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );

beforeAll(async () => {
  w = await careWorld("mcp");
  await aiSwitch(true); // the tools are Academorix AI: they need the academy's switch on (C11)
  await childAi(true); // and the child's AI "yes" (C9)
  session = await oneOff(w, 3, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: session, bookable: true, capacity: 4 },
    { authData: w.owner },
  );
});

describe("billing MCP server", () => {
  it("initializes, lists its tools and ignores notifications", async () => {
    const init = await rpc(w.guardian, "initialize", { protocolVersion: MCP_PROTOCOL_VERSION });
    expect(init).toMatchObject({ result: { protocolVersion: MCP_PROTOCOL_VERSION } });
    const list = await rpc(w.guardian, "tools/list");
    const names = (list as { result: { tools: { name: string }[] } }).result.tools.map(
      (t) => t.name,
    );
    expect(names).toEqual([
      "child_balances",
      "explain_charges",
      "booking_quote",
      "book_session",
      "cancel_booking",
    ]);
    expect(
      await handleMcp(w.guardian, { jsonrpc: "2.0", method: "notifications/initialized" }),
    ).toBeNull();
    expect(await rpc(w.guardian, "nope")).toMatchObject({ error: { code: -32601 } });
  });

  it("reads as the person: a quote, balances, and an unknown invoice is an error", async () => {
    const q = await call(w.guardian, "booking_quote", {
      sessionId: session,
      athleteId: w.u10.athletes[0],
    });
    expect(q.isError).toBeUndefined();
    expect(q.content[0]!.text).toMatch(/only takes a place/);
    const bal = await call(w.guardian, "child_balances", {});
    expect(bal.isError).toBeUndefined();
    const inv = await call(w.guardian, "explain_charges", { invoiceNumber: "INV-NOPE" });
    expect(inv.isError).toBe(true);
    // Someone else's child: the product refuses, as it would in the app.
    const theirs = await call(w.guardian, "booking_quote", {
      sessionId: session,
      athleteId: w.u10.athletes[1],
    });
    expect(theirs.isError).toBe(true);
  });

  it("books only after the person confirms, with a token bound to the same arguments", async () => {
    const args = { sessionId: session, athleteId: w.u10.athletes[0] };
    const preview = await call(w.guardian, "book_session", args);
    expect(preview.structuredContent?.needsConfirmation).toBe(true);
    const token = preview.structuredContent!.confirmationToken!;
    expect(
      (await scheduling.sessionBookings({ id: session }, { authData: w.guardian })).bookings,
    ).toHaveLength(0);
    // A token for different arguments (another child) doesn't confirm anything.
    const other = await call(w.guardian, "book_session", {
      sessionId: session,
      athleteId: w.u10.athletes[1],
      confirmationToken: token,
    });
    expect(other.isError || other.structuredContent?.needsConfirmation).toBeTruthy();
    const done = await call(w.guardian, "book_session", { ...args, confirmationToken: token });
    expect(done.content[0]!.text).toMatch(/^Booked/);
    const booked = await scheduling.sessionBookings({ id: session }, { authData: w.guardian });
    expect(booked.bookings).toHaveLength(1);
    // The token is spent: using it again only previews.
    const again = await call(w.guardian, "book_session", { ...args, confirmationToken: token });
    expect(again.structuredContent?.needsConfirmation).toBe(true);

    const bookingId = booked.bookings[0]!.id;
    const ask = await call(w.guardian, "cancel_booking", { bookingId });
    const cancel = await call(w.guardian, "cancel_booking", {
      bookingId,
      confirmationToken: ask.structuredContent!.confirmationToken!,
    });
    expect(cancel.content[0]!.text).toMatch(/^Cancelled/);
  });

  it("another person can't use someone's token", async () => {
    const args = { sessionId: session, athleteId: w.u10.athletes[0] };
    const preview = await call(w.guardian, "book_session", args);
    const stolen = await call(w.otherGuardian, "book_session", {
      ...args,
      confirmationToken: preview.structuredContent!.confirmationToken!,
    });
    expect(stolen.content[0]!.text).not.toMatch(/^Booked/);
  });
});

describe("cancel_booking re-checks the child's AI consent (C9)", () => {
  // The guardian withdraws the child's AI "yes" (a withdrawal applies to the next request).
  it("no card for a child without consent; runCancel refuses inside the write too", async () => {
    await childAi(false);
    const later = await oneOff(w, 5, "18:00");
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id: later, bookable: true, capacity: 4 },
      { authData: w.owner },
    );
    const booking = await scheduling.bookSession(
      {
        idempotencyKey: idem(),
        id: later,
        athleteId: w.u10.athletes[0]!,
        paygAuthorized: false,
        promoCode: null,
      },
      { authData: w.guardian },
    );
    const args = { bookingId: booking.id };
    const refused = await call(w.guardian, "cancel_booking", args);
    expect(refused).toMatchObject({ isError: true, content: [{ text: AI_CONSENT_MISSING }] });
    expect(refused.structuredContent?.confirmationToken).toBeUndefined();

    // Even holding a valid confirmation (a token issued before a withdrawal), nothing is cancelled.
    const a = w.guardian as Caller;
    const binding = {
      channel: "mcp" as const,
      tool: "cancel_booking",
      args: canonicalArgs(args),
      subject: canonicalArgs(cancelSubject(booking.id)),
    };
    const { token } = await issueConfirmation(a, binding);
    const confirmed = await consumeConfirmation(a, token, binding);
    expect(confirmed).not.toBeNull();
    await expect(runCancel(a, booking.id, confirmed)).rejects.toThrow(AI_CONSENT_MISSING);
    const still = await scheduling.sessionBookings({ id: later }, { authData: w.owner });
    expect(JSON.stringify(still)).toContain(booking.id);
    expect(JSON.stringify(still)).not.toContain('"cancelled"');

    // Someone else's booking: not found, never a card.
    const other = await call(w.otherGuardian, "cancel_booking", args);
    expect(other).toMatchObject({ isError: true, content: [{ text: BOOKING_NOT_FOUND }] });
  });
});

describe("billing MCP server obeys the AI switches (DPIA C11)", () => {
  it("with the academy's AI off, every method but ping is refused; on again, it answers", async () => {
    await aiSwitch(false);
    try {
      for (const method of ["initialize", "tools/list"]) {
        const r = await rpc(w.guardian, method);
        expect(r && "error" in r ? r.error.code : null).toBe(MCP_AI_OFF);
      }
      const r = await rpc(w.guardian, "tools/call", { name: "child_balances", arguments: {} });
      expect(r && "error" in r ? r.error.code : null).toBe(MCP_AI_OFF);
      expect(await rpc(w.guardian, "ping")).toMatchObject({ result: {} });
    } finally {
      await aiSwitch(true);
    }
    expect(await rpc(w.guardian, "tools/list")).toHaveProperty("result");
  });
  // The platform kill switch reaches the same check (ai.availability); it is tested in
  // platform/ai/ai.test.ts with ai.generate, which reads the same flag.
});
