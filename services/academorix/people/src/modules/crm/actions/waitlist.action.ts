import {
  checkJoinWaitlist,
  checkOfferResponse,
  DEFAULT_OFFER_TTL_HOURS,
  isIsoDate,
  offerState,
  validateOfferDeadline,
  type OfferStatus,
  type WaitlistEntry,
  type WaitlistPriority,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { loadViewer, type Caller } from "../../athletes/services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { actorOf, type ResolvedGuardian } from "../../athletes/services/core.service";
import {
  AthleteRow,
  GuardianRow,
  OfferRow,
  RegistrationRow,
  TeamRefRow,
  WaitlistEntryRow,
  type OfferEntity,
  type WaitlistEntryEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type {
  FamilyEnrollmentWire,
  OfferViewWire,
  WaitlistBoardWire,
  WaitlistEntryViewWire,
  WaitlistRunResultWire,
} from "../../people/functions/wire.function";
import { placeFor } from "../functions/placing.function";
import {
  advanceLead,
  childName,
  closeOffer,
  createOffer,
  Effects,
  entryView,
  markSweepDue,
  offerView,
  orderQueue,
  placesOf,
  positionIn,
  priorityFor,
  registrationViews,
  sweepOffers,
  teamsByIds,
  windowRef,
} from "../functions/shared.function";
import { gate } from "../../people/functions/gate.function";
import { callerName } from "../../athletes/actions/caller-name";

/*
 * Waitlists and offers. One queue per team (siblings, then returning athletes, then everyone,
 * first come first served); free places are offered with a deadline — automatically by the
 * sweep (scheduled, and after every freed place) or by staff out of turn with a reason.
 * Accepting places the child (commerce issues the first invoice = the payment link);
 * declining or lapsing frees the place for the next in line. `waitlist.manage` for staff;
 * families answer their own offers (`offers.respond`).
 */

const HOUR = 3_600_000;

async function offerOr404(em: EntityManager, id: string) {
  fromPublicId("offer", id);
  const o = await em.findOne(OfferRow, { id: id as never }, { filters: { scope: false } });
  if (!o) throw coded.notFound("people_offer_not_found", "offer not found");
  return o;
}

async function entryOr404(em: EntityManager, id: string) {
  fromPublicId("waitlistEntry", id);
  const e = await em.findOne(WaitlistEntryRow, { id: id as never }, { filters: { scope: false } });
  if (!e) throw coded.notFound("people_waitlist_entry_not_found", "waitlist entry not found");
  return e;
}

async function teamOf(em: EntityManager, id: string) {
  const t = await em.findOne(TeamRefRow, { id: id as never }, { filters: { scope: false } });
  if (!t) throw coded.notFound("people_team_not_found", "team not found");
  return t;
}

async function offerViewsOf(em: EntityManager, a: Caller, offers: readonly OfferEntity[]) {
  const teams = await teamsByIds(
    em,
    offers.map((o) => o.teamId as string),
  );
  const v = await loadViewer(em, a);
  return withLivePayLinks(offers.map((o) => offerView(o, teams.get(o.teamId), a, v.childIds)));
}

/**
 * An offer's "Pay now" shows the invoice as it is now (the amount still due and the paid state), not the copy stored
 * when the offer was accepted: commerce answers by invoice id. If commerce cannot be asked, the stored copy is shown
 * rather than failing the read.
 */
async function withLivePayLinks(views: OfferViewWire[]): Promise<OfferViewWire[]> {
  const invoiceIds = [...new Set(views.flatMap((o) => (o.payLink ? [o.payLink.invoiceId] : [])))];
  if (!invoiceIds.length) return views;
  let live: Awaited<ReturnType<typeof commerce.invoicePayStates>>["invoices"];
  try {
    live = (await commerce.invoicePayStates({ invoiceIds })).invoices;
  } catch (e) {
    warn("people: offer pay links not refreshed", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return views;
  }
  const by = new Map(live.map((i) => [i.invoiceId, i]));
  return views.map((o) => {
    const i = o.payLink ? by.get(o.payLink.invoiceId) : undefined;
    return o.payLink && i
      ? {
          ...o,
          payLink: {
            invoiceId: o.payLink.invoiceId,
            number: i.number,
            amountDue: { ...i.amountDue },
            status: i.status,
            path: i.payPath,
          },
        }
      : o;
  });
}

async function entryViewOf(
  em: EntityManager,
  a: Caller,
  e: WaitlistEntryEntity,
): Promise<WaitlistEntryViewWire> {
  const queue = await em.find(
    WaitlistEntryRow,
    { teamId: e.teamId as never },
    { filters: { scope: false } },
  );
  const o = e.offerId
    ? await em.findOne(OfferRow, { id: e.offerId as never }, { filters: { scope: false } })
    : null;
  return entryView(e, queue, o ? (await offerViewsOf(em, a, [o]))[0]! : null);
}

// --- board -------------------------------------------------------------------------------------

/** `adminWaitlist` — per team: places, window, the ordered queue (waiting first) with offers. */
export const waitlistBoard = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/waitlist" },
  async (req: { teamId?: Query<"teamId"> }): Promise<WaitlistBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "waitlist.manage", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const teams = await em.find(
          TeamRefRow,
          {
            status: "active",
            seasonStatus: { $nin: ["closed", "archived"] },
            ...(req.teamId ? { id: req.teamId as never } : {}),
          },
          { orderBy: { name: "asc" } },
        );
        const out = [];
        for (const t of teams) {
          const queue = await em.find(
            WaitlistEntryRow,
            { teamId: t.id as never },
            { filters: { scope: false } },
          );
          const offers = await em.find(
            OfferRow,
            { teamId: t.id as never },
            { filters: { scope: false } },
          );
          const views = await offerViewsOf(em, a, offers);
          const byId = new Map(views.map((o) => [o.id, o]));
          const live = queue.filter((e) => e.status === "waiting" || e.status === "offered");
          const rest = queue.filter((e) => !live.includes(e));
          const ordered = [
            ...orderQueue(live),
            ...live.filter((e) => e.status === "offered"),
            ...rest.sort((x, y) => y.updatedAt.getTime() - x.updatedAt.getTime()),
          ];
          const p = await placesOf(em, t);
          out.push({
            team: {
              id: t.id as string,
              name: t.name,
              sportKey: t.sportKey,
              ageGroup: t.ageGroup,
              branchName: t.branchName,
            },
            capacity: t.capacity,
            enrolled: p.enrolled,
            openOffers: p.openOffers,
            free: p.free,
            window: windowRef(t),
            waiting: p.waiting,
            entries: ordered.map((e) =>
              entryView(e, queue, e.offerId ? (byId.get(e.offerId) ?? null) : null),
            ),
          });
        }
        return {
          teams: out.filter((x) => req.teamId || x.entries.length || x.free === 0),
          can: { manage: true },
        };
      });
    }),
);

