import { formatMoney, money, RecordHandle, type Money } from "@academorix/domain";
import { scheduling } from "~encore/clients";
import { z } from "zod";

import type { AuthData } from "../../../../lib/auth-data";
import { aiAllowedAthletes, AI_CONSENT_MISSING } from "../../ai-consent";
import { recordAudit } from "../../audit-publish";
import type { AgentTool, ToolContext } from "../types";
import { record } from "./read";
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
}

/** The parts of scheduling's booking quote the preview reads. */
export interface QuoteForText {
  funded: boolean;
  quote: {
    source: string;
    reason: string | null;
    units: number;
    amountMinor: number | null;
    currency: string | null;
    remainingAfter: number;
    cancelDeadline: string;
    listMinor: number | null;
    promotionMessage: string | null;
  } | null;
}

export const quoteText = (q: QuoteForText): string => {
  if (!q.funded || !q.quote)
    return "This academy takes bookings without session credits: booking only takes a place.";
  const c = q.quote;
  const deadline = `Cancel before ${c.cancelDeadline} to get it back.`;
  if (c.source === "none")
    return c.reason === "payg_not_allowed"
      ? "No plan sessions or credits cover it; it can be booked pay-as-you-go only if the payer agrees."
      : "No plan sessions or credits cover this session, and it can't be paid as you go.";
  if (c.source === "payg" && c.amountMinor !== null && c.currency) {
    const parts = [`Pay as you go: ${formatMoney(money(c.amountMinor, c.currency))}`];
    if (c.listMinor !== null && c.listMinor !== c.amountMinor)
      parts.push(`(list ${formatMoney(money(c.listMinor, c.currency))})`);
    if (c.promotionMessage) parts.push(`— code not applied: ${c.promotionMessage}`);
    return `${parts.join(" ")}. ${deadline}`;
  }
  return `Paid from ${c.source === "allowance" ? "the plan's sessions" : "credits"}: ${c.units} session${c.units === 1 ? "" : "s"}, ${c.remainingAfter} left after. ${deadline}`;
};

/** What a payg booking would charge, in integer minor units (null when nothing is charged). */
export const quoteAmount = (q: QuoteForText): Money | null =>
  q.funded && q.quote?.source === "payg" && q.quote.amountMinor !== null && q.quote.currency
    ? money(q.quote.amountMinor, q.quote.currency)
    : null;

export interface BookingArgs {
  sessionId: string;
  athleteId: string;
  paygAuthorized: boolean;
  promoCode: string | null;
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
  await recordAudit(a, a.tenantID, {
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

/** What a booking confirmation is bound to (record ids, canonical in confirmations.ts). */
export const bookingSubject = (b: BookingArgs): Record<string, unknown> => ({
  sessionId: b.sessionId,
  athleteId: b.athleteId,
  paygAuthorized: b.paygAuthorized,
  promoCode: b.promoCode,
});

/** What a cancel confirmation is bound to. */
export const cancelSubject = (bookingId: string): Record<string, unknown> => ({ bookingId });

/** Book, after the person's confirmed yes (the token is single-use; the key replays a retry). */
export async function runBooking(
  a: Caller,
  b: BookingArgs,
  confirmedBy: ConfirmedWrite | null,
): Promise<BookingWire> {
  const token = assertConfirmed(confirmedBy, "book_session", bookingSubject(b));
  const channel = confirmedBy!.binding.channel;
  if (!(await aiAllowedAthletes([b.athleteId], a)).has(b.athleteId))
    throw new Error(AI_CONSENT_MISSING);
  const key = writeKey(token, channel);
  const r = await scheduling.bookSession(
    {
      idempotencyKey: key,
      id: b.sessionId,
      athleteId: b.athleteId,
      paygAuthorized: b.paygAuthorized,
      promoCode: b.promoCode,
    },
    { authData: a },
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
  const key = writeKey(token, channel);
  const r = await scheduling.cancelSessionBooking(
    { idempotencyKey: key, id: bookingId },
    { authData: a },
  );
  await audited(a, channel, "cancel_booking", r.id, { eventId: r.eventId }, key);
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
          subject: bookingSubject(b),
        };
      },
      run: async (confirmed, subject) => {
        const b = await runBooking(a, subject as unknown as BookingArgs, confirmed);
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
