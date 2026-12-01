import { newPublicId, withTenant } from "@academorix/db";
import { parseIsoDateTime } from "@academorix/domain";
import { UniqueConstraintViolationException, type FilterQuery } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { iam, identity } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import {
  assertHandoverOn,
  assertModuleOn,
  auditScopePath,
  checkId,
  limitOf,
  loadVenueReach,
  pageOf,
  readCursor,
  readerCaller,
  selfCaller,
  type Caller,
  type Page,
} from "./authz.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AssignmentRow,
  ClockEventRow,
  HandoverRow,
  ShiftRow,
  type HandoverEntity,
  type ShiftEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import {
  HANDOVER_CLOSES_AFTER_H,
  HANDOVER_NOTE_MAX,
  NEXT_SHIFT_LOOKAHEAD_H,
  cleanHandoverNote,
  handoverExpiry,
  handoverOpen,
  nextPeople,
  pickHandoverShift,
  readChecks,
  takenOver,
  takeoverFloor,
} from "./rules-handover";
import { readAcademy } from "./venues.function";
import { handoverWire, type HandoverDraftWire, type HandoverWire } from "../services/wire.service";

/*
 * ACA-1507, the shift handover at clock-out (board console-recognition IdeaShiftHandover /
 * IdeaShiftHandoverPhone, StaffClockDay). Behind the `workforce` module AND the capability flag
 * `workforce.handover` (off everywhere): every endpoint refuses with `workforce_module_off`, then
 * `workforce_handover_off`, before it reads or writes anything. Tenant and caller come from
 * AuthData only; the author is always the caller (`selfCaller`), never a request field.
 *
 *   GET  /workforce/handover-draft      the caller's shift to hand over now (or `shiftId`), who comes
 *                                       next at its venue (the first is the suggestion) (self)
 *   POST /workforce/handovers           hand over: shiftId, toStaffId?, the four checks, note? (self)
 *   GET  /workforce/handovers           box=inbox (to me, and the ones to the next shift I take over;
 *                                       default) | sent (by me) | all (workforce.view or .manage: every
 *                                       handover in the caller's venue reach), from, to, cursor, limit;
 *                                       newest first; never one past its 90 days
 *   POST /workforce/handovers/:id/read  the recipient, or for one to the next shift a person who takes
 *                                       over, marks it read (once; a replay changes nothing)
 *
 * Rules (`rules-handover.ts`): one handover per person per shift; the shift must be the caller's
 * own live assignment, not cancelled, from 30 minutes before it starts to 12 hours after it ends;
 * the recipient is another active staff member of the academy, or nobody: the venue's next shift,
 * that is everyone with a live (not released) assignment on a shift that is not cancelled at the
 * same venue, starting from an hour before the handed-over shift ends until 12 hours after
 * (`takenOver`, the same window as the draft's next people), worked out when it is read and only
 * for a handover sent that way (`to_next_shift`; a recipient's link cleared by their erasure never
 * re-addresses it, so it is then left to its author and `workforce.view` holders);
 * the note is at most 1,000 characters and never names a child's health (`workforce_handover_health_note`:
 * that is an incident report). Who reads a handover: its author, its recipient (or the people who
 * take over, above) and `workforce.view` holders whose venue reach holds its venue; anyone else gets
 * `workforce_handover_not_found`. The first recipient to read it marks it read (`readBy`).
 * Audit: `workforce_handover.sent | read` with ids, the four checks and whether a note was
 * written; never the note's words.
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

const MIN = 60_000;
const HOUR = 60 * MIN;

const notFound = () => coded.notFound("workforce_handover_not_found", "handover not found");
const invalid = (message: string) => coded.invalidArgument("workforce_invalid_argument", message);

/** The academy members' names for these user ids (the identity service's answer; unknown ids are absent). */
async function namesOf(ids: Iterable<string | null>): Promise<Map<string, string>> {
  const userIds = [...new Set([...ids].filter((x): x is string => typeof x === "string"))];
  if (userIds.length === 0) return new Map();
  try {
    const r = await identity.contacts({ userIds });
    return new Map(r.contacts.map((c) => [c.userId, c.name]));
  } catch {
    return new Map();
  }
}

