import { encodeCursor, newPublicId, withTenant } from "@academorix/db";
import { parseIsoDateTime } from "@academorix/domain";
import { api, type Header, type Query } from "encore.dev/api";
import { iam } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import {
  assertModuleOn,
  assertStaffWrite,
  assertVenueWrite,
  auditScopePath,
  checkId,
  inReach,
  limitOf,
  loadVenueReach,
  managerCaller,
  pageOf,
  readCursor,
  readerCaller,
  selfCaller,
  type Caller,
  type Page,
} from "../functions/authz.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AssignmentRow,
  ClockEventRow,
  ShiftRow,
  type ShiftEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { clockProofOf, spendProof, type SpentProof } from "../functions/presence";
import type { ClockKind, GeoPoint } from "../functions/rules.function";
import { CLOCK_KINDS } from "../functions/rules.function";
import {
  cleanReason,
  consistencyFlags,
  decidePhoneClock,
  manualTimeVerdict,
  orderFlags,
  phoneTimeVerdict,
  pickShift,
  type ClockShift,
  type ClockTimes,
} from "../functions/rules-clock.function";
import { clockProofRule, purposeOfClock, type ProofUseVerdict } from "../functions/rules-presence";
import { workforceSettings } from "../listeners/settings-read.listener";
import { readAcademy, venuePin } from "../functions/venues.function";
import { clockEventWire, type ClockEventWire } from "../services/wire.service";

/*
 * W6: clock in and out. Tenant and caller come from AuthData only; every endpoint refuses while
 * the `workforce` module is off (`workforce_module_off`). Writes take an Idempotency-Key and are
 * authorised before `idempotent()`. The log is append-only: there is no update or delete.
 *
 *   POST /workforce/clock          the caller's own phone: kind, shiftId?, lat?, lng?, accuracyM?,
 *                                  phoneSeenAt? (self; the staff member is the caller)
 *   POST /workforce/clock/manual   a manager enters an event for someone: staffId, kind, at, shiftId?,
 *                                  reason (10 to 500 characters), method manager, flag manual (manage)
 *   GET  /workforce/clock          the log, newest first: staffId (view only), from, to,
 *                                  exceptions=true (events with flags), cursor, limit (view all; self own)
 *
 * Position: lat / lng / accuracyM are read from the request, turned into `atVenue` (yes / no / null)
 * and a whole-metre distance by `rules-clock.ts`, and dropped. They are not stored, audited,
 * logged or kept in the idempotency record; no trail, no biometrics. The rules (flags, the place
 * verdict, the refusal away from the venue) live in `rules-clock.ts`.
 *
 * Missing location (setting `workforce.clock.missingLocation`): "flag" (default) records a phone event
 * with no reading and the flag `weak_location`; "refuse" answers `workforce_location_required`
 * before anything is written. An imprecise reading or a venue with no pin is never refused.
 *
 * Writes check the record's own node (ACA-2649): a manual entry that names a shift needs
 * `workforce.manage` on that shift's venue (else `workforce_shift_not_found`), one with no shift on
 * the staff member's branch (else `workforce_staff_not_found`), whatever the setting says.
 * Venue reach (setting `workforce.rota.branchManagersSeeAll`, `authz.ts` header): with it off,
 * the log for `workforce.view` holders shows only events of shifts at venues they reach, plus their
 * own events; an event with no shift is seen by callers with an academy-wide reach only.
 *
 * `at` is always the server's time for a phone event; `phoneSeenAt` keeps the phone's own time and
 * an event older than two minutes is `recordedOffline` with the flag `offline`.
 *
 * Presence proof (ACA-1975, `api-presence.ts`): a phone event may carry `proofId`, the caller's own fresh "yes" from their bound
 * phone for this kind (`in` -> clock_in, `out` -> clock_out). It is spent in the same transaction as the event, and the event's
 * `proof` keeps `{ v: 1, proofId, deviceId, verified, at }`. A proof that is not usable answers `workforce_presence_proof_invalid`
 * and writes nothing. Setting `workforce.clock.presenceProof`: `optional` (default) records a phone event without one as before;
 * `require` refuses it with `workforce_presence_proof_required` (so an offline clock-in is refused: a challenge needs the server).
 * A manager's manual entry is the fallback and never carries a proof.
 */

