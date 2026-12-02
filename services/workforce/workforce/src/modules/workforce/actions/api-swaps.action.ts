import { encodeCursor, newPublicId, withTenant } from "@academorix/db";
import { errorCodeOf, parseIsoDateTime } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import type { AuditInput } from "#lib/audit";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  auditScopePath,
  assertVenueReach,
  assertVenueWrite,
  checkId,
  inReach,
  limitOf,
  loadVenueReach,
  managerCaller,
  readCursor,
  readerCaller,
  selfCaller,
  type Caller,
  type Page,
  type VenueReach,
} from "../functions/authz.function";
import { idempotencyStore } from "../../../infra/cache";
import { assertCanWork } from "../services/eligibility.service";
import {
  AssignmentRow,
  ShiftRow,
  SwapRow,
  type ShiftEntity,
  type SwapEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  cleanNote,
  SWAP_KINDS,
  SWAP_STATES,
  type SwapKind,
  type SwapState,
} from "../functions/rules.function";
import {
  LIVE_STATES,
  checkAsk,
  effectiveState,
  exchangedShiftIds,
  isLive,
  isOpenOffer,
  isTakerRefusal,
  isUniqueViolation,
  liveConflict,
  managerIsParty,
  movesOf,
  responderRefusal,
  shiftRefusal,
  supersededIds,
  transition,
  visibleToSelf,
  type TransitionRefusal,
} from "../functions/rules-swaps.function";
import { workforceSettings } from "../listeners/settings-read.listener";
import { academyTimeZone, readAcademy } from "../functions/venues.function";
import { swapWire, type SwapWire } from "../services/wire.service";

/*
 * Shift swaps and cover offers (W3). One staff member asks, another accepts, a manager approves.
 * Tenant and caller come from AuthData only: the asker is the signed-in staff member
 * (`selfCaller`), never a request field. Every endpoint refuses while the `workforce` module is
 * off for the academy. Writes take an Idempotency-Key and are authorised before `idempotent()`.
 *
 *   POST /workforce/swaps                ask: a swap (named taker, optionally a shift offered in
 *                                        exchange) or a cover offer (no taker = open to anyone)  (self)
 *   GET  /workforce/swaps                view / manage: every request; self: own + open offers to take
 *   POST /workforce/swaps/:id/accept     the named taker, or any eligible staff member for an open offer
 *   POST /workforce/swaps/:id/decline    the named taker
 *   POST /workforce/swaps/:id/cancel     the asker withdraws
 *   POST /workforce/swaps/:id/approve    a manager completes an accepted request (manage)
 *   POST /workforce/swaps/:id/reject     a manager turns a request down (manage)
 *
 * States: asked -> accepted -> approved, or declined / cancelled / rejected / expired
 * (`rules-swaps.ts`). With `workforce.swaps.needApproval` off an accept completes the move at once.
 * Completing a move is ONE `withTenant` transaction: the taker is re-checked with `assertCanWork`
 * (and the asker for an exchange), the old assignments are released, the new ones created, the
 * request is `approved` and the other live requests on those shifts are cancelled.
 *
 * Concurrency. A decision locks the shift rows it touches (sorted by id, so two decisions can't
 * deadlock each other), THEN the request row, and only then reads the state and the live
 * assignments, so a concurrent assign / cancel of the shift (`api-shifts.ts` locks the shift
 * first too), another decision on the same request or a second approval of a shared shift is
 * serialised, and the loser sees the new state (`aborted`). The overlap check of a person is
 * serialised with a per-(academy, person) advisory lock. A caller may also send `expectedState`;
 * a different stored state answers `aborted` (reload and look again), checked only after the
 * caller is shown to be a party to the request (no state leaks to anyone else). Two askers racing
 * for one shift and kind meet the partial unique index `workforce_swaps_live_uq`: `aborted`.
 * A database deadlock or serialization failure is not mapped (the repo has no helper for it):
 * it reaches the caller as a plain error and the request is safe to repeat.
 *
 * Audit is published after the transaction commits (the same pattern as `api-shifts.ts`): a
 * crash between the two loses the audit record, never the move. Ids, states and counts only.
 *
 * Privacy: a staff member who is not a party to a request (an open offer they may take) never
 * sees its `reason` or a manager's `decisionNote`. A manager can't approve or reject a request
 * they are part of. A decision on a shift that has started expires the request
 * (`workforce_swap_closed`).
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const swapNotFound = () => coded.notFound("workforce_swap_not_found", "request not found");
const shiftNotFound = () => coded.notFound("workforce_shift_not_found", "shift not found");
const staffNotFound = () => coded.notFound("workforce_staff_not_found", "staff member not found");

const SWAP_KIND_SET: ReadonlySet<string> = new Set(SWAP_KINDS);
const SWAP_STATE_SET: ReadonlySet<string> = new Set(SWAP_STATES);

/** A row lock: a fresh read, held to the end of the transaction. */
const LOCK = { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true } as const;