// --- queue writes ---------------------------------------------------------------------------------

interface JoinWaitlistRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  teamId: string;
  athleteId?: string;
  child?: { firstName: string; lastName: string; dateOfBirth: string };
  guardianUserId: string;
  priority?: string;
  note?: string;
}

/** `joinWaitlist` — staff add a known child (or a new one) for a known guardian. */
export const joinWaitlist = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/waitlist" },
  async (req: JoinWaitlistRequest): Promise<WaitlistEntryViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      fromPublicId("team", req.teamId);
      fromPublicId("user", req.guardianUserId);
      if (req.priority && !["sibling", "returning", "standard"].includes(req.priority))
        throw coded.invalidArgument("people_unknown_priority", "unknown priority");
      if (!req.athleteId && !req.child)
        throw coded.invalidArgument("people_name_child", "name the child");
      if (
        req.child &&
        (!req.child.firstName?.trim() ||
          !req.child.lastName?.trim() ||
          !isIsoDate(req.child.dateOfBirth))
      )
        throw coded.invalidArgument(
          "people_child_needs_name",
          "the child needs a name and a date of birth (YYYY-MM-DD)",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "joinWaitlist",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { e, view } = await withTenant(orm, a, async (em) => {
            const team = await teamOf(em, req.teamId);
            requirePermission(a, "waitlist.manage", team.scopePath);
            const g = await em.findOne(GuardianRow, { userId: req.guardianUserId as never });
            if (!g) throw coded.notFound("people_guardian_not_found", "guardian not found");
            let child = req.child ?? null;
            let onTeam = false;
            if (req.athleteId) {
              const x = await em.findOne(
                AthleteRow,
                { id: req.athleteId as never },
                { filters: { scope: false } },
              );
              if (!x) throw coded.notFound("people_athlete_not_found", "athlete not found");
              child = { firstName: x.firstName, lastName: x.lastName, dateOfBirth: x.dateOfBirth };
              onTeam =
                (
                  await em.execute<{ n: number }[]>(
                    "SELECT count(*)::int AS n FROM enrollments WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND athlete_id = ? AND team_id = ? AND ended_on IS NULL",
                    [fromPublicId("athlete", x.id), fromPublicId("team", team.id)],
                  )
                )[0]!.n > 0;
            }
            const queue = await em.find(
              WaitlistEntryRow,
              { teamId: team.id as never },
              { filters: { scope: false } },
            );
            const clash = checkJoinWaitlist(
              queue.map((q) => ({
                teamId: q.teamId as never,
                status: q.status as WaitlistEntry["status"],
                child: q.child as WaitlistEntry["child"],
                athleteId: (q.athleteId ?? null) as never,
              })),
              { teamId: team.id, child: child!, athleteId: req.athleteId ?? null },
              onTeam,
            );
            if (clash) throw coded.failedPrecondition("people_failed_precondition", clash);
            const now = new Date();
            const entry = em.create(WaitlistEntryRow, {
              id: newPublicId("waitlistEntry"),
              tenantId: a.tenantID as never,
              scopeId: team.scopeId as never,
              scopePath: team.scopePath,
              teamId: team.id as never,
              windowId: team.registrationWindow?.id ?? null,
              registrationId: null,
              athleteId: (req.athleteId ?? null) as never,
              child: { ...child! },
              guardianUserId: g.userId,
              guardianName: `${g.firstName} ${g.lastName}`,
              priority:
                (req.priority as WaitlistPriority | undefined) ??
                (await priorityFor(em, g.userId, req.athleteId ?? null)),
              status: "waiting",
              joinedAt: now,
              offerId: null,
              note: req.note?.trim() || null,
              updatedAt: now,
            });
            await markSweepDue(em, a.tenantID, now);
            await em.flush();
            return { e: entry, view: await entryViewOf(em, a, entry) };
          });
          await recordAudit(a, a.tenantID, {
            action: "waitlist_entry.saved",
            scopePath: e.scopePath,
            target: {
              type: "waitlist_entry",
              id: e.id,
              label: childName(e.child),
              athleteId: (e.athleteId as string | null) ?? null,
            },
            changes: [
              { field: "status", after: "waiting", class: "public" },
              { field: "priority", after: e.priority, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface RemoveEntryRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  entryId: string;
  reason: string;
}

/** `removeFromWaitlist` — a live offer is withdrawn with it. */
export const removeFromWaitlist = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/waitlist/:entryId/remove",
  },
  async (req: RemoveEntryRequest): Promise<WaitlistEntryViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      if (!req.reason?.trim()) throw coded.invalidArgument("people_give_reason", "give a reason");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeFromWaitlist",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const fx = new Effects(a.tenantID, a);
          const { e, view } = await withTenant(orm, a, async (em) => {
            const entry = await entryOr404(em, req.entryId);
            requirePermission(a, "waitlist.manage", entry.scopePath);
            if (entry.status !== "waiting" && entry.status !== "offered")
              throw coded.failedPrecondition(
                "people_this_child_is_no_longer_waiting",
                "this child is no longer waiting",
              );
            const now = new Date();
            if (entry.offerId) {
              const o = await em.findOne(
                OfferRow,
                { id: entry.offerId as never },
                { filters: { scope: false } },
              );
              if (o && o.status === "sent")
                await closeOffer(em, o, "withdrawn", await actorOf(a), req.reason.trim(), now);
            }
            entry.status = "removed";
            entry.note = req.reason.trim();
            entry.updatedAt = now;
            await markSweepDue(em, a.tenantID, now);
            await em.flush();
            return { e: entry, view: await entryViewOf(em, a, entry) };
          });
          await fx.run();
          await recordAudit(a, a.tenantID, {
            action: "waitlist_entry.saved",
            scopePath: e.scopePath,
            target: {
              type: "waitlist_entry",
              id: e.id,
              label: childName(e.child),
              athleteId: (e.athleteId as string | null) ?? null,
            },
            changes: [{ field: "status", after: "removed", class: "public" }],
            reason: req.reason.trim(),
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

// --- offers --------------------------------------------------------------------------------------

interface SendOfferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  entryId: string;
  expiresAt?: string;
  planId?: string;
  /** Required when the child isn't first in line. */
  reason?: string;
}

/** `sendOffer` — offer a free place now; out of turn needs a reason. */
export const sendOffer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/waitlist/:entryId/offer",
  },
  async (req: SendOfferRequest): Promise<OfferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      if (req.planId) fromPublicId("plan", req.planId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendOffer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const fx = new Effects(a.tenantID, a);
          const view = await withTenant(orm, a, async (em) => {
            const e = await entryOr404(em, req.entryId);
            requirePermission(a, "waitlist.manage", e.scopePath);
            await sweepOffers(em, fx, a.tenantID, e.teamId, new Date(), { autoOffer: false });
            if (e.status !== "waiting")
              throw coded.failedPrecondition(
                "people_only_waiting_child_can_be",
                "only a waiting child can be offered a place",
              );
            const team = await teamOf(em, e.teamId);
            if ((await placesOf(em, team)).free === 0)
              throw coded.failedPrecondition(
                "people_has_no_free_place_to_offer",
                `${team.name} has no free place to offer`,
              );
            const queue = await em.find(
              WaitlistEntryRow,
              { teamId: team.id as never },
              { filters: { scope: false } },
            );
            const pos = positionIn(queue, e.id);
            if (pos !== 1 && !req.reason?.trim())
              throw coded.failedPrecondition(
                "people_is_in_line_give_reason",
                `${e.child.firstName} is #${pos} in line — give a reason to offer out of turn`,
              );
            const now = new Date();
            const expiresAt =
              req.expiresAt ??
              new Date(now.getTime() + DEFAULT_OFFER_TTL_HOURS * HOUR).toISOString();
            const why = validateOfferDeadline(expiresAt, now);
            if (why)
              throw withCode(
                APIError.invalidArgument(why).withDetails({
                  fields: [{ field: "expiresAt", message: why }],
                }),
                "people_invalid_argument",
              );
            const o = createOffer(
              em,
              fx,
              e,
              team,
              "manual",
              new Date(expiresAt),
              await actorOf(a),
              req.planId ?? null,
            );
            if (req.reason?.trim()) o.reason = req.reason.trim();
            await markSweepDue(em, a.tenantID, new Date(expiresAt));
            const reg = e.registrationId
              ? await em.findOne(
                  RegistrationRow,
                  { id: e.registrationId as never },
                  { filters: { scope: false } },
                )
              : null;
            await advanceLead(
              em,
              (reg?.leadId as string | null) ?? null,
              "offer",
              await actorOf(a),
              `Place offered on ${team.name}`,
            );
            await em.flush();
            return (await offerViewsOf(em, a, [o]))[0]!;
          });
          await fx.run();
          return view;
        },
      );
    }),
);