/** Venue names from the schedule; empty when scheduling does not answer (names are a nicety). */
async function venueNames(): Promise<Map<string, string>> {
  try {
    const { venues } = await readAcademy();
    return new Map([...venues.values()].map((v) => [v.id, v.name]));
  } catch {
    return new Map();
  }
}

/** Wires for rows read inside `withTenant`, with names, venue names and shift ends looked up. */
async function present(
  em: Em,
  rows: readonly HandoverEntity[],
  viewer: string,
  taken: ReadonlySet<string> = new Set(),
): Promise<HandoverWire[]> {
  const shiftIds = [...new Set(rows.flatMap((r) => (r.shiftId ? [r.shiftId] : [])))];
  const shifts = shiftIds.length ? await em.find(ShiftRow, { id: { $in: shiftIds } }) : [];
  const shiftEnds = new Map<string, Date>(shifts.map((s) => [s.id, s.endsAt]));
  const [names, venues] = await Promise.all([
    namesOf(rows.flatMap((r) => [r.fromStaffId ?? null, r.toStaffId ?? null])),
    venueNames(),
  ]);
  return rows.map((r) =>
    handoverWire(r, { names, venueNames: venues, shiftEnds, viewer, takenOver: taken }),
  );
}

/**
 * The handovers sent to the venue's next shift (`toNextShift`) that this staff member takes over now
 * (`rules-handover.ts` `takenOver`): ids. `only` narrows the search to one handover.
 */
async function takenOverIds(
  em: Em,
  staffId: string,
  now: Date,
  only?: string,
): Promise<Set<string>> {
  const live = await em.find(AssignmentRow, { staffId, status: { $ne: "released" } });
  if (live.length === 0) return new Set();
  const mine = await em.find(ShiftRow, {
    id: { $in: live.map((x) => x.shiftId) },
    status: { $ne: "cancelled" },
    startsAt: { $gte: takeoverFloor(now) },
  });
  if (mine.length === 0) return new Set();
  const open = await em.find(HandoverRow, {
    ...(only ? { id: only } : {}),
    toNextShift: true,
    toStaffId: null,
    venueId: { $in: [...new Set(mine.map((m) => m.venueId))] },
    expiresAt: { $gt: now },
  });
  const handedIds = [...new Set(open.flatMap((h) => (h.shiftId ? [h.shiftId] : [])))];
  if (handedIds.length === 0) return new Set();
  const handed = await em.find(ShiftRow, { id: { $in: handedIds } });
  const ends = new Map<string, Date>(handed.map((x) => [x.id, x.endsAt]));
  return takenOver(
    open.map((h) => ({
      id: h.id,
      venueId: h.venueId ?? null,
      shiftId: h.shiftId ?? null,
      fromStaffId: h.fromStaffId ?? null,
      toStaffId: h.toStaffId ?? null,
      toNextShift: h.toNextShift,
      shiftEndsAt: h.shiftId ? (ends.get(h.shiftId) ?? null) : null,
    })),
    mine.map((m) => ({ id: m.id, venueId: m.venueId, startsAt: m.startsAt })),
    staffId,
  );
}

/** The caller's live (not released) assignments on shifts that are not cancelled, within `from`..`to`. */
async function ownShifts(em: Em, staffId: string, from: Date, to: Date): Promise<ShiftEntity[]> {
  const mine = await em.find(AssignmentRow, { staffId, status: { $ne: "released" } });
  if (mine.length === 0) return [];
  return em.find(ShiftRow, {
    id: { $in: mine.map((m) => m.shiftId) },
    status: { $ne: "cancelled" },
    endsAt: { $gte: from },
    startsAt: { $lte: to },
  });
}

// --- the draft: which shift, who is next -------------------------------------------------------

interface DraftRequest {
  /** A shift (`wsh_…`) of the caller's to hand over; default: the one open now. */
  shiftId?: Query<string>;
}