/** Batches a filtered list reads before it hands back a (possibly short) page with a cursor. */
const MAX_ROUNDS = 25;

const liveStates = (): string[] => [...LIVE_STATES];

const ids = (r: SwapEntity) => ({
  id: r.id as string,
  shiftId: r.shiftId as string,
  offeredShiftId: (r.offeredShiftId as string | null) ?? null,
  fromStaffId: (r.fromStaffId as string | null) ?? null,
  toStaffId: (r.toStaffId as string | null) ?? null,
  kind: r.kind,
  state: r.state,
});

const span = (s: ShiftEntity) => ({ id: s.id as string, startsAt: s.startsAt, endsAt: s.endsAt });

/**
 * The request as sent: a live one on a shift that has started reads as `expired`. With a
 * `viewer` (a staff member, not a manager) who is not a party to it, the words of the people
 * involved (`reason`, `decisionNote`) are left out.
 */
function present(
  row: SwapEntity,
  shift: ShiftEntity | null | undefined,
  now: Date,
  viewer: string | null,
): SwapWire {
  const wire: SwapWire = {
    ...swapWire(row),
    state: effectiveState(row.state as SwapState, shift, now),
  };
  if (viewer !== null && wire.fromStaffId !== viewer && wire.toStaffId !== viewer)
    return { ...wire, reason: null, decisionNote: null };
  return wire;
}

function optionalInstant(v: string | undefined, field: string): Date | null {
  return v ? new Date(parseIsoDateTime(v, field)) : null;
}

function expectedStateOf(v: string | null | undefined): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (!SWAP_STATE_SET.has(v))
    throw coded.invalidArgument("workforce_invalid_argument", "unknown expectedState");
  return v;
}

/** A transition the state machine refused. */
function refuse(r: TransitionRefusal): never {
  switch (r) {
    case "closed":
      throw coded.aborted("workforce_swap_closed", "that request is already closed");
    case "already_accepted":
      throw coded.aborted("workforce_swap_already_decided", "that request was already accepted");
    case "not_accepted_yet":
      throw coded.failedPrecondition("workforce_swap_not_allowed", "nobody has accepted it yet");
  }
}

const expiredError = () =>
  coded.failedPrecondition("workforce_swap_closed", "that request expired: the shift has started");

/** A manager can't decide a request they asked or were asked. */
const managerPartyError = () =>
  coded.permissionDenied(
    "workforce_swap_not_allowed",
    "you can't decide a request you are part of: another manager does",
  );

/**
 * Reads a request for a decision under locks: the shifts it touches first (sorted by id), then
 * the request row. `check` runs first (who may act: not_found for a stranger, so nothing leaks),
 * then `expected` (the stale-write guard). The shift of the request comes back locked. With a
 * venue `reach` (managers' decisions, setting `workforce.rota.branchManagersSeeAll`), a request
 * touching a venue out of reach is `not_found` before anything else is said about it.
 */
async function loadDecision(
  em: Em,
  id: string,
  expected: string | null,
  check: (row: SwapEntity) => void,
  reach: VenueReach = null,
): Promise<{ row: SwapEntity; shift: ShiftEntity; shifts: ShiftEntity[] }> {
  const peek = await em.findOne(SwapRow, { id: id as never });
  if (!peek) throw swapNotFound();
  const shiftIds = [
    ...new Set([
      peek.shiftId as string,
      ...(peek.offeredShiftId ? [peek.offeredShiftId as string] : []),
    ]),
  ].sort();
  const shifts = await em.find(
    ShiftRow,
    { id: { $in: shiftIds as never[] } },
    { ...LOCK, orderBy: { id: "asc" } },
  );
  const row = await em.findOne(SwapRow, { id: id as never }, LOCK);
  if (!row) throw swapNotFound();
  // A request on a shift (or an offered shift) of a venue out of the caller's reach is not found.
  for (const s of shifts) assertVenueReach(reach, s.venueId as string, swapNotFound);
  check(row);
  if (expected !== null && row.state !== expected)
    throw coded.aborted("workforce_swap_already_decided", `the request is now ${row.state}`);
  const shift = shifts.find((s) => s.id === row.shiftId);
  if (!shift) throw shiftNotFound();
  return { row, shift, shifts };
}

