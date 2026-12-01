import { expiredOffers, nextWaitlistOffers, type SessionWaitlistEntry } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { commerce, notifications, people, settings } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { authAs } from "../../lib/synthetic-auth";
import { recordAudit } from "./audit-publish";
import {
  fundingSession,
  fundsBookings,
  liveCount,
  manages,
  mayActFor,
  rosterNames,
} from "./booking-shared";
import { idempotencyStore } from "./cache";
import { EventRow, SessionWaitlistRow, type Event, type SessionWaitlist } from "./entities";
import { callerLinks } from "./model";
import { getOrm } from "./orm";
import { gate } from "./gate";

/*
 * Session waitlists (spec 058 E.39). A full bookable session takes a waitlist:
 *
 *   POST /events/:id/waitlist             join (a guardian for their child, or staff)
 *   GET  /events/:id/waitlist             the line: managers see everyone, families their own
 *   PUT  /session-waitlist/:id/leave      leave the line, or decline an offer
 *
 * When a seat frees (a cancel, a raised seat limit, an offer that lapsed), the first in line gets
 * an offer that holds the seat for `booking.waitlist.offerMinutes` — and, when the academy funds
 * bookings, the family's units too (a commerce funding hold keyed on the booking the offer will
 * become). Booking the session accepts the offer (`bookSession`); an offer nobody takes expires
 * and the seat goes to the next family. A cron sweeps lapsed offers every few minutes.
 *
 * Live offers count against the seat limit, so a family that wasn't waiting can't take the seat
 * from under the one that was offered it.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const OFFER_MINUTES_DEFAULT = 120;

/** Re-review M: may the person who joined the waitlist pay for the child (guardian or self)? */
async function joinerPays(tenantId: string, userId: string, athleteId: string): Promise<boolean> {
  try {
    const f = await people.payerAllowed({ tenantId, userId, athleteId });
    return f.guardian || f.self;
  } catch (e) {
    warn("waitlist payer check unreadable; offer held without a payer", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return false;
  }
}

export interface SessionWaitlistEntryWire {
  id: string;
  eventId: string;
  athleteId: string;
  athleteName: string;
  status: "waiting" | "offered" | "accepted" | "declined" | "expired" | "left";
  /** 1-based place among those still waiting; null once offered or done. */
  position: number | null;
  joinedAt: string;
  offerExpiresAt: string | null;
}

export interface SessionWaitlistWire {
  eventId: string;
  waiting: number;
  entries: SessionWaitlistEntryWire[];
}

/** The academy's offer window (minutes); unreadable settings keep the default. */
async function offerMinutes(tenantId: string): Promise<number> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "booking." });
    const v = entries.find((x) => x.key === "booking.waitlist.offerMinutes")?.value;
    return typeof v === "number" && v >= 5 && v <= 2880 ? v : OFFER_MINUTES_DEFAULT;
  } catch {
    return OFFER_MINUTES_DEFAULT;
  }
}

const domainEntry = (w: SessionWaitlist): SessionWaitlistEntry => ({
  id: w.id,
  athleteId: w.athleteId,
  joinedAt: w.createdAt.toISOString(),
  status: w.status as SessionWaitlistEntry["status"],
  offerExpiresAt: w.offerExpiresAt?.toISOString() ?? null,
});

/** Live offers on a session (offered and not yet lapsed) — they hold seats. */
export async function liveOffers(em: EntityManager, eventId: string, now = new Date()) {
  return em.find(
    SessionWaitlistRow,
    { eventId: eventId as never, status: "offered", offerExpiresAt: { $gt: now } },
    { filters: { scope: false } },
  );
}

const lineOf = (em: EntityManager, eventId: string) =>
  em.find(
    SessionWaitlistRow,
    { eventId: eventId as never, status: { $in: ["waiting", "offered"] } },
    { filters: { scope: false }, orderBy: { createdAt: "asc", id: "asc" } },
  );