/** `runWaitlist` — the sweep on demand: expire due offers, then offer every free place. */
export const runWaitlist = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/waitlist/run" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    teamId?: string;
  }): Promise<WaitlistRunResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "waitlist.manage", null);
      if (req.teamId) fromPublicId("team", req.teamId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "runWaitlist",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const fx = new Effects(a.tenantID, a);
          const out = await withTenant(orm, a, async (em) => {
            if (req.teamId) await teamOf(em, req.teamId);
            const r = await sweepOffers(em, fx, a.tenantID, req.teamId);
            return {
              offered: await offerViewsOf(em, a, r.offered),
              expired: await offerViewsOf(em, a, r.expired),
            };
          });
          await fx.run();
          return out;
        },
      );
    }),
);

interface OfferQueryRequest {
  /** sent | accepted | declined | expired | withdrawn (effective state) */
  state?: Query<"state">;
  teamId?: Query<"teamId">;
}

/** `adminOffers`, newest first. */
export const listOffers = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/offers" },
  async (req: OfferQueryRequest): Promise<{ offers: OfferViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "waitlist.manage", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const rows = await em.find(OfferRow, req.teamId ? { teamId: req.teamId as never } : {}, {
          orderBy: { sentAt: "desc" },
          limit: 500,
        });
        const now = new Date();
        const pick = rows.filter(
          (o) =>
            !req.state ||
            offerState(
              { status: o.status as OfferStatus, expiresAt: o.expiresAt.toISOString() },
              now,
            ) === req.state,
        );
        return { offers: await offerViewsOf(em, a, pick) };
      });
    }),
);