/** Who may answer a request: the named taker, anyone for an open offer, never the asker. */
function responderCheck(staffId: string, askerMessage: string) {
  return (row: SwapEntity) => {
    const who = responderRefusal(ids(row), staffId);
    if (who === "asker") throw coded.permissionDenied("workforce_swap_not_yours", askerMessage);
    if (who) throw swapNotFound();
  };
}

async function liveAssignmentsOf(em: Em, shiftId: string) {
  return em.find(AssignmentRow, { shiftId: shiftId as never, status: { $ne: "released" } });
}

/** Ends a live request whose shift has started; true when it did (the caller flushes and answers). */
function expireIfStarted(row: SwapEntity, shift: ShiftEntity, now: Date): boolean {
  if (!isLive(row.state) || shift.startsAt.getTime() > now.getTime()) return false;
  row.state = "expired";
  row.updatedAt = now;
  return true;
}

/** The people on a request must hold a staff role now (iam's answer), before anything is written. */
async function assertStaff(userIds: readonly (string | null)[]): Promise<void> {
  const want = [...new Set(userIds.filter((u): u is string => u !== null))];
  if (want.length === 0) return;
  const staff = (await iam.activeStaff({ userIds: want })).userIds;
  if (want.some((u) => !staff.includes(u))) throw staffNotFound();
}

/** The two people of a request, read before `idempotent()` (not a decision: nothing is locked). */
async function peekPeople(a: Caller, id: string, reach: VenueReach = null) {
  const { row, venues } = await withTenant(await getOrm(), a, async (em) => {
    const r = await em.findOne(SwapRow, { id: id as never });
    if (!r) return { row: null, venues: [] as string[] };
    const shiftIds = [
      r.shiftId as string,
      ...(r.offeredShiftId ? [r.offeredShiftId as string] : []),
    ];
    const shifts = await em.find(ShiftRow, { id: { $in: shiftIds as never[] } });
    return { row: r, venues: shifts.map((s) => s.venueId as string) };
  });
  if (!row) throw swapNotFound();
  for (const v of venues) assertVenueReach(reach, v, swapNotFound);
  const p = ids(row);
  return { fromStaffId: p.fromStaffId, toStaffId: p.toStaffId, venues };
}

/** The shift a swap offers in exchange: it must be live, ahead of us, and the taker's. */
async function loadOffered(
  em: Em,
  offeredShiftId: string,
  takerId: string,
  askerId: string,
  now: Date,
): Promise<ShiftEntity> {
  const offered = await em.findOne(ShiftRow, { id: offeredShiftId as never });
  const invalid = () =>
    coded.failedPrecondition(
      "workforce_swap_offered_shift_invalid",
      "the shift offered in exchange isn't one the taker holds, or it can no longer be swapped",
    );
  if (!offered || shiftRefusal(offered, now) !== null) throw invalid();
  const live = await liveAssignmentsOf(em, offeredShiftId);
  if (!live.some((l) => l.staffId === takerId)) throw invalid();
  if (live.some((l) => l.staffId === askerId))
    throw coded.failedPrecondition(
      "workforce_shift_already_assigned",
      "the person asking is already on the shift offered in exchange",
    );
  return offered;
}

/**
 * Makes the move, inside the caller's transaction (the caller flushes once; the shifts and the
 * request are locked by `loadDecision`): the people are serialised per academy and person, the
 * taker is re-checked (`assertCanWork`, the exchanged shifts not counting as overlaps), and for
 * an exchange the asker too; the old assignments are released and the new ones created (`by` is
 * the manager, or null when an accept completed it with no approval); the other live requests on
 * those shifts are cancelled. Returns how many.
 */