const PROOF_REFUSALS: Record<Exclude<ProofUseVerdict, "ok">, string> = {
  not_found: "that presence check was not found",
  used: "that presence check was already used; check again",
  wrong_purpose: "that presence check was for something else; check again",
  stale: "that presence check is more than five minutes old; check again",
  not_verified: "your phone did not confirm it was you; check again or ask a manager",
  manual_not_accepted:
    "a manager's entry can't be used to clock in; ask a manager to enter the event",
};

const KINDS: ReadonlySet<string> = new Set(CLOCK_KINDS);
const SCAN_BATCH = 200;
const SCAN_ROUNDS = 20;

const invalid = (message: string) => coded.invalidArgument("workforce_invalid_argument", message);

function kindOf(v: unknown): ClockKind {
  if (typeof v !== "string" || !KINDS.has(v)) throw invalid("kind is in or out");
  return v as ClockKind;
}

function finiteIn(v: unknown, min: number, max: number, field: string): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
    throw invalid(`${field} must be a number from ${min} to ${max}`);
  return v;
}

/** The phone's reading: both coordinates or neither. Used once, never stored. */
function readPoint(
  lat: unknown,
  lng: unknown,
  accuracyM: unknown,
): { point: GeoPoint | null; accuracyM: number | null } {
  const la = finiteIn(lat, -90, 90, "lat");
  const lo = finiteIn(lng, -180, 180, "lng");
  const acc = finiteIn(accuracyM, 0, 1_000_000, "accuracyM");
  if ((la === null) !== (lo === null)) throw invalid("send lat and lng together");
  return { point: la !== null && lo !== null ? { lat: la, lng: lo } : null, accuracyM: acc };
}

function shiftSpan(s: ShiftEntity): ClockShift {
  return {
    id: s.id as string,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    offSite: s.offSite,
    remoteAllowed: s.remoteAllowed,
  };
}

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** A live (not released) assignment of the staff member on `shiftId`, and that shift if it isn't cancelled. */
async function ownLiveShift(em: Em, staffId: string, shiftId: string): Promise<ShiftEntity | null> {
  const mine = await em.count(AssignmentRow, {
    shiftId: shiftId as never,
    staffId: staffId as never,
    status: { $ne: "released" },
  });
  if (mine === 0) return null;
  return em.findOne(ShiftRow, { id: shiftId as never });
}

/** The person's latest event at or before `at` (the one this event follows). */
async function lastEventBefore(em: Em, staffId: string, at: Date) {
  return em.findOne(
    ClockEventRow,
    { staffId: staffId as never, at: { $lte: at } },
    { orderBy: [{ at: "desc" }, { id: "desc" }] },
  );
}

// --- clock in / out from the person's phone ------------------------------------------------------

interface ClockRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** in | out */
  kind: string;
  /** The shift (`wsh_…`) being clocked; default: the caller's one live shift around now. */
  shiftId?: string;
  /** The phone's reading at the moment. Reduced to at venue yes / no + a distance; never kept. */
  lat?: number;
  lng?: number;
  /** The reading's accuracy radius in metres; wider than the place radius counts as unknown. */
  accuracyM?: number;
  /** When the phone saw the moment (ISO): older than two minutes marks the event offline. */
  phoneSeenAt?: string;
  /** The caller's presence proof (`wpp_…`, from POST /workforce/presence/proof) for this kind; spent by this event. */
  proofId?: string;
}