function entryWire(
  w: SessionWaitlist,
  line: readonly SessionWaitlist[],
  names: ReadonlyMap<string, string>,
): SessionWaitlistEntryWire {
  const waiting = line.filter((x) => x.status === "waiting");
  const at = waiting.findIndex((x) => x.id === w.id);
  return {
    id: w.id,
    eventId: w.eventId,
    athleteId: w.athleteId,
    athleteName: names.get(w.athleteId) ?? "Unknown",
    status: w.status as SessionWaitlistEntryWire["status"],
    position: at >= 0 ? at + 1 : null,
    joinedAt: w.createdAt.toISOString(),
    offerExpiresAt: w.offerExpiresAt?.toISOString() ?? null,
  };
}

// --- offers ------------------------------------------------------------------------------------

interface Offered {
  entry: SessionWaitlist;
  e: Event;
}

/**
 * Lapse expired offers and offer the free seats to the next in line. Runs after anything that
 * frees a seat and from the sweeper. Each offer is notified once; a funding hold is taken when the
 * academy funds bookings (a failed hold leaves the offer standing — booking will quote again).
 * Answers the offers made.
 */
export async function offerFreeSeats(tenantId: string, eventId: string): Promise<number> {
  const minutes = await offerMinutes(tenantId);
  const funded = await fundsBookings(tenantId).catch(() => false);
  const made = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const e = await em.findOne(
      EventRow,
      { id: eventId as never },
      { lockMode: LockMode.PESSIMISTIC_WRITE, filters: { scope: false } },
    );
    const line = await lineOf(em, eventId);
    if (!e || !line.length) return { offers: [] as Offered[], lapsed: [] as SessionWaitlist[] };
    const now = new Date();
    const lapsedIds = new Set(expiredOffers(line.map(domainEntry), now.toISOString()));
    const lapsed = line.filter((w) => lapsedIds.has(w.id));
    for (const w of lapsed) {
      w.status = "expired";
      w.updatedAt = now;
    }
    // A cancelled, started or no-longer-bookable session offers nothing; its line expires.
    const open = e.status === "scheduled" && e.bookable && e.startsAt.getTime() > now.getTime();
    if (!open) {
      for (const w of line.filter((x) => x.status === "waiting" || x.status === "offered")) {
        w.status = "expired";
        w.updatedAt = now;
      }
      await em.flush();
      return { offers: [], lapsed };
    }
    const booked = await liveCount(em, e.id);
    const free = e.capacity == null ? Number.MAX_SAFE_INTEGER : Math.max(0, e.capacity - booked);
    const next = nextWaitlistOffers({
      entries: line.filter((w) => !lapsedIds.has(w.id)).map(domainEntry),
      freeSeats: free,
      now: now.toISOString(),
      offerMinutes: minutes,
    });
    const offers: Offered[] = [];
    for (const o of next) {
      const w = line.find((x) => x.id === o.id)!;
      w.status = "offered";
      w.offerExpiresAt = new Date(o.offerExpiresAt);
      w.heldBookingId = funded ? (newPublicId("sessionBooking") as never) : null;
      w.updatedAt = now;
      offers.push({ entry: w, e });
    }
    await em.flush();
    return { offers, lapsed };
  });
  // Lapsed offers give their held units back (the sweeper would too, at the same time).
  for (const w of made.lapsed)
    if (w.heldBookingId)
      await commerce
        .releaseFunding(
          { bookingId: w.heldBookingId },
          { authData: authAs({ tenantID: tenantId, userID: w.joinedBy, name: "Waitlist" }) },
        )
        .catch(() => undefined);
  for (const { entry: w, e } of made.offers) {
    const as = { authData: authAs({ tenantID: tenantId, userID: w.joinedBy, name: "Waitlist" }) };
    if (w.heldBookingId)
      await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        fundingSession(em, tenantId, e),
      )
        .then(async (session) =>
          commerce.reserveFunding(
            {
              bookingId: w.heldBookingId!,
              athleteId: w.athleteId,
              // Re-review M: whoever joined pays only when they are the child's guardian or the
              // athlete; a staff member who joined a child holds without a payer (units only),
              // and the family pays when it accepts the offer.
              payerUserId: (await joinerPays(tenantId, w.joinedBy, w.athleteId))
                ? w.joinedBy
                : null,
              session,
              paygAuthorized: w.paygAuthorized,
              holdUntil: w.offerExpiresAt!.toISOString(),
            },
            as,
          ),
        )
        .catch((err: unknown) =>
          warn("waitlist offer made without a funding hold", {
            entry: w.id,
            error: err instanceof Error ? err.message : "unknown",
          }),
        );
    await notifications
      .emitIntents(
        {
          intents: [
            {
              category: "schedule",
              kind: "session_waitlist_offer",
              dedupeKey: `waitlist-offer:${w.id}:${w.offerExpiresAt!.toISOString()}`,
              recipientUserId: w.joinedBy,
              title: `A place is free: ${e.title}`,
              body: "Book it before the offer ends.",
              data: {
                eventId: e.id,
                startsAt: e.startsAt.toISOString(),
                title: e.title,
                offerExpiresAt: w.offerExpiresAt!.toISOString(),
              },
            },
          ],
        },
        as,
      )
      .catch((err: unknown) =>
        warn("waitlist offer notification failed", {
          entry: w.id,
          error: err instanceof Error ? err.message : "unknown",
        }),
      );
  }
  return made.offers.length;
}

