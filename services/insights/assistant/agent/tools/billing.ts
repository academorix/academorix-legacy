import { RecordHandle, type Money } from "@academorix/domain";
import { scheduling } from "~encore/clients";
import { z } from "zod";

import { withAgentActor } from "../../../../lib/agent-actor";
import type { AuthData } from "../../../../lib/auth-data";
import { aiAllowedAthletes, AI_CONSENT_MISSING } from "../../ai-consent";
import { recordAudit } from "../../audit-publish";
import type { AgentTool, ToolContext } from "../types";
import {
  bookingFromSubject,
  bookingSubject,
  PRICE_CHANGED,
  quoteAmount,
  quoteText,
  sameCharge,
  type BookingArgs,
  type QuoteForText,
} from "./booking-rule";
import { record } from "./read";

export {
  bookingFromSubject,
  bookingSubject,
  PRICE_CHANGED,
  quoteAmount,
  quoteText,
  sameCharge,
  type BookingArgs,
  type QuoteForText,
} from "./booking-rule";
import {
  assertConfirmed,
  writeKey,
  type ConfirmChannel,
  type ConfirmedWrite,
} from "../../confirmations";

/*
 * The billing writes the assistant can run for a family (book a session for a child, cancel a
 * booking), shared by the MCP tool server (mcp.ts) and the chat agent (`bookingTools` below).
 * Each has a read-only preview (the booking quote, as the person) and a run that calls
 * scheduling's own endpoint AS THE PERSON with an Idempotency-Key derived from the single-use
 * confirmation token, so a retried call replays. A run takes only a `ConfirmedWrite` (made by
 * `consumeConfirmation` from the person's token) and re-checks inside that it confirms exactly
 * this write (`assertConfirmed`), so no path reaches scheduling without the person's yes.
 * Audit: ids and counts only, never text.
 */

type Caller = AuthData & { tenantID: string; userID: string };
/** The fields of scheduling's booking wire read here (the whole object is returned as-is). */
interface BookingWire {
  id: string;
  eventId: string;
  athleteId: string;
  status: string;
  cancelledAt: string | null;
}

/** The booking quote as the person; refuses a child without AI consent (C9). */
export async function bookingQuote(a: Caller, b: BookingArgs): Promise<QuoteForText> {
  if (!(await aiAllowedAthletes([b.athleteId], a)).has(b.athleteId))
    throw new Error(AI_CONSENT_MISSING);
  return scheduling.sessionBookingQuote(
    {
      id: b.sessionId,
      athleteId: b.athleteId,
      paygAuthorized: b.paygAuthorized,
      ...(b.promoCode ? { promoCode: b.promoCode } : {}),
    },
    { authData: a },
  );
}

async function audited(
  a: Caller,
  channel: ConfirmChannel,
  tool: string,
  id: string,
  ids: { athleteId?: string; eventId?: string },
  key: string,
) {
  // The line reads as the assistant's (kind agent, this tool, on behalf of the member).
  await recordAudit(withAgentActor(a, tool), a.tenantID, {
    action: "assistant.tool_executed",
    // A replayed (idempotent) write records once.
    dedupeKey: `assistant-tool:${key}`,
    scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
    target: {
      type: "session_booking",
      id,
      label: tool,
      ...(ids.athleteId ? { athleteId: ids.athleteId } : {}),
      ...(ids.eventId ? { eventId: ids.eventId } : {}),
    },
    changes: [
      { field: "tool", after: tool, class: "internal" },
      { field: "channel", after: channel, class: "internal" },
    ],
  });
}

/** What a cancel confirmation is bound to. */
export const cancelSubject = (bookingId: string): Record<string, unknown> => ({ bookingId });

export const BOOKING_NOT_FOUND = "That booking was not found.";

/** scheduling's answer for a booking the person may not act for (or a malformed id). */
const notTheirs = (e: unknown) => {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "not_found" || code === "invalid_argument";
};

/**
 * C9 for a cancel: the booking's child, read from scheduling as the person (only a booking they
 * may act for; anyone else's answers not_found), must have AI consent. Chat and MCP alike, before
 * the card and again inside the write.
 */
export async function assertCancelAllowed(a: Caller, bookingId: string): Promise<string> {
  const athleteId = await scheduling.sessionBookingAthlete({ id: bookingId }, { authData: a }).then(
    (r) => r.athleteId,
    (e: unknown) => {
      if (notTheirs(e)) return null;
      throw e;
    },
  );
  if (!athleteId) throw new Error(BOOKING_NOT_FOUND);
  if (!(await aiAllowedAthletes([athleteId], a)).has(athleteId))
    throw new Error(AI_CONSENT_MISSING);
  return athleteId;
}

/**
 * Book, after the person's confirmed yes (the token is single-use; the key replays a retry). The
 * quote is read again as the person: a child without AI consent, or a price other than the one
 * the card showed, books nothing.
 */
