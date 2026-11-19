import { newPublicId, withTenant } from "@academorix/db";
import { errorCodeOf, parseIsoDateTime } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import type { AuditInput } from "../../lib/audit";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import {
  assertModuleOn,
  auditScopePath,
  checkId,
  limitOf,
  managerCaller,
  pageOf,
  readCursor,
  readerCaller,
  selfCaller,
  type Caller,
  type Page,
} from "./authz";
import { idempotencyStore } from "./cache";
import { assertCanWork } from "./eligibility";
import { AssignmentRow, ShiftRow, SwapRow, type ShiftEntity, type SwapEntity } from "./entities";
import { getOrm } from "./orm";
import { cleanNote, SWAP_KINDS, SWAP_STATES, type SwapKind, type SwapState } from "./rules";
import {
  LIVE_STATES,
  checkAsk,
  effectiveState,
  exchangedShiftIds,
  isLive,
  isOpenOffer,
  isTakerRefusal,
  liveConflict,
  movesOf,
  responderRefusal,
  shiftRefusal,
  supersededIds,
  transition,
  visibleToSelf,
  type TransitionRefusal,
} from "./rules-swaps";
import { workforceSettings } from "./settings-read";
import { academyTimeZone, readAcademy } from "./venues";
import { swapWire, type SwapWire } from "./wire";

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
 * request is `approved` and the other live requests on those shifts are cancelled; one audit
 * record, ids and counts only (never the reason or a note). The request row is read under a row
 * lock, so two decisions at once can't both win: the second gets `aborted`. A caller may also
 * send `expectedState`; a different stored state answers `aborted` (reload and look again).
 *
 * Decisions on a shift that has started: the request expires (`workforce_swap_closed`).
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const swapNotFound = () => coded.notFound("workforce_swap_not_found", "request not found");
const shiftNotFound = () => coded.notFound("workforce_shift_not_found", "shift not found");

const SWAP_KIND_SET: ReadonlySet<string> = new Set(SWAP_KINDS);
const SWAP_STATE_SET: ReadonlySet<string> = new Set(SWAP_STATES);

/** Two writes per request is plenty: the shift cap for the from / to list filter. */
const SHIFT_FILTER_CAP = 5000;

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