// --- join / leave / list -----------------------------------------------------------------------

interface JoinRequest extends Idem {
  id: string;
  athleteId: string;
  /** The family agrees to pay as they go if the offer can't be funded from their sessions. */
  paygAuthorized?: boolean;
}

/** `POST /events/:id/waitlist` — join the line for a full session. */
export const joinSessionWaitlist = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/events/:id/waitlist" },
  async (req: JoinRequest): Promise<SessionWaitlistEntryWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      fromPublicId("athlete", req.athleteId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "joinSessionWaitlist",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const e = await em.findOne(
              EventRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE, filters: { scope: false } },
            );
            if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
            if (!(await mayActFor(em, a, e, req.athleteId)))
              throw coded.permissionDenied(
                "scheduling_you_can_only_add_your_own",
                "you can only add your own children",
              );
            if (!e.bookable || e.status !== "scheduled" || e.startsAt.getTime() <= Date.now())
              throw coded.failedPrecondition(
                "scheduling_this_session_does_not_take_bookings",
                "This session doesn't take bookings",
              );
            const live = await liveCount(em, e.id);
            const offers = await liveOffers(em, e.id);
            if (e.capacity == null || live + offers.length < e.capacity)
              throw coded.failedPrecondition(
                "scheduling_there_are_places_left_book_instead",
                "There are places left — book instead",
              );
            const line = await lineOf(em, e.id);
            if (line.some((w) => w.athleteId === req.athleteId))
              throw coded.failedPrecondition(
                "scheduling_already_on_waitlist_for_this",
                "Already on the waitlist for this session",
              );
            const now = new Date();
            const w = em.create(SessionWaitlistRow, {
              id: newPublicId("sessionWaitlist"),
              tenantId: a.tenantID,
              scopeId: e.scopeId,
              scopePath: e.scopePath,
              eventId: e.id,
              athleteId: req.athleteId,
              status: "waiting",
              joinedBy: a.userID,
              paygAuthorized: req.paygAuthorized === true,
              idempotencyKey: req.idempotencyKey,
              offerExpiresAt: null,
              heldBookingId: null,
              bookingId: null,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            const names = await rosterNames(em, e.teamId, [w.athleteId]);
            return { w, e, wire: entryWire(w, [...line, w], names) };
          });
          await recordAudit(a, a.tenantID, {
            action: "session_waitlist.joined",
            scopePath: out.w.scopePath,
            target: {
              type: "waitlist_entry",
              id: out.w.id,
              label: out.e.title,
              athleteId: out.w.athleteId,
              eventId: out.w.eventId,
            },
            changes: [{ field: "status", after: "waiting", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out.wire;
        },
      );
    }),
);