export async function runBooking(
  a: Caller,
  b: BookingArgs,
  quoted: Money | null,
  confirmedBy: ConfirmedWrite | null,
): Promise<BookingWire> {
  const token = assertConfirmed(confirmedBy, "book_session", bookingSubject(b, quoted));
  const channel = confirmedBy!.binding.channel;
  const now = await bookingQuote(a, b); // refuses a child without AI consent (C9)
  if (!sameCharge(quoteAmount(now), quoted)) throw new Error(PRICE_CHANGED);
  const key = writeKey(token, channel);
  // The call to scheduling is the assistant's, made for the member with the member's own rights.
  const agent = withAgentActor(a, "book_session");
  const r = await scheduling.bookSession(
    {
      idempotencyKey: key,
      id: b.sessionId,
      athleteId: b.athleteId,
      paygAuthorized: b.paygAuthorized,
      promoCode: b.promoCode,
    },
    { authData: agent },
  );
  await audited(
    a,
    channel,
    "book_session",
    r.id,
    { athleteId: b.athleteId, eventId: b.sessionId },
    key,
  );
  return r;
}

export const CANCEL_PREVIEW =
  "Cancel this booking? Before its cancellation deadline the session comes back; after it the academy's late-cancel rule applies.";

/** Cancel, after the person's confirmed yes. */
export async function runCancel(
  a: Caller,
  bookingId: string,
  confirmedBy: ConfirmedWrite | null,
): Promise<BookingWire> {
  const token = assertConfirmed(confirmedBy, "cancel_booking", cancelSubject(bookingId));
  const channel = confirmedBy!.binding.channel;
  const athleteId = await assertCancelAllowed(a, bookingId); // C9, re-checked at the write
  const key = writeKey(token, channel);
  const agent = withAgentActor(a, "cancel_booking");
  const r = await scheduling.cancelSessionBooking(
    { idempotencyKey: key, id: bookingId },
    { authData: agent },
  );
  await audited(a, channel, "cancel_booking", r.id, { athleteId, eventId: r.eventId }, key);
  return r;
}

// --- the chat agent's booking tools ---------------------------------------------------------------

const BookingInput = z
  .object({
    session: RecordHandle,
    athlete: RecordHandle,
    /** The payer agrees to pay as they go when no plan session or credit covers it. */
    paygAuthorized: z.boolean().optional(),
    promoCode: z.string().trim().min(1).max(40).optional(),
  })
  .strict();
type BookingInput = z.infer<typeof BookingInput>;

function bookingArgs(i: BookingInput, ctx: ToolContext): BookingArgs {
  return {
    sessionId: record(ctx, i.session, "session").id,
    athleteId: record(ctx, i.athlete, "athlete").id,
    paygAuthorized: i.paygAuthorized === true,
    promoCode: i.promoCode ?? null,
  };
}

/**
 * book_session / cancel_booking for the chat agent (writes, behind the approval card) and the
 * read-only booking_quote. Handles name the session, child and booking; the preview is built
 * here from the records (never from the model's words) and the write runs only with the
 * person's ConfirmedWrite.
 */
export function bookingTools(a: Caller): AgentTool[] {
  return [
    {
      kind: "read",
      name: "booking_quote",
      description:
        "What booking a session (handle) for a child (handle) would use: plan sessions, credits or pay-as-you-go with the amount, and the free-cancellation deadline. Read-only.",
      audiences: ["family"],
      input: BookingInput,
      run: async (i, ctx) => {
        const q = await bookingQuote(a, bookingArgs(i as BookingInput, ctx));
        const amount = quoteAmount(q);
        return { model: { quote: quoteText(q) }, raw: { amount }, records: 1 };
      },
    },
    {
      kind: "write",
      name: "book_session",
      description:
        "Book a session (handle) for a child (handle). The person approves it on a card the app shows; it is booked only if they approve.",
      audiences: ["family"],
      input: BookingInput,
      preview: async (i, ctx) => {
        const input = i as BookingInput;
        const b = bookingArgs(input, ctx);
        const q = await bookingQuote(a, b);
        const session = record(ctx, input.session, "session");
        const child = record(ctx, input.athlete, "athlete");
        return {
          preview: {
            title: `Book ${session.label} for ${child.label}?`,
            lines: [...(session.at ? [`Starts ${session.at}`] : []), quoteText(q)],
            amount: quoteAmount(q),
          },
          subject: bookingSubject(b, quoteAmount(q)),
        };
      },
      run: async (confirmed, subject) => {
        const { booking, quoted } = bookingFromSubject(subject);
        const b = await runBooking(a, booking, quoted, confirmed);
        return { model: { booked: true, status: b.status }, records: 1 };
      },
    },
    {
      kind: "write",
      name: "cancel_booking",
      description:
        "Cancel a booking (handle from billing_overview reservations). The person approves it on a card the app shows; it is cancelled only if they approve.",
      audiences: ["family"],
      input: z.object({ booking: RecordHandle }).strict(),
      preview: async (i, ctx) => {
        const booking = record(ctx, (i as { booking: string }).booking, "booking");
        await assertCancelAllowed(a, booking.id); // C9 before the card
        return {
          preview: {
            title: `Cancel ${booking.label}'s booking?`,
            lines: [
              ...(booking.at ? [`Free cancellation until ${booking.at}`] : []),
              CANCEL_PREVIEW,
            ],
            amount: null,
          },
          subject: cancelSubject(booking.id),
        };
      },
      run: async (confirmed, subject) => {
        const b = await runCancel(a, String(subject.bookingId), confirmed);
        return { model: { cancelled: true, status: b.status }, records: 1 };
      },
    },
  ];
}