async function completeMove(
  em: Em,
  a: Caller,
  by: string | null,
  row: SwapEntity,
  shift: ShiftEntity,
  takerId: string,
  timeZone: string,
  now: Date,
): Promise<number> {
  const swap = ids(row);
  const askerId = swap.fromStaffId;
  if (!askerId) throw swapNotFound();
  const refusal = shiftRefusal(shift, now);
  if (refusal === "cancelled")
    throw coded.failedPrecondition("workforce_shift_cancelled", "that shift was cancelled");
  if (refusal === "started") throw expiredError();

  const live = await liveAssignmentsOf(em, swap.shiftId);
  if (!live.some((l) => l.staffId === askerId))
    throw coded.failedPrecondition(
      "workforce_not_assigned",
      "the person asking no longer holds that shift",
    );
  if (live.some((l) => l.staffId === takerId))
    throw coded.failedPrecondition(
      "workforce_shift_already_assigned",
      "that person is already on the shift",
    );

  let offered: ShiftEntity | null = null;
  if (swap.offeredShiftId)
    offered = await loadOffered(em, swap.offeredShiftId, takerId, askerId, now);

  // One overlap check at a time per person (sorted: no two moves wait on each other).
  for (const staff of [...new Set([askerId, takerId])].sort())
    await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `workforce:staff:${a.tenantID}:${staff}`,
    ]);
  const ignoreShiftIds = exchangedShiftIds(swap);
  await assertCanWork(em, takerId, span(shift), { timeZone, ignoreShiftIds });
  if (offered) await assertCanWork(em, askerId, span(offered), { timeZone, ignoreShiftIds });

  const shiftsById = new Map<string, ShiftEntity>([[swap.shiftId, shift]]);
  if (offered) shiftsById.set(offered.id as string, offered);
  for (const m of movesOf({ ...swap, fromStaffId: askerId }, takerId)) {
    const current = (await liveAssignmentsOf(em, m.shiftId)).find(
      (l) => l.staffId === m.fromStaffId,
    );
    if (!current)
      throw coded.failedPrecondition(
        "workforce_not_assigned",
        "someone no longer holds a shift in this exchange",
      );
    current.status = "released";
    em.create(AssignmentRow, {
      id: newPublicId("workforceAssignment") as never,
      tenantId: a.tenantID as never,
      shiftId: m.shiftId as never,
      staffId: m.toStaffId as never,
      status: "assigned",
      assignedBy: by as never,
      createdAt: now,
    });
    const s = shiftsById.get(m.shiftId)!;
    s.status = "assigned";
    s.updatedAt = now;
    s.version += 1;
  }

  // Other live requests that name a shift that just changed hands can't go ahead.
  const touched = exchangedShiftIds(swap) as never[];
  const others = await em.find(SwapRow, {
    state: { $in: liveStates() },
    $or: [{ shiftId: { $in: touched } }, { offeredShiftId: { $in: touched } }],
  });
  const closing = new Set(supersededIds(swap, others.map(ids)));
  for (const o of others)
    if (closing.has(o.id as string)) {
      o.state = "cancelled";
      o.updatedAt = now;
    }
  return closing.size;
}

const change = (field: string, before: unknown, after: unknown) => ({
  field,
  before,
  after,
  class: "internal",
});

function audit(
  a: Caller,
  action: string,
  swapId: string,
  changes: AuditInput["changes"],
  key: string,
) {
  return recordAudit(a, a.tenantID, {
    action,
    scopePath: auditScopePath(a),
    target: { type: "workforce_swap", id: swapId },
    changes,
    idempotencyKey: key,
  });
}

// --- ask ------------------------------------------------------------------------------------------

interface AskSwapRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The shift (`wsh_…`) the caller holds and wants to give away. */
  shiftId: string;
  /** swap | cover */
  kind: string;
  /** The staff member (`usr_…`) asked. A swap needs one; a cover offer without one is open to anyone. */
  toStaffId?: string | null;
  /** A swap only: a shift the taker holds that the caller takes in exchange. */
  offeredShiftId?: string | null;
  /** The caller's own words (not audited). */
  reason?: string | null;
}

