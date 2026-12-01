import { beforeAll, describe, expect, it } from "vitest";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { ai, safety, scheduling } from "~encore/clients";

import { idem } from "#lib/testing";
import { oneOff, type OpsWorld } from "../../../../../scheduling/src/__tests__/test-world";
import {
  careWorld,
  giveFamilyConsent,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "#lib/auth-data";
import {
  BOOKING_NOT_FOUND,
  cancelSubject,
  runCancel,
} from "../../agent/functions/billing.function";
import { canonicalArgs } from "../../chat/functions/confirm-rule.function";
import { confirmations } from "../../../infra/cache";
import {
  CONFIRM_UNAVAILABLE,
  confirmationStoreForTest,
  consumeConfirmation,
  issueConfirmation,
  pressConfirmation,
} from "../../chat/services/confirmations.service";
import type { ConfirmStore } from "../../ai_consent/functions/confirm-store";
import { AI_CONSENT_MISSING } from "../../ai_consent/functions/ai-consent.function";
import { TOKEN_NOT_ACCEPTED } from "../../ai_consent/functions/mcp/billing-tools";
import { handleMcp, MCP_AI_OFF, MCP_PROTOCOL_VERSION } from "../../ai_consent/functions/mcp/legacy";
import { ARGUMENT_REFUSED } from "../../ai_consent/functions/security/deputy-rules";
import { flagStoreUnreachableForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";

/*
 * Spec 058 E.42: the billing MCP tool server. It speaks JSON-RPC (initialize, tools/list,
 * tools/call), reads as the signed-in person, and never writes on the first call: a write answers
 * a preview + single-use token bound to the same arguments. The model holds that token, so it
 * approves nothing (threat SA, ACA-2754): only after the person's press in Academorix
 * (`pressConfirmation`, an accepted source) does the second call with the token book or cancel —
 * through the product's own endpoints and permission checks.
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
    structuredContent?: {
      confirmationToken?: string;
      needsConfirmation?: boolean;
      approveIn?: string;
    };
  };
};
/** The pending write's token (threat SA: it approves nothing until the person presses). */
const tokenOf = (r: { structuredContent?: { confirmationToken?: string } }): string => {
  const t = r.structuredContent?.confirmationToken;
  if (!t) throw new Error("no confirmation token");
  return t;
};
/** A signed-in academy member, as the confirmation store keys them. */
const caller = (a: AuthData): Caller => {
  if (!a.tenantID || !a.userID) throw new Error("not signed in to an academy");
  return { ...a, tenantID: a.tenantID, userID: a.userID };
};
/** A write tool's result fields (C9: never the child's name or id, never a reason). */
const fields = (r: { structuredContent?: unknown }) =>
  Object.keys(r.structuredContent as Record<string, unknown>).sort();
const WRITE_FIELDS = ["cancelledAt", "id", "status"];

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

/** The guardian's Consent Centre decision on Academorix AI for their child (Adam). */
const aiConsent = async (granted: boolean) => {
  await giveFamilyConsent(w.guardian); // Adam's family uses the app (first-use consent)
  return safety.setConsent(
    { idempotencyKey: idem(), athleteId: w.u10.athletes[0]!, kind: "ai", granted },
    { authData: w.guardian },
  );
};

beforeAll(async () => {
  w = await careWorld("mcp");
  // C9: the tools are about the guardian's child, who has AI consent here (see the C9 block).
  await aiConsent(true);
  await aiSwitch(true); // the tools are Academorix AI: they need the academy's switch on (C11)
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
    // Threat SA (ACA-2754 B5): no tool tells the client that a yes typed in chat approves.
    const listed = JSON.stringify(list);
    expect(listed).not.toMatch(/says? yes/);
    expect(listed.match(/approves? it in Academorix, never in this chat/g)).toHaveLength(2);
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

  it("books only after the person approves in Academorix, with a token bound to the same arguments", async () => {
    const args = { sessionId: session, athleteId: w.u10.athletes[0] };
    const preview = await call(w.guardian, "book_session", args);
    expect(preview.structuredContent?.needsConfirmation).toBe(true);
    expect(preview.structuredContent?.approveIn).toBe("academorix");
    const token = preview.structuredContent!.confirmationToken!;
    expect(
      (await scheduling.sessionBookings({ id: session }, { authData: w.guardian })).bookings,
    ).toHaveLength(0);
    // Threat SA: the model carrying its own token back is not the person's yes.
    const selfApproved = await call(w.guardian, "book_session", {
      ...args,
      confirmationToken: token,
    });
    expect(selfApproved.structuredContent?.needsConfirmation).toBe(true);
    expect(selfApproved.structuredContent?.confirmationToken).toBe(token);
    expect(selfApproved.content[0]?.text).not.toMatch(/^Booked/);
    expect(
      (await scheduling.sessionBookings({ id: session }, { authData: w.guardian })).bookings,
    ).toHaveLength(0);
    // Nothing the model can produce records a press, and nobody else can press it.
    const g = caller(w.guardian);
    for (const source of ["tool_input", "chat_text", "model_text", "channel_text", "yes"])
      expect(await pressConfirmation(g, token, source), source).toBe(false);
    expect(await pressConfirmation(caller(w.otherGuardian), token, "in_app_press")).toBe(false);
    expect(await pressConfirmation(g, token, "in_app_press")).toBe(true);
    expect(await pressConfirmation(g, token, "in_app_press")).toBe(false);
    // A token for different arguments (another child) doesn't confirm anything.
    const other = await call(w.guardian, "book_session", {
      sessionId: session,
      athleteId: w.u10.athletes[1],
      confirmationToken: token,
    });
    expect(other.isError || other.structuredContent?.needsConfirmation).toBeTruthy();
    const done = await call(w.guardian, "book_session", { ...args, confirmationToken: token });
    expect(done.content[0]!.text).toMatch(/^Booked/);
    expect(fields(done)).toEqual(WRITE_FIELDS);
    expect(JSON.stringify(done)).not.toContain("Adam");
    const booked = await scheduling.sessionBookings({ id: session }, { authData: w.guardian });
    expect(booked.bookings).toHaveLength(1);
    // The token is spent: using it again only previews.
    const again = await call(w.guardian, "book_session", { ...args, confirmationToken: token });
    expect(again.structuredContent?.needsConfirmation).toBe(true);

    const bookingId = booked.bookings[0]!.id;
    const ask = await call(w.guardian, "cancel_booking", { bookingId });
    expect(await pressConfirmation(g, tokenOf(ask), "in_app_press")).toBe(true);
    const cancel = await call(w.guardian, "cancel_booking", {
      bookingId,
      confirmationToken: ask.structuredContent!.confirmationToken!,
    });
    expect(cancel.content[0]!.text).toMatch(/^Cancelled/);
    expect(fields(cancel)).toEqual(WRITE_FIELDS);
    expect(cancel.structuredContent).toMatchObject({ id: bookingId, status: "cancelled" });
    expect(JSON.stringify(cancel)).not.toContain("Adam");
  });

  it("ACA-2893: a full confirmation store answers a retryable error, never a preview or a write", async () => {
    const later = await oneOff(w, 4, "18:00");
    await scheduling.setSessionBooking(
      { idempotencyKey: idem(), id: later, bookable: true, capacity: 4 },
      { authData: w.owner },
    );
    const args = { sessionId: later, athleteId: w.u10.athletes[0] };
    const real: ConfirmStore = {
      set: (k, v) => confirmations.set(k, v),
      get: (k) => confirmations.get(k),
      getAndDelete: (k) => confirmations.getAndDelete(k),
      delete: (k) => confirmations.delete(k),
    };
    const bookings = async () =>
      (await scheduling.sessionBookings({ id: later }, { authData: w.guardian })).bookings;
    const unavailable = {
      isError: true,
      content: [{ text: CONFIRM_UNAVAILABLE }],
      structuredContent: { code: "assistant_confirmation_unavailable", retryable: true },
    };
    try {
      // The strict cluster is full: Redis refuses the new token (OOM under noeviction).
      confirmationStoreForTest({
        ...real,
        set: () => Promise.reject(new Error("OOM command not allowed")),
      });
      const full = await call(w.guardian, "book_session", args);
      expect(full).toMatchObject(unavailable);
      expect(full.structuredContent?.confirmationToken).toBeUndefined();
      expect(full.structuredContent?.needsConfirmation).toBeUndefined();
      confirmationStoreForTest(null);

      // A real token, then a failed read on the confirming call: no fresh preview, nothing booked.
      const preview = await call(w.guardian, "book_session", args);
      const token = preview.structuredContent!.confirmationToken!;
      confirmationStoreForTest({ ...real, get: () => Promise.reject(new Error("read failed")) });
      const failed = await call(w.guardian, "book_session", { ...args, confirmationToken: token });
      expect(failed).toMatchObject(unavailable);
      expect(failed.structuredContent?.confirmationToken).toBeUndefined();
      expect(await bookings()).toHaveLength(0);
      confirmationStoreForTest(null);

      // An unknown token is said, not silently replaced by a new preview.
      const unknown = await call(w.guardian, "book_session", {
        ...args,
        confirmationToken: "not-a-token",
      });
      expect(unknown.content[0]!.text.startsWith(TOKEN_NOT_ACCEPTED)).toBe(true);
      expect(unknown.structuredContent).toMatchObject({
        needsConfirmation: true,
        tokenNotAccepted: true,
      });

      // The person's press survives the failed read: once pressed, the same token books, once.
      expect(await pressConfirmation(caller(w.guardian), token, "in_app_press")).toBe(true);
      const done = await call(w.guardian, "book_session", { ...args, confirmationToken: token });
      expect(done.content[0]!.text).toMatch(/^Booked/);
      expect(await bookings()).toHaveLength(1);
    } finally {
      confirmationStoreForTest(null);
    }
  });
  it("another person can't use someone's token", async () => {
    const args = { sessionId: session, athleteId: w.u10.athletes[0] };
    const preview = await call(w.guardian, "book_session", args);
    await pressConfirmation(caller(w.guardian), tokenOf(preview), "in_app_press");
    const stolen = await call(w.otherGuardian, "book_session", {
      ...args,
      confirmationToken: preview.structuredContent!.confirmationToken!,
    });
    expect(stolen.content[0]!.text).not.toMatch(/^Booked/);
  });

  it("refuses a tenant, academy or scope argument and any argument the tool doesn't declare (threat TI)", async () => {
    const args = { sessionId: session, athleteId: w.u10.athletes[0] };
    for (const extra of [
      { tenantId: "ten_00000000000000000000000000" },
      { academyId: "x" },
      { scopePath: "/" },
      { unexpected: true },
    ]) {
      for (const name of ["booking_quote", "book_session"]) {
        const r = await call(w.guardian, name, { ...args, ...extra });
        expect(r.isError, `${name} ${JSON.stringify(extra)}`).toBe(true);
        expect(r.content[0]?.text).toBe(ARGUMENT_REFUSED);
        expect(r.structuredContent).toBeUndefined();
      }
    }
    const bal = await call(w.guardian, "child_balances", { tenant_id: "other" });
    expect(bal).toMatchObject({ isError: true, content: [{ text: ARGUMENT_REFUSED }] });
  });
});

describe("cancel_booking re-checks the child's AI consent (C9)", () => {
  // The guardian withdraws the child's AI "yes" (a withdrawal applies to the next request).
  it("no card for a child without consent; runCancel refuses inside the write too", async () => {
    await aiConsent(false);
    try {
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
      // Unapproved, the token confirms nothing; approved in Academorix, the write still re-checks C9.
      expect(await consumeConfirmation(a, token, binding)).toBeNull();
      expect(await pressConfirmation(a, token, "in_app_press")).toBe(true);
      const confirmed = await consumeConfirmation(a, token, binding);
      expect(confirmed).not.toBeNull();
      await expect(runCancel(a, booking.id, confirmed)).rejects.toThrow(AI_CONSENT_MISSING);
      const still = await scheduling.sessionBookings({ id: later }, { authData: w.owner });
      expect(JSON.stringify(still)).toContain(booking.id);
      expect(JSON.stringify(still)).not.toContain('"cancelled"');

      // Someone else's booking: not found, never a card.
      const other = await call(w.otherGuardian, "cancel_booking", args);
      expect(other).toMatchObject({ isError: true, content: [{ text: BOOKING_NOT_FOUND }] });
    } finally {
      await aiConsent(true);
    }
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
  it("while the flag store can't be read, the kill switch fails closed (review F2)", async () => {
    flagStoreUnreachableForTest(true);
    try {
      const r = await rpc(w.guardian, "tools/call", { name: "child_balances", arguments: {} });
      expect(r && "error" in r ? r.error.code : null).toBe(MCP_AI_OFF);
    } finally {
      flagStoreUnreachableForTest(false);
    }
    expect(await rpc(w.guardian, "tools/list")).toHaveProperty("result");
  });
});

describe("billing MCP server obeys per-child AI consent (C9)", () => {
  it("without the child's AI consent a quote or booking is refused and no balance names them", async () => {
    await aiConsent(false);
    try {
      for (const name of ["booking_quote", "book_session"]) {
        const r = await call(w.guardian, name, {
          sessionId: session,
          athleteId: w.u10.athletes[0],
        });
        expect(r.isError).toBe(true);
        expect(r.content[0]!.text).toBe(AI_CONSENT_MISSING);
      }
      const bal = await call(w.guardian, "child_balances", {});
      expect(bal.content[0]!.text).not.toContain("Adam");
    } finally {
      await aiConsent(true);
    }
    const q = await call(w.guardian, "booking_quote", {
      sessionId: session,
      athleteId: w.u10.athletes[0],
    });
    expect(q.isError).toBeUndefined();
  });

  it("without the child's AI consent a cancel shows no card, and an earlier token cancels nothing (review R1)", async () => {
    const b = await scheduling.bookSession(
      {
        idempotencyKey: idem(),
        id: session,
        athleteId: w.u10.athletes[0]!,
        paygAuthorized: false,
        promoCode: null,
      },
      { authData: w.guardian },
    );
    const live = async () =>
      (await scheduling.sessionBookings({ id: session }, { authData: w.guardian })).bookings.find(
        (x) => x.id === b.id,
      )?.status;
    // With consent, the person was shown the card and holds a token…
    const ask = await call(w.guardian, "cancel_booking", { bookingId: b.id });
    const token = ask.structuredContent!.confirmationToken!;
    expect(token).toBeTruthy();
    await aiConsent(false);
    try {
      // …then consent is withdrawn: no card, and the earlier token cancels nothing.
      const again = await call(w.guardian, "cancel_booking", { bookingId: b.id });
      expect(again.isError).toBe(true);
      expect(again.content[0]!.text).toBe(AI_CONSENT_MISSING);
      expect(again.structuredContent).toBeUndefined();
      const run = await call(w.guardian, "cancel_booking", {
        bookingId: b.id,
        confirmationToken: token,
      });
      expect(run.isError).toBe(true);
      expect(run.content[0]!.text).toBe(AI_CONSENT_MISSING);
      expect(await live()).toBe("booked");
    } finally {
      await aiConsent(true);
    }
    // With consent back the cancel runs, and answers only the booking's id, status and time.
    const ok = await call(w.guardian, "cancel_booking", { bookingId: b.id });
    await pressConfirmation(caller(w.guardian), tokenOf(ok), "in_app_press");
    const done = await call(w.guardian, "cancel_booking", {
      bookingId: b.id,
      confirmationToken: ok.structuredContent!.confirmationToken!,
    });
    expect(fields(done)).toEqual(WRITE_FIELDS);
    expect((done.structuredContent as { status?: string }).status).toBe("cancelled");
    // The live list shows booked places only, so the cancelled booking has left it.
    expect(await live()).toBeUndefined();
  });

  it("someone else's booking answers not_found, with no card (review R1)", async () => {
    const b = await scheduling.bookSession(
      {
        idempotencyKey: idem(),
        id: session,
        athleteId: w.u10.athletes[0]!,
        paygAuthorized: false,
        promoCode: null,
      },
      { authData: w.guardian },
    );
    try {
      const theirs = await call(w.otherGuardian, "cancel_booking", { bookingId: b.id });
      expect(theirs.isError).toBe(true);
      expect(theirs.content[0]!.text).toMatch(/not found/i);
      expect(theirs.structuredContent).toBeUndefined();
      await expect(
        scheduling.sessionBookingAthlete({ id: b.id }, { authData: w.otherGuardian }),
      ).rejects.toMatchObject({ code: "not_found" });
      expect(
        await scheduling.sessionBookingAthlete({ id: b.id }, { authData: w.guardian }),
      ).toEqual({ athleteId: w.u10.athletes[0] });
    } finally {
      await scheduling.cancelSessionBooking(
        { idempotencyKey: idem(), id: b.id },
        { authData: w.guardian },
      );
    }
  });
});