export const clock = api(
  // sensitive: the body carries the phone's coordinates, which must never reach a trace (they are not stored)
  { expose: true, auth: true, method: "POST", path: "/workforce/clock", sensitive: true },
  async (req: ClockRequest): Promise<ClockEventWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      const kind = kindOf(req.kind);
      const shiftId = req.shiftId ? checkId("workforceShift", req.shiftId) : null;
      const { point, accuracyM } = readPoint(req.lat, req.lng, req.accuracyM);
      const proofId = req.proofId ? checkId("workforcePresenceProof", req.proofId) : null;
      const phoneSeenAt =
        req.phoneSeenAt === undefined || req.phoneSeenAt === null
          ? null
          : new Date(parseIsoDateTime(req.phoneSeenAt, "phoneSeenAt"));
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "clock", key: req.idempotencyKey },
        async () => {
          const now = new Date();
          const time = phoneTimeVerdict(phoneSeenAt, now);
          if (!time.ok)
            throw coded.invalidArgument(
              "workforce_clock_time_invalid",
              time.why === "future"
                ? "the phone's time is ahead of the server's"
                : "the phone's time is more than 7 days old",
            );
          const s = await workforceSettings(a.tenantID);
          if (clockProofRule(s.presenceProof, proofId !== null) === "required")
            throw coded.failedPrecondition(
              "workforce_presence_proof_required",
              "this academy needs your phone to confirm it's you before you clock in or out",
            );
          const times: ClockTimes = {
            graceMinutes: s.graceMinutes,
            earlyMinutes: s.earlyMinutes,
            placeRadiusMeters: s.placeRadiusMeters,
          };
          // An offline event belongs to the moment the phone saw, not to when the signal came back.
          const moment = time.recordedOffline && phoneSeenAt ? phoneSeenAt : now;

          // Read: the shift this event is for, and what the person did last.
          const ctx = await withTenant(await getOrm(), a, async (em) => {
            const last = await lastEventBefore(em, staffId, now);
            let shift: ShiftEntity | null = null;
            if (shiftId) {
              shift = await ownLiveShift(em, staffId, shiftId);
              if (!shift)
                throw coded.failedPrecondition(
                  "workforce_assignment_not_yours",
                  "that shift is not one of yours",
                );
              if (shift.status === "cancelled")
                throw coded.failedPrecondition(
                  "workforce_shift_cancelled",
                  "that shift was cancelled",
                );
            } else {
              // A clock-out closes the shift of the open clock-in, whatever the hour.
              if (kind === "out" && last?.kind === "in" && last.shiftId) {
                const open = await ownLiveShift(em, staffId, last.shiftId as string);
                if (open && open.status !== "cancelled") shift = open;
              }
              if (!shift) {
                const mine = await em.find(AssignmentRow, {
                  staffId: staffId as never,
                  status: { $ne: "released" },
                });
                if (mine.length > 0) {
                  const near = await em.find(ShiftRow, {
                    id: { $in: mine.map((m) => m.shiftId as string) as never[] },
                    status: { $ne: "cancelled" },
                    startsAt: { $lte: new Date(moment.getTime() + times.earlyMinutes * 60_000) },
                    endsAt: { $gte: new Date(moment.getTime() - times.graceMinutes * 60_000) },
                  });
                  const picked = pickShift(
                    near.map(shiftSpan),
                    moment,
                    times,
                    last?.kind === "in" ? ((last.shiftId as string | null) ?? null) : null,
                  );
                  shift = near.find((n) => (n.id as string) === picked?.id) ?? null;
                }
              }
            }
            return {
              lastKind: (last?.kind as ClockKind | undefined) ?? null,
              shift: shift ? shiftSpan(shift) : null,
              venueId: shift ? (shift.venueId as string) : null,
            };
          });

          // A scheduling outage must not stop a clock-in: with no pin the place is unknown and flagged.
          const pin = ctx.venueId
            ? await venuePin(ctx.venueId).then(
                (v) => v.pin,
                () => null,
              )
            : null;
          const d = decidePhoneClock({
            kind,
            now,
            phoneSeenAt,
            point,
            accuracyM,
            pin,
            shift: ctx.shift,
            lastKind: ctx.lastKind,
            times,
            missingLocation: s.missingLocation,
          });
          if (d.refused === "location_required")
            throw coded.failedPrecondition(
              "workforce_location_required",
              "turn location on to clock in: this academy doesn't accept a clock-in without it",
            );
          if (d.refused)
            throw coded.failedPrecondition(
              "workforce_not_at_venue",
              d.distanceM === null
                ? "you are not at the venue"
                : `you are about ${d.distanceM} m from the venue`,
            );

          const out = await withTenant(await getOrm(), a, async (em) => {
            const eventId = newPublicId("workforceClockEvent");
            // The proof is spent in this transaction: the event and the spend commit together or not at all.
            let spent: SpentProof | null = null;
            if (proofId) {
              const r = await spendProof(em, {
                proofId,
                callerId: staffId,
                purpose: purposeOfClock(kind),
                subject: null,
                ref: eventId,
                now,
                acceptManual: false,
              });
              if (r.verdict !== "ok")
                throw coded.failedPrecondition(
                  "workforce_presence_proof_invalid",
                  PROOF_REFUSALS[r.verdict],
                );
              spent = r.proof;
            }
            const row = em.create(ClockEventRow, {
              id: eventId as never,
              tenantId: a.tenantID as never,
              staffId: staffId as never,
              shiftId: (ctx.shift?.id ?? null) as never,
              kind,
              method: "own_phone",
              at: now,
              phoneSeenAt,
              recordedOffline: d.recordedOffline,
              atVenue: d.atVenue,
              distanceM: d.distanceM,
              flags: d.flags,
              reason: null,
              enteredBy: null,
              proof: spent ? { ...clockProofOf(spent) } : {},
              createdAt: now,
            });
            await em.flush();
            return clockEventWire(row);
          });
          await auditClock(a, out, req.idempotencyKey);
          return out;
        },
      );
    }),
);