export const askSwap = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/swaps" },
  async (req: AskSwapRequest): Promise<SwapWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceShift", req.shiftId);
      if (!SWAP_KIND_SET.has(req.kind))
        throw coded.invalidArgument("workforce_invalid_argument", "kind is swap or cover");
      const kind = req.kind as SwapKind;
      const toStaffId = req.toStaffId ? checkId("user", req.toStaffId) : null;
      const offeredShiftId = req.offeredShiftId
        ? checkId("workforceShift", req.offeredShiftId)
        : null;
      const reason = cleanNote(req.reason, "reason");
      const askRefusal = checkAsk({
        kind,
        shiftId: req.shiftId,
        toStaffId,
        offeredShiftId,
        askerId: staffId,
      });
      if (askRefusal)
        throw coded.invalidArgument(
          "workforce_invalid_argument",
          {
            swap_needs_taker: "a swap names the person you ask; a cover offer can be open",
            cover_has_offered_shift: "only a swap offers a shift in exchange",
            taker_is_asker: "you can't ask yourself",
            offered_is_same_shift: "the shift offered must be another shift",
          }[askRefusal],
        );
      // Only someone who holds a staff role in this academy now can be asked.
      await assertStaff([toStaffId]);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "askSwap",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          let out: SwapWire;
          try {
            out = await withTenant(await getOrm(), a, async (em) => {
              const shift = await em.findOne(ShiftRow, { id: req.shiftId as never }, LOCK);
              if (!shift) throw shiftNotFound();
              const live = await liveAssignmentsOf(em, req.shiftId);
              // Only the shift's current assignee may ask.
              if (!live.some((l) => l.staffId === staffId))
                throw coded.permissionDenied("workforce_not_assigned", "you are not on that shift");
              const refusal = shiftRefusal(shift, now);
              if (refusal === "cancelled")
                throw coded.failedPrecondition(
                  "workforce_shift_cancelled",
                  "that shift was cancelled",
                );
              if (refusal === "started")
                throw coded.failedPrecondition(
                  "workforce_shift_in_past",
                  "that shift has already started",
                );
              if (toStaffId && live.some((l) => l.staffId === toStaffId))
                throw coded.failedPrecondition(
                  "workforce_shift_already_assigned",
                  "that person is already on the shift",
                );
              const sameShift = await em.find(SwapRow, {
                shiftId: req.shiftId as never,
                state: { $in: liveStates() },
              });
              // The friendly pre-check; the partial unique index is the guarantee.
              if (liveConflict(sameShift.map(ids), req.shiftId, kind))
                throw coded.failedPrecondition(
                  "workforce_swap_not_allowed",
                  "there is already a request open for that shift",
                );
              if (offeredShiftId && toStaffId)
                await loadOffered(em, offeredShiftId, toStaffId, staffId, now);
              const row = em.create(SwapRow, {
                id: newPublicId("workforceSwap") as never,
                tenantId: a.tenantID as never,
                shiftId: req.shiftId as never,
                fromStaffId: staffId as never,
                toStaffId: toStaffId as never,
                kind,
                offeredShiftId: offeredShiftId as never,
                state: "asked",
                reason,
                respondedBy: null,
                respondedAt: null,
                decidedBy: null,
                decidedAt: null,
                decisionNote: null,
                createdAt: now,
                updatedAt: now,
              });
              await em.flush();
              return present(row, shift, now, staffId);
            });
          } catch (e) {
            // Two askers raced for one shift and kind: the other one's request won.
            if (isUniqueViolation(e))
              throw coded.aborted(
                "workforce_swap_not_allowed",
                "another request for that shift was just made: reload and look again",
              );
            throw e;
          }
          await audit(
            a,
            "workforce_swap.asked",
            out.id,
            [
              { field: "kind", after: kind, class: "internal" },
              { field: "shiftId", after: out.shiftId, class: "internal" },
              { field: "toStaffId", after: out.toStaffId, class: "internal" },
              { field: "offeredShiftId", after: out.offeredShiftId, class: "internal" },
            ],
            req.idempotencyKey,
          );
          return out;
        },
      );
    }),
);

// --- list -----------------------------------------------------------------------------------------