interface WithdrawOfferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  offerId: string;
  reason: string;
}

/** `withdrawOffer` — the child goes back to waiting. */
export const withdrawOffer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/offers/:offerId/withdraw",
  },
  async (req: WithdrawOfferRequest): Promise<OfferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      if (!req.reason?.trim()) throw coded.invalidArgument("people_give_reason", "give a reason");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "withdrawOffer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const fx = new Effects(a.tenantID, a);
          const view = await withTenant(orm, a, async (em) => {
            const o = await offerOr404(em, req.offerId);
            requirePermission(a, "waitlist.manage", o.scopePath);
            const why = checkOfferResponse(
              { status: o.status as OfferStatus, expiresAt: o.expiresAt.toISOString() },
              new Date(),
            );
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            await closeOffer(em, o, "withdrawn", await actorOf(a), req.reason.trim());
            const team = await teamOf(em, o.teamId);
            fx.offer(o, "withdrawn", team.name);
            fx.audit({
              action: "offer.decided",
              scopePath: o.scopePath,
              target: {
                type: "offer",
                id: o.id,
                label: `${childName(o.child)} · ${team.name}`,
                athleteId: (o.athleteId as string | null) ?? null,
              },
              changes: [{ field: "status", before: "sent", after: "withdrawn", class: "public" }],
              reason: req.reason.trim(),
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            return (await offerViewsOf(em, a, [o]))[0]!;
          });
          await fx.run();
          return view;
        },
      );
    }),
);