/** `PUT /session-waitlist/:id/leave` — leave the line or decline an offer; the next family moves up. */
export const leaveSessionWaitlist = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/session-waitlist/:id/leave" },
  async (req: Idem & { id: string }): Promise<SessionWaitlistEntryWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("sessionWaitlist", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "leaveSessionWaitlist",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const w = await em.findOne(
              SessionWaitlistRow,
              { id: req.id as never },
              { filters: { scope: false } },
            );
            const e = w
              ? await em.findOne(
                  EventRow,
                  { id: w.eventId as never },
                  { filters: { scope: false } },
                )
              : null;
            if (!w || !e || !(await mayActFor(em, a, e, w.athleteId)))
              throw coded.notFound(
                "scheduling_waitlist_place_not_found",
                "waitlist place not found",
              );
            const was = w.status;
            if (was === "waiting" || was === "offered") {
              w.status = was === "offered" ? "declined" : "left";
              w.updatedAt = new Date();
              await em.flush();
            }
            const names = await rosterNames(em, e.teamId, [w.athleteId]);
            return { w, e, was, wire: entryWire(w, [], names) };
          });
          if (out.was === "offered" && out.w.heldBookingId)
            await commerce
              .releaseFunding({ bookingId: out.w.heldBookingId })
              .catch(() => undefined);
          if (out.was === "waiting" || out.was === "offered") {
            await recordAudit(a, a.tenantID, {
              action: "session_waitlist.left",
              scopePath: out.w.scopePath,
              target: {
                type: "waitlist_entry",
                id: out.w.id,
                label: out.e.title,
                athleteId: out.w.athleteId,
                eventId: out.w.eventId,
              },
              changes: [{ field: "status", before: out.was, after: out.w.status, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            if (out.was === "offered") await offerFreeSeats(a.tenantID, out.e.id);
          }
          return out.wire;
        },
      );
    }),
);

/** `GET /events/:id/waitlist` — the line: managers see everyone, families their own children. */
export const sessionWaitlist = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/events/:id/waitlist" },
  async (req: { id: string }): Promise<SessionWaitlistWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("event", req.id);
      return withTenant(await getOrm(), a, async (em) => {
        const e = await em.findOne(
          EventRow,
          { id: req.id as never },
          { filters: { scope: false } },
        );
        if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
        const manage = manages(a, e);
        const links = manage ? null : await callerLinks(em, a);
        const own = new Set([
          ...(links?.childIds ?? []),
          ...(links?.athleteId ? [links.athleteId] : []),
        ]);
        if (!manage && !own.size)
          throw coded.notFound("scheduling_session_not_found", "session not found");
        const line = await lineOf(em, e.id);
        const visible = manage ? line : line.filter((w) => own.has(w.athleteId));
        const names = await rosterNames(
          em,
          e.teamId,
          visible.map((w) => w.athleteId),
        );
        return {
          eventId: e.id,
          waiting: line.filter((w) => w.status === "waiting").length,
          entries: visible.map((w) => entryWire(w, line, names)),
        };
      });
    }),
);

// --- sweeper -----------------------------------------------------------------------------------

/** Sessions with a live waitlist, per academy (the one cross-academy read; ids only). */
async function liveLines(): Promise<{ tenantId: string; eventId: string }[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string; event_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id, event_id::text AS event_id
         FROM session_waitlist WHERE status IN ('waiting', 'offered')`,
    );
  });
  return rows.map((r) => ({
    tenantId: toPublicId("tenant", r.tenant_id),
    eventId: toPublicId("event", r.event_id),
  }));
}

/** Cron target: lapse expired offers and offer freed seats on every live waitlist. */
export const sweepSessionWaitlists = api(
  { expose: false, method: "POST", path: "/internal/scheduling/waitlists/sweep" },
  async (): Promise<{ offered: number }> => {
    let offered = 0;
    for (const l of await liveLines())
      try {
        offered += await offerFreeSeats(l.tenantId, l.eventId);
      } catch (e) {
        error("waitlist sweep failed for a session", {
          tenant: l.tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { offered };
  },
);

export const _waitlistSweep = new CronJob("scheduling-waitlist-offers", {
  title: "Lapse expired waitlist offers and offer freed places",
  every: "5m",
  endpoint: sweepSessionWaitlists,
});