interface ListSwapsRequest {
  /**
   * asked | accepted | approved | declined | cancelled | rejected | expired, as the request
   * reads now (a live request on a shift that has started is `expired`).
   */
  state?: Query<string>;
  shiftId?: Query<string>;
  /** Requests on shifts that end after this instant (ISO). */
  from?: Query<string>;
  /** Requests on shifts that start before this instant (ISO). */
  to?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listSwaps = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/swaps" },
  async (req: ListSwapsRequest): Promise<Page<SwapWire>> =>
    guard(async () => {
      // Managers and viewers see every request; a staff member sees their own and open offers.
      const { a, staffId, all } = readerCaller();
      await assertModuleOn(a);
      if (req.state && !SWAP_STATE_SET.has(req.state))
        throw coded.invalidArgument("workforce_invalid_argument", "unknown state");
      if (req.shiftId) checkId("workforceShift", req.shiftId);
      const from = optionalInstant(req.from, "from");
      const to = optionalInstant(req.to, "to");
      const cursor = readCursor(req.cursor, "workforceSwap");
      const limit = limitOf(req.limit);
      const now = new Date();
      const viewer = all ? null : staffId;
      // Viewers see the requests on shifts (and offered shifts) of the venues they reach; a staff
      // member's own view is not narrowed (their own requests and the open offers they could take).
      const reach = all ? await loadVenueReach(a, ["workforce.view", "workforce.manage"]) : null;
      // The stored states a requested state can read from ("expired" also reads from live ones).
      const stored = req.state
        ? req.state === "expired"
          ? ["expired", ...liveStates()]
          : [req.state]
        : null;
      return withTenant(await getOrm(), a, async (em) => {
        const items: SwapWire[] = [];
        let after = cursor;
        let nextCursor: string | null = null;
        const keyOf = (r: SwapEntity) => ({ at: r.createdAt, id: r.id as string });
        const cursorOf = (k: { at: Date; id: string }) =>
          encodeCursor({ k: k.at.toISOString(), id: k.id });

        for (let round = 0; ; round++) {
          const and: Record<string, unknown>[] = [];
          if (viewer !== null)
            and.push({
              $or: [
                { fromStaffId: viewer as never },
                { toStaffId: viewer as never },
                {
                  kind: "cover",
                  toStaffId: null,
                  state: "asked",
                  fromStaffId: { $ne: viewer as never },
                },
              ],
            });
          if (after)
            and.push({
              $or: [
                { createdAt: { $lt: after.at } },
                { createdAt: after.at, id: { $lt: after.id as never } },
              ],
            });
          const rows = await em.find(
            SwapRow,
            {
              ...(stored ? { state: { $in: stored } } : {}),
              ...(req.shiftId ? { shiftId: req.shiftId as never } : {}),
              ...(and.length ? { $and: and } : {}),
            } as never,
            { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
          );
          const batch = rows.slice(0, limit);
          const more = rows.length > limit;
          const last = batch[batch.length - 1];

          const shifts = new Map<string, ShiftEntity>();
          const shiftIds = [
            ...new Set(
              batch.flatMap((r) =>
                r.offeredShiftId
                  ? [r.shiftId as string, r.offeredShiftId as string]
                  : [r.shiftId as string],
              ),
            ),
          ];
          if (shiftIds.length)
            for (const s of await em.find(ShiftRow, { id: { $in: shiftIds as never[] } }))
              shifts.set(s.id as string, s);

          // What passes: the shift window, what a staff member may see, the state as it reads.
          let passed = batch.filter((r) => {
            const s = shifts.get(r.shiftId as string);
            if (reach !== null) {
              const o = r.offeredShiftId ? shifts.get(r.offeredShiftId as string) : null;
              if (!s || !inReach(reach, s.venueId as string)) return false;
              if (r.offeredShiftId && !(o && inReach(reach, o.venueId as string))) return false;
            }
            if (from && !(s && s.endsAt.getTime() > from.getTime())) return false;
            if (to && !(s && s.startsAt.getTime() < to.getTime())) return false;
            if (viewer !== null && !visibleToSelf(ids(r), viewer, s, now)) return false;
            return !req.state || effectiveState(r.state as SwapState, s, now) === req.state;
          });
          if (viewer !== null) {
            // Open offers: only those this person could take (free that day, not already on it).
            const open = passed.filter((r) => isOpenOffer(ids(r)) && r.fromStaffId !== viewer);
            if (open.length) {
              const tz = await academyTimeZone();
              const mine = new Set(
                (
                  await em.find(AssignmentRow, {
                    shiftId: { $in: open.map((r) => r.shiftId as string) as never[] },
                    staffId: viewer as never,
                    status: { $ne: "released" },
                  })
                ).map((m) => m.shiftId as string),
              );
              const takeable = new Set<string>();
              for (const r of open) {
                const s = shifts.get(r.shiftId as string);
                if (!s || s.status === "cancelled" || mine.has(s.id as string)) continue;
                try {
                  await assertCanWork(em, viewer, span(s), { timeZone: tz });
                  takeable.add(r.id as string);
                } catch (e) {
                  if (!(e instanceof APIError && isTakerRefusal(errorCodeOf(e.details)))) throw e;
                }
              }
              const openIds = new Set(open.map((r) => r.id as string));
              passed = passed.filter(
                (r) => !openIds.has(r.id as string) || takeable.has(r.id as string),
              );
            }
          }

          // Fill the page; a cursor always names the last row examined, so nothing is skipped
          // or repeated, and an empty page with a cursor only happens while rows remain.
          const need = limit - items.length;
          const taken = passed.slice(0, need);
          for (const r of taken)
            items.push(present(r, shifts.get(r.shiftId as string), now, viewer));
          if (passed.length > need) {
            nextCursor = cursorOf(keyOf(taken[taken.length - 1]!));
            break;
          }
          if (!more || !last) break;
          after = keyOf(last);
          if (items.length >= limit || round + 1 >= MAX_ROUNDS) {
            nextCursor = cursorOf(after);
            break;
          }
        }
        return { items, nextCursor };
      });
    }),
);

// --- decisions ------------------------------------------------------------------------------------

interface DecideRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The state the caller last saw; a different stored state answers `aborted`. */
  expectedState?: string | null;
}