/** `extendOffer` — a new deadline (a day to two weeks from now). */
export const extendOffer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/offers/:offerId/extend",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    offerId: string;
    expiresAt: string;
  }): Promise<OfferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      const why = validateOfferDeadline(req.expiresAt, new Date());
      if (why)
        throw withCode(
          APIError.invalidArgument(why).withDetails({
            fields: [{ field: "expiresAt", message: why }],
          }),
          "people_invalid_argument",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "extendOffer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const fx = new Effects(a.tenantID, a);
          const view = await withTenant(orm, a, async (em) => {
            const o = await offerOr404(em, req.offerId);
            requirePermission(a, "waitlist.manage", o.scopePath);
            const closed = checkOfferResponse(
              { status: o.status as OfferStatus, expiresAt: o.expiresAt.toISOString() },
              new Date(),
            );
            if (closed) throw coded.failedPrecondition("people_failed_precondition", closed);
            const before = o.expiresAt.toISOString();
            o.expiresAt = new Date(req.expiresAt);
            await markSweepDue(em, a.tenantID, o.expiresAt);
            const team = await teamOf(em, o.teamId);
            fx.offer(o, "extended", team.name);
            fx.audit({
              action: "offer.extended",
              scopePath: o.scopePath,
              target: {
                type: "offer",
                id: o.id,
                label: `${childName(o.child)} · ${team.name}`,
                athleteId: (o.athleteId as string | null) ?? null,
              },
              changes: [
                { field: "expiresAt", before, after: o.expiresAt.toISOString(), class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            return (await offerViewsOf(em, a, [o]))[0]!;
          });
          await fx.run();
          return view;
        },
      );
    }),
);