/** The request as sent: a live one on a shift that has started reads as `expired`. */
function view(row: SwapEntity, shift: ShiftEntity | null | undefined, now: Date): SwapWire {
  return {
    ...swapWire(row),
    state: effectiveState(row.state as SwapState, shift, now),
  };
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

async function loadLocked(em: Em, id: string, expected: string | null): Promise<SwapEntity> {
  const row = await em.findOne(
    SwapRow,
    { id: id as never },
    { lockMode: LockMode.PESSIMISTIC_WRITE },
  );
  if (!row) throw swapNotFound();
  if (expected !== null && row.state !== expected)
    throw coded.aborted("workforce_swap_already_decided", `the request is now ${row.state}`);
  return row;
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
 * Makes the move, inside the caller's transaction (the caller flushes once): the taker is
 * re-checked (`assertCanWork`, the exchanged shifts not counting as overlaps), and for an
 * exchange the asker too; the old assignments are released and the new ones created; the other
 * live requests on those shifts are cancelled. Returns how many.
 */
async function completeMove(
  em: Em,
  a: Caller,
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
  const askerHolds = live.find((l) => l.staffId === askerId);
  if (!askerHolds)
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
      assignedBy: a.userID as never,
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
  { expose: true, auth: true, method: "POST", path: "/workforce/swaps" },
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
      if (
        toStaffId &&
        !(await iam.activeStaff({ userIds: [toStaffId] })).userIds.includes(toStaffId)
      )
        throw coded.notFound("workforce_staff_not_found", "staff member not found");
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
          const out = await withTenant(await getOrm(), a, async (em) => {
            const shift = await em.findOne(ShiftRow, { id: req.shiftId as never });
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
            return view(row, shift, now);
          });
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
  /** asked | accepted | approved | declined | cancelled | rejected | expired (the stored state). */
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
  { expose: true, auth: true, method: "GET", path: "/workforce/swaps" },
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
      return withTenant(await getOrm(), a, async (em) => {
        const and: Record<string, unknown>[] = [];
        if (from || to) {
          const inWindow = await em.find(
            ShiftRow,
            {
              ...(from ? { endsAt: { $gt: from } } : {}),
              ...(to ? { startsAt: { $lt: to } } : {}),
            },
            { limit: SHIFT_FILTER_CAP },
          );
          if (inWindow.length === 0) return { items: [], nextCursor: null };
          and.push({ shiftId: { $in: inWindow.map((s) => s.id as string) } });
        }
        if (!all)
          and.push({
            $or: [
              { fromStaffId: staffId as never },
              { toStaffId: staffId as never },
              {
                kind: "cover",
                toStaffId: null,
                state: "asked",
                fromStaffId: { $ne: staffId as never },
              },
            ],
          });
        if (cursor)
          and.push({
            $or: [
              { createdAt: { $lt: cursor.at } },
              { createdAt: cursor.at, id: { $lt: cursor.id as never } },
            ],
          });
        const rows = await em.find(
          SwapRow,
          {
            ...(req.state ? { state: req.state } : {}),
            ...(req.shiftId ? { shiftId: req.shiftId as never } : {}),
            ...(and.length ? { $and: and } : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id as string }));
        const shifts = new Map<string, ShiftEntity>();
        const shiftIds = [...new Set(page.rows.map((r) => r.shiftId as string))];
        if (shiftIds.length)
          for (const s of await em.find(ShiftRow, { id: { $in: shiftIds as never[] } }))
            shifts.set(s.id as string, s);

        let kept = page.rows;
        if (!all) {
          // Own requests, plus the open offers still ahead of us that this person could take.
          kept = kept.filter((r) =>
            visibleToSelf(ids(r), staffId, shifts.get(r.shiftId as string), now),
          );
          const open = kept.filter((r) => isOpenOffer(ids(r)) && r.fromStaffId !== staffId);
          if (open.length) {
            const tz = await academyTimeZone();
            const mine = new Set(
              (
                await em.find(AssignmentRow, {
                  shiftId: { $in: open.map((r) => r.shiftId as string) as never[] },
                  staffId: staffId as never,
                  status: { $ne: "released" },
                })
              ).map((m) => m.shiftId as string),
            );
            const takeable = new Set<string>();
            for (const r of open) {
              const s = shifts.get(r.shiftId as string);
              if (!s || s.status === "cancelled" || mine.has(s.id as string)) continue;
              try {
                await assertCanWork(em, staffId, span(s), { timeZone: tz });
                takeable.add(r.id as string);
              } catch (e) {
                if (!(e instanceof APIError && isTakerRefusal(errorCodeOf(e.details)))) throw e;
              }
            }
            const openIds = new Set(open.map((r) => r.id as string));
            kept = kept.filter((r) => !openIds.has(r.id as string) || takeable.has(r.id as string));
          }
        }
        let items = kept.map((r) => view(r, shifts.get(r.shiftId as string), now));
        // A live state filter is on what the request reads as now (a started shift is expired).
        if (req.state && isLive(req.state)) items = items.filter((i) => i.state === req.state);
        return { items, nextCursor: page.nextCursor };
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
  { expose: true, auth: true, method: "POST", path: "/workforce/swaps/:id/accept" },
  async (req: DecideRequest): Promise<SwapWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      const { needApproval } = await workforceSettings(a.tenantID);
      const { timeZone } = await readAcademy();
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
            const row = await loadLocked(em, req.id, expected);
            const who = responderRefusal(ids(row), staffId);
            if (who === "asker")
              throw coded.permissionDenied(
                "workforce_swap_not_yours",
                "you can't accept your own request",
              );
            if (who) throw swapNotFound();
            const shift = await em.findOne(ShiftRow, { id: row.shiftId as never });
            if (!shift) throw shiftNotFound();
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
              superseded = await completeMove(em, a, row, shift, staffId, timeZone, now);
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
              swap: view(row, shift, now),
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
  { expose: true, auth: true, method: "POST", path: "/workforce/swaps/:id/decline" },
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
            const row = await loadLocked(em, req.id, expected);
            const who = responderRefusal(ids(row), staffId);
            if (who === "asker")
              throw coded.permissionDenied(
                "workforce_swap_not_yours",
                "you can't decline your own request: cancel it",
              );
            if (who) throw swapNotFound();
            const shift = await em.findOne(ShiftRow, { id: row.shiftId as never });
            if (!shift) throw shiftNotFound();
            // An open offer has no taker to decline it: one person passing on it must not close it
            // for everyone, so it stays as it is (the asker cancels it).
            if (isOpenOffer(ids(row)))
              return {
                closed: false,
                swap: view(row, shift, now),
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
              swap: view(row, shift, now),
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
  { expose: true, auth: true, method: "POST", path: "/workforce/swaps/:id/cancel" },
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
            const row = await loadLocked(em, req.id, expected);
            // Only the asker withdraws; the asked person sees it but can't (they decline).
            if (row.fromStaffId !== staffId) {
              if (row.toStaffId === staffId)
                throw coded.permissionDenied(
                  "workforce_swap_not_yours",
                  "only the person who asked can cancel it",
                );
              throw swapNotFound();
            }
            const t = transition(row.state, "cancel", true);
            if (!t.ok) refuse(t.refusal);
            const before = row.state;
            row.state = t.state;
            row.updatedAt = now;
            await em.flush();
            const shift = await em.findOne(ShiftRow, { id: row.shiftId as never });
            return { swap: swapWire(row), shift, before };
          });
          await audit(
            a,
            "workforce_swap.cancelled",
            out.swap.id,
            [change("state", out.before, out.swap.state)],
            req.idempotencyKey,
          );
          return { ...out.swap, state: effectiveState(out.swap.state, out.shift, now) };
        },
      );
    }),
);

export const approveSwap = api(
  { expose: true, auth: true, method: "POST", path: "/workforce/swaps/:id/approve" },
  async (req: DecisionRequest): Promise<SwapWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      const decisionNote = cleanNote(req.decisionNote, "decisionNote");
      const { timeZone } = await readAcademy();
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
            const row = await loadLocked(em, req.id, expected);
            const shift = await em.findOne(ShiftRow, { id: row.shiftId as never });
            if (!shift) throw shiftNotFound();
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
            const superseded = await completeMove(em, a, row, shift, takerId, timeZone, now);
            row.state = t.state;
            row.decidedBy = a.userID as never;
            row.decidedAt = now;
            row.decisionNote = decisionNote;
            row.updatedAt = now;
            await em.flush();
            return { closed: false as const, swap: view(row, shift, now), before, superseded };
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
  { expose: true, auth: true, method: "POST", path: "/workforce/swaps/:id/reject" },
  async (req: DecisionRequest): Promise<SwapWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      checkId("workforceSwap", req.id);
      const expected = expectedStateOf(req.expectedState);
      const decisionNote = cleanNote(req.decisionNote, "decisionNote");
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
            const row = await loadLocked(em, req.id, expected);
            const t = transition(row.state, "reject", true);
            if (!t.ok) refuse(t.refusal);
            const before = row.state;
            row.state = t.state;
            row.decidedBy = a.userID as never;
            row.decidedAt = now;
            row.decisionNote = decisionNote;
            row.updatedAt = now;
            await em.flush();
            return { swap: swapWire(row), before };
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