/** Ids, kind, method, flags and at-venue only: never a coordinate, a distance or an accuracy. */
async function auditClock(
  a: Caller,
  e: ClockEventWire,
  idempotencyKey: string,
  reason?: string | null,
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action: "workforce_clock.recorded",
    scopePath: auditScopePath(a),
    target: { type: "workforce_clock", id: e.id },
    changes: [
      { field: "staffId", after: e.staffId, class: "internal" },
      { field: "shiftId", after: e.shiftId, class: "internal" },
      { field: "kind", after: e.kind, class: "internal" },
      { field: "method", after: e.method, class: "internal" },
      { field: "flags", after: e.flags, class: "internal" },
      { field: "atVenue", after: e.atVenue, class: "internal" },
      ...(e.proof
        ? [{ field: "proofId", after: e.proof.proofId, class: "internal" as const }]
        : []),
    ],
    reason: reason ?? null,
    idempotencyKey,
  });
}

// --- a manager's entry -----------------------------------------------------------------------------

interface ManualClockRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The staff member (`usr_…`) the event is for. */
  staffId: string;
  /** in | out */
  kind: string;
  /** When it happened (ISO): not in the future, not older than 31 days. */
  at: string;
  shiftId?: string;
  /** Why (10 to 500 characters); kept with the event and in the audit. */
  reason: string;
}

export const clockManual = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/clock/manual" },
  async (req: ManualClockRequest): Promise<ClockEventWire> =>
    guard(async () => {
      const a = managerCaller(true);
      await assertModuleOn(a);
      const staffId = checkId("user", req.staffId);
      const kind = kindOf(req.kind);
      const shiftId = req.shiftId ? checkId("workforceShift", req.shiftId) : null;
      const r = cleanReason(req.reason);
      if (!r.ok)
        throw coded.invalidArgument(
          r.why === "required" ? "workforce_reason_required" : "workforce_note_too_long",
          r.why === "required"
            ? "a reason of 10 to 500 characters is required"
            : "the reason is at most 500 characters",
        );
      const at = new Date(parseIsoDateTime(req.at, "at"));
      const now = new Date();
      const when = manualTimeVerdict(at, now);
      if (when !== "ok")
        throw coded.invalidArgument(
          "workforce_clock_time_invalid",
          when === "future"
            ? "an entry can't be in the future"
            : "an entry can't be more than 31 days old",
        );
      // A manager never enters an event for themselves: someone else has to.
      if (staffId === a.userID)
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "you can't enter a clock event for yourself; ask another manager",
        );
      const staffNotFound = () =>
        coded.notFound("workforce_staff_not_found", "staff member not found");
      if (!(await iam.activeStaff({ userIds: [staffId] })).userIds.includes(staffId))
        throw staffNotFound();
      // The record's own node (ACA-2649): an entry on a shift is the shift venue's; one with no
      // shift is the staff member's, whose branch the caller must manage.
      if (!shiftId) await assertStaffWrite(a, "workforce.manage", staffId, staffNotFound);
      const { venues } = await readAcademy();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "clockManual",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            if (shiftId) {
              const shift = await em.findOne(ShiftRow, { id: shiftId as never });
              if (!shift) throw coded.notFound("workforce_shift_not_found", "shift not found");
              assertVenueWrite(a, "workforce.manage", venues, String(shift.venueId), () =>
                coded.notFound("workforce_shift_not_found", "shift not found"),
              );
            }
            const last = await lastEventBefore(em, staffId, at);
            const row = em.create(ClockEventRow, {
              id: newPublicId("workforceClockEvent") as never,
              tenantId: a.tenantID as never,
              staffId: staffId as never,
              shiftId: shiftId as never,
              kind,
              method: "manager",
              at,
              phoneSeenAt: null,
              recordedOffline: false,
              atVenue: null,
              distanceM: null,
              flags: orderFlags([
                "manual",
                ...consistencyFlags(kind, (last?.kind as ClockKind | undefined) ?? null),
              ]),
              reason: r.reason,
              enteredBy: a.userID as never,
              proof: {},
              createdAt: now,
            });
            await em.flush();
            return clockEventWire(row);
          });
          await auditClock(a, out, req.idempotencyKey, r.reason);
          return out;
        },
      );
    }),
);