export const handoverDraft = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/handover-draft" },
  async (req: DraftRequest): Promise<HandoverDraftWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertHandoverOn(a);
      const wanted = req.shiftId ? checkId("workforceShift", req.shiftId) : null;
      const now = new Date();
      const found = await withTenant(await getOrm(), a, async (em) => {
        const shifts = await ownShifts(
          em,
          staffId,
          new Date(now.getTime() - HANDOVER_CLOSES_AFTER_H * HOUR),
          new Date(now.getTime() + HOUR),
        );
        const done = new Set(
          (
            await em.find(HandoverRow, {
              fromStaffId: staffId,
              shiftId: { $in: shifts.map((s) => s.id) },
            })
          ).flatMap((h) => (h.shiftId ? [h.shiftId] : [])),
        );
        const spans = shifts.map((s) => ({ id: s.id, startsAt: s.startsAt, endsAt: s.endsAt }));
        const picked = wanted
          ? (spans.find((s) => s.id === wanted && !done.has(s.id) && handoverOpen(s, now)) ?? null)
          : pickHandoverShift(spans, now, done);
        const shift = picked ? (shifts.find((s) => s.id === picked.id) ?? null) : null;
        if (!shift) return null;
        // The venue's next shifts: live assignments of other people at the same venue.
        const later = await em.find(ShiftRow, {
          venueId: shift.venueId,
          status: { $ne: "cancelled" },
          id: { $ne: shift.id },
          startsAt: {
            $gte: new Date(shift.endsAt.getTime() - HOUR),
            $lte: new Date(shift.endsAt.getTime() + NEXT_SHIFT_LOOKAHEAD_H * HOUR),
          },
        });
        const onThem = later.length
          ? await em.find(AssignmentRow, {
              shiftId: { $in: later.map((s) => s.id) },
              status: { $ne: "released" },
            })
          : [];
        const startOf = new Map(later.map((s) => [s.id, s.startsAt]));
        const candidates = onThem.flatMap((x) => {
          const startsAt = startOf.get(x.shiftId);
          return x.staffId && startsAt
            ? [{ staffId: x.staffId, shiftId: x.shiftId, startsAt }]
            : [];
        });
        return {
          shift,
          next: nextPeople(
            candidates,
            { id: shift.id, startsAt: shift.startsAt, endsAt: shift.endsAt },
            staffId,
          ),
        };
      });
      if (!found)
        return {
          shift: null,
          nextPeople: [],
          suggestedToStaffId: null,
          noteMax: HANDOVER_NOTE_MAX,
        };
      const [names, venues] = await Promise.all([
        namesOf(found.next.map((n) => n.staffId)),
        venueNames(),
      ]);
      const s = found.shift;
      return {
        shift: {
          id: s.id,
          venueId: s.venueId,
          venueName: venues.get(s.venueId) ?? null,
          role: s.role,
          startsAt: s.startsAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
        },
        nextPeople: found.next.map((n) => ({
          staffId: n.staffId,
          name: names.get(n.staffId) ?? null,
          shiftStartsAt: n.startsAt.toISOString(),
        })),
        suggestedToStaffId: found.next[0]?.staffId ?? null,
        noteMax: HANDOVER_NOTE_MAX,
      };
    }),
);

// --- hand over ---------------------------------------------------------------------------------

interface SendHandoverRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The caller's shift (`wsh_…`) being handed over. */
  shiftId: string;
  /** The next person (`usr_…`); omit or null for whoever runs the venue's next shift. */
  toStaffId?: string | null;
  checks: {
    keysReturned: boolean;
    pickupsDone: boolean;
    issueReported: boolean;
    equipmentBack: boolean;
  };
  /** At most 1,000 characters; never a child's health (an incident report is for that). */
  note?: string | null;
}