interface DecisionRequest extends DecideRequest {
  /** A manager's words on the decision (not audited). */
  decisionNote?: string | null;
}

type Done =
  | { closed: true }
  | {
      closed: false;
      swap: SwapWire;
      changed: boolean;
      action: string;
      changes: AuditInput["changes"];
    };

const swapOp = (verb: string, id: string) => `swap-${verb}:${id}`;

export const acceptSwap = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/swaps/:id/accept",
  },
  async (req: DecideRequest): Promise<SwapWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      const { needApproval } = await workforceSettings(a.tenantID);
      const { timeZone, venues } = await readAcademy();
      // With no approval step the accept makes the move: both people must be staff now.
      if (!needApproval) await assertStaff([(await peekPeople(a, req.id)).fromStaffId, staffId]);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: swapOp("accept", req.id),
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em): Promise<Done> => {
            const { row, shift } = await loadDecision(
              em,
              req.id,
              expected,
              responderCheck(staffId, "you can't accept your own request"),
            );
            // Taking a shift is a write on its venue (ACA-2649): the taker is staff there.
            assertVenueWrite(a, "workforce.self", venues, String(shift.venueId), swapNotFound);
            const t = transition(row.state, "accept", needApproval);
            if (!t.ok) refuse(t.refusal);
            if (expireIfStarted(row, shift, now)) {
              await em.flush();
              return { closed: true };
            }
            if (shift.status === "cancelled")
              throw coded.failedPrecondition(
                "workforce_shift_cancelled",
                "that shift was cancelled",
              );
            const before = row.state;
            let superseded = 0;
            if (t.completes) {
              // No manager: the rota records no one as having assigned it.
              superseded = await completeMove(em, a, null, row, shift, staffId, timeZone, now);
            } else {
              const live = await liveAssignmentsOf(em, row.shiftId as string);
              if (live.some((l) => l.staffId === staffId))
                throw coded.failedPrecondition(
                  "workforce_shift_already_assigned",
                  "you are already on that shift",
                );
              await assertCanWork(em, staffId, span(shift), {
                timeZone,
                ignoreShiftIds: exchangedShiftIds(ids(row)),
              });
            }
            row.respondedBy = staffId as never;
            row.respondedAt = now;
            // An open offer now has its taker.
            if (row.toStaffId === null || row.toStaffId === undefined)
              row.toStaffId = staffId as never;
            row.state = t.state;
            row.updatedAt = now;
            await em.flush();
            return {
              closed: false,
              swap: present(row, shift, now, staffId),
              changed: true,
              // A completed move is audited as `approved` (the auto path: no manager involved).
              action: t.completes ? "workforce_swap.approved" : "workforce_swap.accepted",
              changes: [
                change("state", before, t.state),
                change("staffId", null, staffId),
                ...(t.completes ? [change("autoApproved", false, true)] : []),
                ...(superseded ? [change("otherRequestsCancelled", 0, superseded)] : []),
              ],
            };
          });
          if (out.closed) throw expiredError();
          await audit(a, out.action, out.swap.id, out.changes, req.idempotencyKey);
          return out.swap;
        },
      );
    }),
);

export const declineSwap = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/swaps/:id/decline",
  },
  async (req: DecideRequest): Promise<SwapWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: swapOp("decline", req.id),
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em): Promise<Done> => {
            const { row, shift } = await loadDecision(
              em,
              req.id,
              expected,
              responderCheck(staffId, "you can't decline your own request: cancel it"),
            );
            // An open offer has no taker to decline it: one person passing on it must not close it
            // for everyone, so it stays as it is (the asker cancels it).
            if (isOpenOffer(ids(row)))
              return {
                closed: false,
                swap: present(row, shift, now, staffId),
                changed: false,
                action: "",
                changes: [],
              };
            const t = transition(row.state, "decline", true);
            if (!t.ok) refuse(t.refusal);
            if (expireIfStarted(row, shift, now)) {
              await em.flush();
              return { closed: true };
            }
            const before = row.state;
            row.respondedBy = staffId as never;
            row.respondedAt = now;
            row.state = t.state;
            row.updatedAt = now;
            await em.flush();
            return {
              closed: false,
              swap: present(row, shift, now, staffId),
              changed: true,
              action: "workforce_swap.declined",
              changes: [change("state", before, t.state)],
            };
          });
          if (out.closed) throw expiredError();
          if (out.changed) await audit(a, out.action, out.swap.id, out.changes, req.idempotencyKey);
          return out.swap;
        },
      );
    }),
);

