import type { SendOutcome } from "../../providers/functions/email.function";

/*
 * Pure rules of the grouped push send (ACA-2249, w2). The emergency hand-off's 1,200 pushes cost
 * one mark transaction and one send transaction each (about 150 ms per push on a loaded box, ten
 * at a time); a group of claimed pushes now takes ONE mark transaction, ONE send transaction and
 * one Expo request per 100 messages, with the same idempotency key (the delivery id), the same
 * claim / mark / outcome state machine and the same answer per row as one send each:
 *
 *   - which claimed rows go together (`planSendUnits`): push rows of a group dispatch, never more
 *     than `PUSH_GROUP_MAX`, an urgent (safeguarding) row never with a bulk one; every other row
 *     is sent on its own, as before; the units keep the claim's order (urgent first);
 *   - how a group's messages are split into Expo requests (`packExpoRequests`, at most 100 each);
 *   - what each row's push answered (`expoOutcome`): only a ticket Expo accepted makes it `sent`,
 *     exactly the mapping one push per request had;
 *   - what a group that failed part-way leaves behind (`settleGroupFailure`): before the provider
 *     was called, every row goes back to the status it was claimed from (its mark cleared), so the
 *     next run sends it once; from the provider call on, every row stays `sending` with its mark,
 *     the state the reaper already decides (an emergency push re-sent once, anything else failed
 *     for a person). Never `queued` after the call, so nothing is sent twice by the dispatcher.
 *
 * No I/O here: the dispatcher (core.ts `sendPushGroup`) and the Expo adapter (channels.ts
 * `sendPushBatch`) run these rules.
 */

/** Expo accepts at most this many messages in one push request (docs.expo.dev, push API). */
export const EXPO_MESSAGES_PER_REQUEST = 100;

/** Claimed push rows sent together: one mark, one send transaction, Expo requests of 100. */
export const PUSH_GROUP_MAX = 100;

/** What a unit of a claim needs to know about a claimed row. */
export interface UnitRow {
  channel: string;
  priority: number;
}

/** One claimed row sent on its own, or a group of push rows sent together. */
export type SendUnit<T extends UnitRow> = { kind: "one"; row: T } | { kind: "push"; rows: T[] };

/**
 * The claim's rows as send units, in the claim's order (a unit stands where its first row stood).
 * `grouped`: push rows are sent together, at most `max` a unit, urgent (priority ≤ `urgentMax`)
 * and other rows never in the same unit; without it (the lanes) every row is its own unit.
 */
export function planSendUnits<T extends UnitRow>(
  claimed: readonly T[],
  opts: { grouped: boolean; urgentMax: number; max?: number },
): SendUnit<T>[] {
  const max = Math.max(1, opts.max ?? PUSH_GROUP_MAX);
  const units: SendUnit<T>[] = [];
  const open = new Map<boolean, { kind: "push"; rows: T[] }>();
  for (const row of claimed) {
    if (!opts.grouped || row.channel !== "push") {
      units.push({ kind: "one", row });
      continue;
    }
    const urgent = row.priority <= opts.urgentMax;
    let unit = open.get(urgent);
    if (!unit || unit.rows.length >= max) {
      unit = { kind: "push", rows: [] };
      open.set(urgent, unit);
      units.push(unit);
    }
    unit.rows.push(row);
  }
  return units;
}

/**
 * Inputs (by index) packed into Expo requests in order: each request carries whole inputs and at
 * most `max` messages. An input with more messages than that goes alone (as one push always did).
 * Inputs with no message are left out.
 */
export function packExpoRequests(
  messages: readonly number[],
  max = EXPO_MESSAGES_PER_REQUEST,
): number[][] {
  const requests: number[][] = [];
  let current: number[] = [];
  let size = 0;
  messages.forEach((n, i) => {
    if (n <= 0) return;
    if (current.length && size + n > max) {
      requests.push(current);
      current = [];
      size = 0;
    }
    current.push(i);
    size += n;
  });
  if (current.length) requests.push(current);
  return requests;
}

/** One Expo push ticket (the `data` array of the answer, one per message, in message order). */
export interface ExpoTicket {
  status: string;
  id?: string;
  details?: { error?: string };
}

/** A push answer for one recipient: the outcome and the tokens Expo says are dead. */
export type PushOutcome = SendOutcome & { deadTokens: string[] };