export const sendHandover = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/workforce/handovers" },
  async (req: SendHandoverRequest): Promise<HandoverWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertHandoverOn(a);
      const shiftId = checkId("workforceShift", req.shiftId);
      const to =
        req.toStaffId === undefined || req.toStaffId === null
          ? null
          : checkId("user", req.toStaffId);
      const checks = readChecks(req.checks);
      if (!checks) throw invalid("the four checks are each yes or no");
      const n = cleanHandoverNote(req.note);
      if (!n.ok)
        throw n.why === "health"
          ? coded.failedPrecondition(
              "workforce_handover_health_note",
              "keep a child's health out of a handover: report it as an incident instead",
            )
          : n.why === "too_long"
            ? coded.invalidArgument(
                "workforce_handover_note_too_long",
                `a handover note is at most ${HANDOVER_NOTE_MAX} characters`,
              )
            : invalid("the note is text");
      if (to === staffId)
        throw coded.invalidArgument(
          "workforce_handover_recipient_invalid",
          "hand over to someone else, or to the next shift",
        );
      if (to && !(await iam.activeStaff({ userIds: [to] })).userIds.includes(to))
        throw coded.invalidArgument(
          "workforce_handover_recipient_invalid",
          "that person is not on the academy's staff",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendHandover",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const row = await withTenant(await getOrm(), a, async (em) => {
            const mine = await em.count(AssignmentRow, {
              shiftId,
              staffId,
              status: { $ne: "released" },
            });
            const shift = mine > 0 ? await em.findOne(ShiftRow, { id: shiftId }) : null;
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
            if (!handoverOpen(shift, now))
              throw coded.failedPrecondition(
                "workforce_handover_shift_closed",
                "that shift can be handed over from 30 minutes before it starts to 12 hours after it ends",
              );
            if ((await em.count(HandoverRow, { shiftId, fromStaffId: staffId })) > 0)
              throw coded.alreadyExists(
                "workforce_handover_exists",
                "you already handed this shift over",
              );
            const out = await em.findOne(
              ClockEventRow,
              { staffId, shiftId, kind: "out", at: { $lte: now } },
              { orderBy: [{ at: "desc" }, { id: "desc" }] },
            );
            const h = em.create(HandoverRow, {
              id: newPublicId("workforceHandover"),
              tenantId: a.tenantID,
              shiftId,
              venueId: shift.venueId,
              fromStaffId: staffId,
              toStaffId: to,
              // Only a handover sent with no recipient goes to the next shift; an erased
              // recipient's cleared link never turns into one (migration 8).
              toNextShift: to === null,
              clockEventId: out?.id ?? null,
              keysReturned: checks.keysReturned,
              pickupsDone: checks.pickupsDone,
              issueReported: checks.issueReported,
              equipmentBack: checks.equipmentBack,
              note: n.note,
              createdAt: now,
              expiresAt: handoverExpiry(now),
              readAt: null,
              readBy: null,
            });
            try {
              await em.flush();
            } catch (e) {
              // Two hand-overs of the same shift racing: the unique index keeps one.
              if (e instanceof UniqueConstraintViolationException)
                throw coded.alreadyExists(
                  "workforce_handover_exists",
                  "you already handed this shift over",
                );
              throw e;
            }
            return (await present(em, [h], staffId))[0] ?? null;
          });
          if (!row) throw notFound();
          await recordAudit(a, a.tenantID, {
            action: "workforce_handover.sent",
            scopePath: auditScopePath(a),
            target: { type: "workforce_handover", id: row.id },
            changes: [
              { field: "shiftId", after: row.shiftId, class: "internal" },
              { field: "toStaffId", after: row.toStaffId, class: "internal" },
              { field: "keysReturned", after: row.checks.keysReturned, class: "internal" },
              { field: "pickupsDone", after: row.checks.pickupsDone, class: "internal" },
              { field: "issueReported", after: row.checks.issueReported, class: "internal" },
              { field: "equipmentBack", after: row.checks.equipmentBack, class: "internal" },
              { field: "hasNote", after: row.note !== null, class: "internal" },
            ],
            reason: null,
            idempotencyKey: req.idempotencyKey,
          });
          return row;
        },
      );
    }),
);

// --- read the handovers ------------------------------------------------------------------------

const BOXES = new Set(["inbox", "sent", "all"]);

