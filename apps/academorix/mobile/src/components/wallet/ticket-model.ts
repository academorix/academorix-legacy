/*
 * Ticket model (C-wallet-tickets): plain functions, no React, so a node test can read them.
 *
 * GATED. The server's `WalletPassKind` is `"membership"` only: there is no trial or event ticket
 * kind, no admits count, no used time and no cancel reason (see the report). Nothing here reads
 * the server. `ticketFacts` is the one place the facts a ticket shows are chosen, so the ticket
 * face only ever receives its result.
 *
 * What a ticket carries: the title of the trial or event, when, where, how many it admits (a
 * number, never a name), the academy and its state. NEVER a child (no first name, no character, no
 * photo, no date of birth, no medical data) and never a surname: a ticket is held by the person
 * who booked it, and what it admits is a count.
 */
import type { AcademorixMessageKey } from "@/src/types/message.type";

/** A trial session or an event. */
export type TicketKind = "trial" | "event";

/** Where a ticket stands: ready to scan, already scanned, or cancelled. */
export type TicketState = "valid" | "used" | "cancelled";

/**
 * Why a cancelled ticket does not work. A fixed set of words the app can translate; a free text
 * from the server is never drawn on a ticket.
 */
export type TicketCancelReason = "event-cancelled" | "weather" | "refunded" | "academy";

/** The facts a ticket shows. Nothing else is ever drawn on it. */
export interface TicketFacts {
  kind: TicketKind;
  /** The trial's or event's title as the academy named it. */
  title: string;
  /** When it starts (ISO date and time). */
  startsAt: string;
  /** Where it happens (venue name), or null. */
  venue: string | null;
  /** How many people the ticket admits (a whole number, at least 1). Never their names. */
  admits: number;
  /** The programme's sport key (tone only), or null for an academy-wide ticket. */
  sportKey: string | null;
  /** The academy's name as the session has it. */
  academyName: string;
  state: TicketState;
  /** When it was scanned (ISO), for a used ticket. */
  usedAt: string | null;
  /** Why it was cancelled, for a cancelled ticket. */
  cancelReason: TicketCancelReason | null;
}

/** A whole number of at least one: a ticket always admits somebody. */
export function admitsOf(n: number): number {
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

/** Cancelled wins over used: a ticket cancelled after a scan no longer works. */
export function ticketStateOf(input: {
  usedAt?: string | null;
  cancelledAt?: string | null;
}): TicketState {
  if (input.cancelledAt) return "cancelled";
  if (input.usedAt) return "used";
  return "valid";
}

/**
 * Choose the facts from whatever the caller has. The input type is wide on purpose (a whole
 * booking may be passed in); the output has only the ten keys, so a test can pin it. A reason is
 * kept only on a cancelled ticket and a used time only on a used one.
 */
export function ticketFacts(input: {
  kind: TicketKind;
  title: string;
  startsAt: string;
  venue?: string | null;
  admits: number;
  sportKey?: string | null;
  academyName: string;
  usedAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: TicketCancelReason | null;
}): TicketFacts {
  const state = ticketStateOf(input);
  return {
    kind: input.kind,
    title: input.title,
    startsAt: input.startsAt,
    venue: input.venue ?? null,
    admits: admitsOf(input.admits),
    sportKey: input.sportKey ?? null,
    academyName: input.academyName,
    state,
    usedAt: state === "used" ? (input.usedAt ?? null) : null,
    cancelReason: state === "cancelled" ? (input.cancelReason ?? null) : null,
  };
}

/** Only a ticket that is still valid may be scanned or added to Wallet. */
export const ticketScannable = (state: TicketState): boolean => state === "valid";

export const TICKET_KIND_KEY: Record<TicketKind, AcademorixMessageKey> = {
  trial: "mobile.walletTicket.kind.trial",
  event: "mobile.walletTicket.kind.event",
};

export const TICKET_STATE_KEY: Record<TicketState, AcademorixMessageKey> = {
  valid: "mobile.walletTicket.state.valid",
  used: "mobile.walletTicket.state.used",
  cancelled: "mobile.walletTicket.state.cancelled",
};

/** The sentence under a cancelled ticket; `unknown` = the plain sentence when no reason is given. */
export const TICKET_CANCEL_KEY: Record<TicketCancelReason | "unknown", AcademorixMessageKey> = {
  unknown: "mobile.walletTicket.cancel.unknown",
  "event-cancelled": "mobile.walletTicket.cancel.eventCancelled",
  weather: "mobile.walletTicket.cancel.weather",
  refunded: "mobile.walletTicket.cancel.refunded",
  academy: "mobile.walletTicket.cancel.academy",
};