/**
 * One recipient's push outcome from its own tickets (`tickets[i]` answers `tokens[i]`; missing
 * when the request was refused as a whole). Sent only when Expo accepted one of its messages
 * (`ok` with a ticket id); bounced when every token is dead; failed otherwise, with the first
 * ticket's error or the HTTP status. The mapping a request of one recipient always had.
 */
export function expoOutcome(
  tokens: readonly string[],
  tickets: readonly (ExpoTicket | undefined)[],
  httpStatus: number,
): PushOutcome {
  const dead = tokens.filter((_, i) => tickets[i]?.details?.error === "DeviceNotRegistered");
  const ok = tickets.find((t) => t?.status === "ok" && t.id);
  if (ok) return { status: "sent", providerRef: ok.id!, deadTokens: dead };
  if (dead.length === tokens.length)
    return { status: "bounced", error: "expo:DeviceNotRegistered", deadTokens: dead };
  return {
    status: "failed",
    error: `expo:${tickets[0]?.details?.error ?? `http_${httpStatus}`}`,
    deadTokens: dead,
  };
}

/**
 * Each input's outcome from one Expo request that carried `counts[k]` messages for its k-th input,
 * in order (the tickets answer the messages one by one). `perInput` (null): Expo refused the
 * request as a whole before sending anything (a 4xx other than 429 with no tickets, such as tokens
 * of two Expo projects in one request): each input is then sent in a request of its own, so one
 * recipient's request never fails another's.
 */
export function expoRequestOutcomes(
  inputs: readonly { tokens: readonly string[] }[],
  answer: { httpStatus: number; tickets: readonly ExpoTicket[] | null },
): PushOutcome[] | null {
  const { httpStatus, tickets } = answer;
  const refusedWhole =
    !tickets && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 429 && inputs.length > 1;
  if (refusedWhole) return null;
  let at = 0;
  return inputs.map((input) => {
    const own = input.tokens.map((_, i) => tickets?.[at + i]);
    at += input.tokens.length;
    return expoOutcome(input.tokens, own, httpStatus);
  });
}

/**
 * The one answer a group's provider request gives the provider's pace (`noteAnswer`): back-pressure
 * if any row got it (so the pause counts once per request, not once per row), else sent if any row
 * was sent, else the first outcome.
 */
export function groupAnswer(
  outs: readonly SendOutcome[],
  isBackpressure: (error: string | null | undefined) => boolean,
): { status: string; error?: string } | null {
  const pressed = outs.find((o) => o.status !== "sent" && isBackpressure(o.error));
  if (pressed) return pressed;
  return outs.find((o) => o.status === "sent") ?? outs[0] ?? null;
}

/** A claimed row of a group, as far as a failure needs it. */
export interface GroupRow {
  id: string;
  prior: "queued" | "failed";
}

/**
 * What a group's send leaves when it fails part-way (a thrown error, a process that dies, a
 * transaction that cannot commit). `marked`: rows whose provider-call mark this group committed.
 * `markCommitted`: the group's mark transaction finished (so a row outside `marked` was taken back
 * by another run since the claim, and is that run's). `reached`: the provider was (or may have
 * been) called for the group.
 *
 *   - not reached: each of this group's rows goes back to the status it was claimed from, its mark
 *     cleared (the provider was not called). Before the mark committed that is every row (none was
 *     marked; `releaseClaim` touches only a row still `sending` with no mark); after it, only the
 *     marked ones: a row taken back is left to the run that has it, as one send leaves it;
 *   - reached: nothing is undone. Every marked row stays `sending` with its mark: the provider may
 *     have sent it, and the reaper decides (an emergency push once more, with the same delivery id
 *     as its key; anything else failed for a person). Never back to `queued`, never `sent`.
 */
export function settleGroupFailure(
  rows: readonly GroupRow[],
  marked: ReadonlySet<string>,
  state: { markCommitted: boolean; reached: boolean },
): { release: { id: string; prior: GroupRow["prior"]; unmark: boolean }[]; leftSending: string[] } {
  if (state.reached)
    return { release: [], leftSending: rows.filter((r) => marked.has(r.id)).map((r) => r.id) };
  return {
    release: rows
      .filter((r) => !state.markCommitted || marked.has(r.id))
      .map((r) => ({ id: r.id, prior: r.prior, unmark: marked.has(r.id) })),
    leftSending: [],
  };
}