interface ListHandoversRequest {
  /** inbox (to me, default) | sent (by me) | all (workforce.view / .manage) */
  box?: Query<string>;
  /** Handovers written at or after this instant (ISO). */
  from?: Query<string>;
  /** Handovers written before this instant (ISO). */
  to?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

export const listHandovers = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/handovers" },
  async (req: ListHandoversRequest): Promise<Page<HandoverWire>> =>
    guard(async () => {
      const { a, staffId: self, all } = readerCaller();
      await assertModuleOn(a);
      await assertHandoverOn(a);
      const box = req.box ?? "inbox";
      if (!BOXES.has(box)) throw invalid("box is inbox, sent or all");
      if (box === "all" && !all)
        throw coded.permissionDenied(
          "workforce_missing_permission",
          "missing permission workforce.view",
        );
      const from = req.from ? new Date(parseIsoDateTime(req.from, "from")) : null;
      const to = req.to ? new Date(parseIsoDateTime(req.to, "to")) : null;
      const cursor = readCursor(req.cursor, "workforceHandover");
      const limit = limitOf(req.limit);
      const reach =
        box === "all" ? await loadVenueReach(a, ["workforce.view", "workforce.manage"]) : null;
      const now = new Date();
      const and: FilterQuery<HandoverEntity>[] = [{ expiresAt: { $gt: now } }];
      if (box === "sent") and.push({ fromStaffId: self });
      // A narrowed reach sees the handovers of its venues, and the ones the caller wrote or got.
      if (box === "all" && reach !== null)
        and.push({
          $or: [{ venueId: { $in: [...reach] } }, { fromStaffId: self }, { toStaffId: self }],
        });
      if (from) and.push({ createdAt: { $gte: from } });
      if (to) and.push({ createdAt: { $lt: to } });
      if (cursor)
        and.push({
          $or: [
            { createdAt: { $lt: cursor.at } },
            { createdAt: cursor.at, id: { $lt: cursor.id } },
          ],
        });
      return withTenant(await getOrm(), a, async (em) => {
        // The handovers to the next shift that the caller takes over: in the inbox, and theirs to mark read.
        const taken = box === "sent" ? new Set<string>() : await takenOverIds(em, self, now);
        const where: FilterQuery<HandoverEntity>[] =
          box !== "inbox"
            ? and
            : taken.size > 0
              ? [...and, { $or: [{ toStaffId: self }, { id: { $in: [...taken] } }] }]
              : [...and, { toStaffId: self }];
        const rows = await em.find(
          HandoverRow,
          { $and: where },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = pageOf(rows, limit, (r) => ({ at: r.createdAt, id: r.id }));
        return { items: await present(em, page.rows, self, taken), nextCursor: page.nextCursor };
      });
    }),
);

interface ReadHandoverRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

export const readHandover = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/handovers/:id/read",
  },
  async (req: ReadHandoverRequest): Promise<HandoverWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertHandoverOn(a);
      const id = checkId("workforceHandover", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "readHandover",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const { wire, first } = await withTenant(await getOrm(), a, async (em) => {
            // Only the recipient (or, for one to the next shift, a person who takes over) marks it
            // read; anyone else learns nothing about it.
            // A recipient's link cleared by their erasure (no recipient, not to the next shift)
            // leaves it to its author and `workforce.view` holders only.
            const h = await em.findOne(HandoverRow, { id, expiresAt: { $gt: now } });
            const to = h ? (h.toStaffId ?? null) : null;
            const nextShift = h !== null && to === null && h.toNextShift;
            const taken =
              h && nextShift ? await takenOverIds(em, staffId, now, h.id) : new Set<string>();
            if (!h || (nextShift ? !taken.has(h.id) : to !== staffId)) throw notFound();
            const firstRead = !h.readAt;
            if (firstRead) {
              h.readAt = now;
              h.readBy = staffId;
              await em.flush();
            }
            return {
              wire: (await present(em, [h], staffId, taken))[0] ?? null,
              first: firstRead,
            };
          });
          if (!wire) throw notFound();
          if (first) await auditRead(a, wire, req.idempotencyKey);
          return wire;
        },
      );
    }),
);

async function auditRead(a: Caller, h: HandoverWire, idempotencyKey: string): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action: "workforce_handover.read",
    scopePath: auditScopePath(a),
    target: { type: "workforce_handover", id: h.id },
    changes: [{ field: "readAt", after: h.readAt, class: "internal" }],
    reason: null,
    idempotencyKey,
  });
}