interface RespondOfferRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  offerId: string;
  accept: boolean;
  reason?: string;
}

/**
 * `respondOffer` — the family answers (or staff record it on their behalf). Accepting places
 * the child; declining frees the place and the next family is offered it at once.
 */
export const respondOffer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/offers/:offerId/respond",
  },
  async (req: RespondOfferRequest): Promise<OfferViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      if ((req.reason?.length ?? 0) > 500)
        throw coded.invalidArgument(
          "people_keep_reason_under_500_characters",
          "keep the reason under 500 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "respondOffer",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const fx = new Effects(a.tenantID, a);
          const by = await actorOf(a);
          const view = await withTenant(orm, a, async (em) => {
            const o = await offerOr404(em, req.offerId);
            const v = await loadViewer(em, a);
            const family =
              o.guardianUserId === a.userID || (!!o.athleteId && v.childIds.has(o.athleteId));
            const onBehalf = !family && can(a, "waitlist.manage", o.scopePath);
            // Never confirm that another family's offer exists.
            if (!family && !onBehalf)
              throw coded.notFound("people_offer_not_found", "offer not found");
            await sweepOffers(em, fx, a.tenantID, o.teamId, new Date(), { autoOffer: false });
            const why = checkOfferResponse(
              { status: o.status as OfferStatus, expiresAt: o.expiresAt.toISOString() },
              new Date(),
            );
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            const reason =
              [
                req.reason?.trim(),
                onBehalf ? `Recorded by ${await callerName(a)} on the family's behalf` : null,
              ]
                .filter(Boolean)
                .join(" · ") || null;
            const team = await teamOf(em, o.teamId);
            if (req.accept) {
              const reg = o.registrationId
                ? await em.findOne(
                    RegistrationRow,
                    { id: o.registrationId as never },
                    { filters: { scope: false } },
                  )
                : null;
              const known = await em.findOne(GuardianRow, { userId: o.guardianUserId as never });
              const guardian: ResolvedGuardian = {
                userId: o.guardianUserId,
                firstName:
                  known?.firstName ?? reg?.guardian.firstName ?? o.guardianName.split(" ")[0] ?? "",
                lastName:
                  known?.lastName ??
                  reg?.guardian.lastName ??
                  o.guardianName.split(" ").slice(1).join(" "),
                email: known?.email ?? reg?.guardian.email ?? "",
                phone: known?.phone ?? reg?.guardian.phone ?? null,
                isNew: !known,
              };
              const placed = await placeFor(
                em,
                a,
                fx,
                {
                  team,
                  athleteId: (o.athleteId as string | null) ?? null,
                  child: {
                    ...o.child,
                    gender: o.child.gender ?? reg?.child.gender,
                    medicalNotes: reg?.child.medicalNotes ?? null,
                  },
                  guardian,
                  planId: (o.planId as string | null) ?? null,
                  source: "offer",
                  sourceId: o.id,
                  referralCode: reg?.referralCode ?? null,
                },
                by,
              );
              await closeOffer(em, o, "accepted", by, reason);
              o.athleteId = placed.athleteId as never;
              o.enrollmentId = placed.enrollment.id as never;
              if (o.waitlistEntryId) {
                const e = await em.findOne(
                  WaitlistEntryRow,
                  { id: o.waitlistEntryId as never },
                  { filters: { scope: false } },
                );
                if (e) e.athleteId = placed.athleteId as never;
              }
              if (reg) {
                reg.status = "accepted";
                reg.athleteId = placed.athleteId as never;
                reg.decidedAt = new Date();
                reg.result = {
                  athleteId: placed.athleteId,
                  teamId: o.teamId,
                  enrollmentId: placed.enrollment.id,
                  invoiceId: null,
                  waitlistEntryId: (o.waitlistEntryId as string | null) ?? null,
                };
                await advanceLead(
                  em,
                  (reg.leadId as string | null) ?? null,
                  "won",
                  by,
                  "Accepted the place",
                );
              }
              fx.offer(o, "accepted", team.name);
            } else {
              await closeOffer(em, o, "declined", by, reason);
              fx.offer(o, "declined", team.name);
            }
            fx.audit({
              action: "offer.decided",
              scopePath: o.scopePath,
              target: {
                type: "offer",
                id: o.id,
                label: `${childName(o.child)} · ${team.name}`,
                athleteId: (o.athleteId as string | null) ?? null,
              },
              changes: [{ field: "status", before: "sent", after: o.status, class: "public" }],
              reason,
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            // A declined place goes to the next in line at once.
            if (!req.accept) await sweepOffers(em, fx, a.tenantID, o.teamId);
            return (await offerViewsOf(em, a, [o]))[0]!;
          });
          await fx.run();
          return view;
        },
      );
    }),
);