// --- the log -----------------------------------------------------------------------------------------

interface ListClockRequest {
  /** One staff member (`usr_…`); only for `workforce.view` holders. */
  staffId?: Query<string>;
  /** Events at or after this instant (ISO). */
  from?: Query<string>;
  /** Events before this instant (ISO). */
  to?: Query<string>;
  /** true: only events that carry flags. */
  exceptions?: Query<boolean>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listClock = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/clock" },
  async (req: ListClockRequest): Promise<Page<ClockEventWire>> =>
    guard(async () => {
      const { a, staffId: self, all } = readerCaller();
      await assertModuleOn(a);
      if (req.staffId) checkId("user", req.staffId);
      if (!all && req.staffId && req.staffId !== self)
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "missing permission workforce.view",
        );
      const staff = all ? (req.staffId ?? null) : self;
      const from = req.from ? new Date(parseIsoDateTime(req.from, "from")) : null;
      const to = req.to ? new Date(parseIsoDateTime(req.to, "to")) : null;
      const exceptions = req.exceptions === true;
      const cursor = readCursor(req.cursor, "workforceClockEvent");
      const limit = limitOf(req.limit);
      // Viewers with a narrowed reach see events of shifts at their venues (and their own events).
      const reach = all ? await loadVenueReach(a, ["workforce.view", "workforce.manage"]) : null;
      const scan = exceptions || reach !== null;
      return withTenant(await getOrm(), a, async (em) => {
        const matched: ClockEventWire[] = [];
        const keys = new Map<string, { at: Date; id: string }>();
        let after = cursor;
        let exhausted = false;
        // Flags aren't filterable in the query, so an exceptions read scans in batches (newest first)
        // until a page of flagged events is found; the cursor always follows the last row scanned.
        // A narrowed venue reach is filtered the same way (the venue is on the shift, not the event).
        const size = scan ? SCAN_BATCH : limit + 1;
        for (let round = 0; round < (scan ? SCAN_ROUNDS : 1); round++) {
          const and: Record<string, unknown>[] = [];
          if (staff) and.push({ staffId: staff });
          if (from) and.push({ at: { $gte: from } });
          if (to) and.push({ at: { $lt: to } });
          if (after)
            and.push({
              $or: [{ at: { $lt: after.at } }, { at: after.at, id: { $lt: after.id } }],
            });
          const batch = await em.find(ClockEventRow, (and.length ? { $and: and } : {}) as never, {
            orderBy: [{ at: "desc" }, { id: "desc" }],
            limit: size,
          });
          let venueOf = new Map<string, string>();
          if (reach !== null) {
            const shiftIds = [
              ...new Set(batch.flatMap((r) => (r.shiftId ? [r.shiftId as string] : []))),
            ];
            if (shiftIds.length)
              venueOf = new Map(
                (await em.find(ShiftRow, { id: { $in: shiftIds as never[] } })).map((s) => [
                  s.id as string,
                  s.venueId as string,
                ]),
              );
          }
          for (const r of batch) {
            if (exceptions && r.flags.length === 0) continue;
            if (
              reach !== null &&
              (r.staffId as string) !== self &&
              !inReach(reach, r.shiftId ? (venueOf.get(r.shiftId as string) ?? null) : null)
            )
              continue;
            const w = clockEventWire(r);
            matched.push(w);
            keys.set(w.id, { at: r.at, id: w.id });
          }
          const last = batch[batch.length - 1];
          if (last) after = { at: last.at, id: last.id as string };
          if (batch.length < size) {
            exhausted = true;
            break;
          }
          if (matched.length > limit) break;
        }
        const page = pageOf(matched, limit, (w) => keys.get(w.id)!);
        let nextCursor = page.nextCursor;
        // The scan stopped early with nothing more matched: carry on from where it got to.
        if (!nextCursor && !exhausted && matched.length <= limit && after)
          nextCursor = encodeCursor({ k: after.at.toISOString(), id: after.id });
        return { items: page.rows, nextCursor };
      });
    }),
);