export const cancelSwap = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/swaps/:id/cancel",
  },
  async (req: DecideRequest): Promise<SwapWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: swapOp("cancel", req.id),
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            // Only the asker withdraws; the asked person sees it but can't (they decline).
            const { row, shift } = await loadDecision(em, req.id, expected, (r) => {
              if (r.fromStaffId === staffId) return;
              if (r.toStaffId === staffId)
                throw coded.permissionDenied(
                  "workforce_swap_not_yours",
                  "only the person who asked can cancel it",
                );
              throw swapNotFound();
            });
            const t = transition(row.state, "cancel", true);
            if (!t.ok) refuse(t.refusal);
            const before = row.state;
            row.state = t.state;
            row.updatedAt = now;
            await em.flush();
            return { swap: present(row, shift, now, staffId), before };
          });
          await audit(
            a,
            "workforce_swap.cancelled",
            out.swap.id,
            [change("state", out.before, out.swap.state)],
            req.idempotencyKey,
          );
          return out.swap;
        },
      );
    }),
);

export const approveSwap = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/swaps/:id/approve",
  },
  async (req: DecisionRequest): Promise<SwapWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      const decisionNote = cleanNote(req.decisionNote, "decisionNote");
      const { timeZone, venues } = await readAcademy();
      // On the request's venues (ACA-2649): a request outside the caller's grant is not found,
      // before anything is said about its people.
      const people = await peekPeople(a, req.id);
      for (const v of people.venues)
        assertVenueWrite(a, "workforce.manage", venues, v, swapNotFound);
      // Both people must hold a staff role now (a taker who left can't be given the shift).
      await assertStaff([people.fromStaffId, people.toStaffId]);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: swapOp("approve", req.id),
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const { row, shift, shifts } = await loadDecision(em, req.id, expected, (r) => {
              if (managerIsParty(ids(r), a.userID)) throw managerPartyError();
            });
            for (const s of shifts)
              assertVenueWrite(a, "workforce.manage", venues, String(s.venueId), swapNotFound);
            const t = transition(row.state, "approve", true);
            if (!t.ok) refuse(t.refusal);
            if (expireIfStarted(row, shift, now)) {
              await em.flush();
              return { closed: true as const };
            }
            const takerId = (row.toStaffId as string | null) ?? null;
            if (!takerId)
              throw coded.failedPrecondition(
                "workforce_swap_not_allowed",
                "nobody has accepted it yet",
              );
            const before = row.state;
            const superseded = await completeMove(
              em,
              a,
              a.userID,
              row,
              shift,
              takerId,
              timeZone,
              now,
            );
            row.state = t.state;
            row.decidedBy = a.userID as never;
            row.decidedAt = now;
            row.decisionNote = decisionNote;
            row.updatedAt = now;
            await em.flush();
            return {
              closed: false as const,
              swap: present(row, shift, now, null),
              before,
              superseded,
            };
          });
          if (out.closed) throw expiredError();
          await audit(
            a,
            "workforce_swap.approved",
            out.swap.id,
            [
              change("state", out.before, "approved"),
              change("autoApproved", null, false),
              ...(out.superseded ? [change("otherRequestsCancelled", 0, out.superseded)] : []),
            ],
            req.idempotencyKey,
          );
          return out.swap;
        },
      );
    }),
);

export const rejectSwap = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/swaps/:id/reject",
  },
  async (req: DecisionRequest): Promise<SwapWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      const decisionNote = cleanNote(req.decisionNote, "decisionNote");
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: swapOp("reject", req.id),
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const { row, shift, shifts } = await loadDecision(em, req.id, expected, (r) => {
              if (managerIsParty(ids(r), a.userID)) throw managerPartyError();
            });
            // On the request's venues (ACA-2649): outside the caller's grant it is not found.
            for (const s of shifts)
              assertVenueWrite(a, "workforce.manage", venues, String(s.venueId), swapNotFound);
            const t = transition(row.state, "reject", true);
            if (!t.ok) refuse(t.refusal);
            const before = row.state;
            row.state = t.state;
            row.decidedBy = a.userID as never;
            row.decidedAt = now;
            row.decisionNote = decisionNote;
            row.updatedAt = now;
            await em.flush();
            return { swap: present(row, shift, now, null), before };
          });
          await audit(
            a,
            "workforce_swap.rejected",
            out.swap.id,
            [change("state", out.before, out.swap.state)],
            req.idempotencyKey,
          );
          return out.swap;
        },
      );
    }),
);