// --- the family's view ------------------------------------------------------------------------

/** `familyEnrollment` — the caller's requests, waitlist places and offers. */
export const familyEnrollment = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/family/enrollment" },
  async (): Promise<FamilyEnrollmentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const regIds = await em.execute<{ id: string }[]>(
          "SELECT id FROM registrations WHERE tenant_id = ?::uuid AND guardian->>'userId' = ? ORDER BY submitted_at DESC",
          [fromPublicId("tenant", a.tenantID), a.userID],
        );
        const regs = regIds.length
          ? await em.find(
              RegistrationRow,
              { id: { $in: regIds.map((r) => toPublicId("registration", r.id)) as never[] } },
              { filters: { scope: false }, orderBy: { submittedAt: "desc" } },
            )
          : [];
        const entries = await em.find(
          WaitlistEntryRow,
          { guardianUserId: a.userID as never, status: { $in: ["waiting", "offered"] } },
          { filters: { scope: false } },
        );
        const teams = await teamsByIds(
          em,
          entries.map((e) => e.teamId as string),
        );
        const waitlist = [];
        for (const e of entries) {
          const queue = await em.find(
            WaitlistEntryRow,
            { teamId: e.teamId as never },
            { filters: { scope: false } },
          );
          const t = teams.get(e.teamId);
          waitlist.push({
            entryId: e.id as string,
            childName: childName(e.child),
            teamName: t?.name ?? "",
            sportKey: t?.sportKey ?? "generic",
            status: e.status,
            priority: e.priority,
            position: positionIn(queue, e.id),
            waitingCount: queue.filter((q) => q.status === "waiting").length,
            joinedAt: e.joinedAt.toISOString(),
          });
        }
        const kids = [...v.childIds] as never[];
        const offers = await em.find(
          OfferRow,
          kids.length
            ? { $or: [{ guardianUserId: a.userID as never }, { athleteId: { $in: kids } }] }
            : { guardianUserId: a.userID as never },
          { filters: { scope: false }, orderBy: { sentAt: "desc" } },
        );
        return {
          registrations: await registrationViews(em, regs, a),
          waitlist,
          offers: await offerViewsOf(em, a, offers),
        };
      });
    }),
);
