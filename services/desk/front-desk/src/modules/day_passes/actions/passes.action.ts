import {
  checkDayPassSale,
  checkDayPassUse,
  dayPassRemaining,
  type DayPassStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { commerce, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import type { ActionContext, Caller } from "#lib/kit/action";
import { announce, recordChange } from "#lib/realtime/changes";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../front_desk/functions/audit-publish.function";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { idempotencyStore } from "../../../infra/cache";
import {
  PassRow,
  SettingsRow,
  VenueRow,
  type Pass,
  type Venue,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  deskDay,
  requireDeskOrVisitors,
  type DeskDay,
} from "../../reception/functions/shared.function";
import type {
  DayPassSaleWire,
  DayPassVenueViewWire,
  DayPassViewWire,
} from "../../front_desk/functions/wire.function";
import { gate } from "../../front_desk/functions/gate.function";
import { callerName } from "../../front_desk/functions/caller-name";

/*
 * Day passes (M9): a single-day entry to a venue, sold at the desk as ONE commerce order
 * (commerce owns tax, the ledger and the invoice), under the venue's daily capacity (held by
 * an advisory lock on the venue-day), scanned in once.
 */

const venueView = (v: Venue) => ({
  id: v.id,
  name: v.name,
  branchName: v.branchName,
  dailyCapacity: v.dailyCapacity,
  price: { amountMinor: v.priceMinor, currency: v.currency },
  minUnaccompaniedAge: v.minUnaccompaniedAge,
});

function passView(p: Pass, venues: Map<string, Venue>): DayPassViewWire {
  return {
    id: p.id,
    venueId: p.venueId,
    validOn: p.validOn,
    holderName: p.holderName,
    orderId: p.orderId,
    status: p.status,
    soldAt: p.soldAt.toISOString(),
    soldBy: p.soldBy,
    usedAt: p.usedAt?.toISOString() ?? null,
    venueName: venues.get(p.venueId)?.name ?? "Venue",
    orderNumber: p.orderNumber ?? null,
    soldByName: p.soldByName,
  };
}

/** Passes for the capacity rule (status narrowed to the domain's union). */
async function passesOn(em: EntityManager, venueIds: string[], on: string) {
  const rows = venueIds.length
    ? await em.find(PassRow, { venueId: { $in: venueIds as never[] }, validOn: on })
    : [];
  return rows.map((p) => ({
    venueId: p.venueId as string,
    validOn: p.validOn,
    status: p.status as DayPassStatus,
  }));
}

/** Add or edit a day-pass venue on a branch. `visitors.manage` on the branch. */
export const saveDayPassVenue = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/day-pass-venues",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id?: string;
    branchScopeId: string;
    branchName: string;
    name: string;
    dailyCapacity: number;
    priceMinor: number;
    currency: string;
    minUnaccompaniedAge: number;
    active?: boolean;
  }): Promise<DayPassVenueViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      if (!req.name.trim())
        throw coded.invalidArgument("front_desk_give_venue_name", "give the venue a name");
      if (!Number.isInteger(req.dailyCapacity) || req.dailyCapacity < 1)
        throw coded.invalidArgument(
          "front_desk_daily_capacity_must_be_whole",
          "daily capacity must be a whole number of at least 1",
        );
      if (!Number.isInteger(req.priceMinor) || req.priceMinor < 0)
        throw coded.invalidArgument(
          "front_desk_price_is_whole_number",
          "price is a whole number of minor units",
        );
      if (!/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "front_desk_currency_must_be_3_letter",
          "currency must be a 3-letter code",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveDayPassVenue",
          key: req.idempotencyKey,
        },
        async () => {
          const branch = await tenancy.resolveScope({ scopeId: req.branchScopeId });
          requirePermission(a, "visitors.manage", branch.path);
          const orm = await getOrm();
          const day = await deskDay();
          return withTenant(orm, a, async (em) => {
            let v = req.id ? await em.findOne(VenueRow, { id: req.id as never }) : null;
            if (req.id && !v) throw coded.notFound("front_desk_venue_not_found", "venue not found");
            if (!v)
              v = em.create(VenueRow, {
                id: newPublicId("dayPassVenue"),
                tenantId: a.tenantID as never,
                branchScopeId: branch.id as never,
                branchPath: branch.path,
                branchName: req.branchName.trim() || "Branch",
                name: req.name.trim(),
                dailyCapacity: req.dailyCapacity,
                priceMinor: req.priceMinor,
                currency: req.currency,
                minUnaccompaniedAge: req.minUnaccompaniedAge,
                active: req.active ?? true,
                createdAt: new Date(),
              });
            else
              Object.assign(v, {
                branchScopeId: branch.id,
                branchPath: branch.path,
                branchName: req.branchName.trim() || v.branchName,
                name: req.name.trim(),
                dailyCapacity: req.dailyCapacity,
                priceMinor: req.priceMinor,
                currency: req.currency,
                minUnaccompaniedAge: req.minUnaccompaniedAge,
                active: req.active ?? v.active,
              });
            await em.flush();
            const passes = await passesOn(em, [v.id], day.date);
            const remaining = dayPassRemaining(v, passes, day.date);
            return {
              ...venueView(v),
              date: day.date,
              remaining,
              sold: v.dailyCapacity - remaining,
            };
          });
        },
      );
    }),
);

/** The role check and the date check that ran before the connection; returns the day it resolved. */
export async function prepareDayPassVenues(a: Caller, q: { date?: string }): Promise<DeskDay> {
  requireDeskOrVisitors(a, "sell day passes");
  return deskDay(q.date);
}

/** Venues with what's left for `date`. */
export async function dayPassVenuesHandler(
  { em }: ActionContext,
  _q: { date?: string },
  day: DeskDay,
): Promise<{ venues: DayPassVenueViewWire[] }> {
  const venues = await em.find(VenueRow, { active: true }, { orderBy: { name: "asc" } });
  const passes = await passesOn(
    em,
    venues.map((v) => v.id),
    day.date,
  );
  return {
    venues: venues.map((v) => {
      const remaining = dayPassRemaining(v, passes, day.date);
      return {
        ...venueView(v),
        date: day.date,
        remaining,
        sold: v.dailyCapacity - remaining,
      };
    }),
  };
}

/** The role check and the date check that ran before the connection; returns the day it resolved. */
export async function prepareDayPasses(a: Caller, q: { date?: string }): Promise<DeskDay> {
  requireDeskOrVisitors(a, "see day passes");
  return deskDay(q.date);
}

/** Passes valid on `date`, newest sale first. */
export async function dayPassesHandler(
  { em }: ActionContext,
  _q: { date?: string },
  day: DeskDay,
): Promise<{ passes: DayPassViewWire[] }> {
  const venues = new Map((await em.find(VenueRow, {})).map((v) => [v.id as string, v]));
  const passes = await em.find(PassRow, { validOn: day.date }, { orderBy: { soldAt: "desc" } });
  return { passes: passes.map((p) => passView(p, venues)) };
}

/**
 * The desk's walk-in POS payer — commerce's synthetic payer for this academy ("Walk-in
 * customer": no identity lookup, no dunning). An id stored here before commerce knew about it
 * is adopted, so earlier sales keep the same payer.
 */
async function walkInPayer(em: EntityManager, tenantId: string): Promise<string> {
  const s = await em.findOne(SettingsRow, { tenantId: tenantId as never });
  const { userId } = await commerce.walkInPayer({ proposedUserId: s?.walkInPayerUserId ?? null });
  if (!s)
    em.create(SettingsRow, {
      tenantId: tenantId as never,
      walkInPayerUserId: userId as never,
      updatedAt: new Date(),
    });
  else if (s.walkInPayerUserId !== userId) {
    s.walkInPayerUserId = userId as never;
    s.updatedAt = new Date();
  }
  await em.flush();
  return userId;
}

/** Sell passes as one commerce order under the venue's daily capacity. `visitors.manage`. */
export const sellDayPass = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/front-desk/day-passes" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    venueId: string;
    validOn: string;
    holderNames: string[];
    payerUserId: string | null;
  }): Promise<DayPassSaleWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, "visitors.manage", null);
      const names = req.holderNames.map((n) => n.trim());
      if (names.some((n) => !n))
        throw coded.invalidArgument(
          "front_desk_give_every_pass_holder_name",
          "give every pass a holder name",
        );
      if (names.some((n) => /\d{5,}/.test(n.replace(/\s/g, ""))))
        throw coded.invalidArgument(
          "front_desk_just_holder_s_name_no",
          "just the holder's name — no phone or ID numbers",
        );
      if (req.payerUserId) fromPublicId("user", req.payerUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sellDayPass",
          key: req.idempotencyKey,
        },
        async () => {
          const day = await deskDay(req.validOn);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const venue = await em.findOne(VenueRow, { id: req.venueId as never, active: true });
            if (!venue) throw coded.notFound("front_desk_venue_not_found", "venue not found");
            requirePermission(a, "visitors.manage", venue.branchPath);
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `daypass:${venue.id}:${req.validOn}`,
            ]);
            const why = checkDayPassSale({
              venue,
              passes: await passesOn(em, [venue.id], req.validOn),
              on: req.validOn,
              quantity: names.length,
              today: day.today,
            });
            if (why) throw coded.failedPrecondition("front_desk_failed_precondition", why);
            const payer = req.payerUserId ?? (await walkInPayer(em, a.tenantID));
            // Commerce owns the money: one order, submitted at once (its tax, ledger and audit).
            const order = await commerce.createDeskOrder({
              idempotencyKey: `${req.idempotencyKey}:order`,
              payerUserId: payer,
              scopeId: venue.branchScopeId,
              lines: [
                {
                  productId: null,
                  kind: "event",
                  description: `Day pass — ${venue.name} — ${req.validOn}`,
                  unitMinor: venue.priceMinor,
                  quantity: names.length,
                },
              ],
              note: "Front desk day pass",
              submit: true,
            });
            const now = new Date();
            const soldByName = await callerName(a);
            const passes = names.map((holderName) =>
              em.create(PassRow, {
                id: newPublicId("dayPass"),
                tenantId: a.tenantID as never,
                venueId: venue.id as never,
                validOn: req.validOn,
                holderName,
                orderId: order.id,
                orderNumber: order.number,
                status: "valid",
                soldAt: now,
                soldBy: a.userID as never,
                soldByName,
                usedAt: null,
              }),
            );
            await em.flush();
            return { venue, passes, order };
          });
          for (const p of out.passes) {
            await recordAudit(a, a.tenantID, {
              action: "day_pass.sold",
              scopePath: out.venue.branchPath,
              target: { type: "day_pass", id: p.id, label: out.venue.name },
              changes: [
                { field: "validOn", after: p.validOn, class: "public" },
                { field: "orderId", after: out.order.id, class: "public" },
                { field: "priceMinor", after: out.venue.priceMinor, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, out.venue.branchPath, "day_pass", p.id, "create"),
              ),
            );
          }
          const venues = new Map([[out.venue.id as string, out.venue]]);
          return {
            passes: out.passes.map((p) => passView(p, venues)),
            orderId: out.order.id,
            orderNumber: out.order.number,
            total: out.order.total,
          };
        },
      );
    }),
);

/** Scan a pass in (once, on its day). */
export const redeemDayPass = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/front-desk/day-passes/:passId/redeem",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    passId: string;
  }): Promise<DayPassViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requireDeskOrVisitors(a, "scan day passes");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "redeemDayPass",
          key: req.idempotencyKey,
        },
        async () => {
          const day = await deskDay();
          const orm = await getOrm();
          const { p, venue } = await withTenant(orm, a, async (em) => {
            const passRow = await em.findOne(PassRow, { id: req.passId as never });
            if (!passRow) throw coded.notFound("front_desk_pass_not_found", "pass not found");
            const venueRow = await em.findOne(VenueRow, { id: passRow.venueId as never });
            if (
              !venueRow ||
              !(
                can(a, "reception.use", venueRow.branchPath) ||
                can(a, "visitors.manage", venueRow.branchPath)
              )
            )
              throw coded.notFound("front_desk_pass_not_found", "pass not found");
            const why = checkDayPassUse(
              { status: passRow.status as "valid", validOn: passRow.validOn },
              day.today,
            );
            if (why) throw coded.failedPrecondition("front_desk_failed_precondition", why);
            passRow.status = "used";
            passRow.usedAt = new Date();
            await em.flush();
            return { p: passRow, venue: venueRow };
          });
          await recordAudit(a, a.tenantID, {
            action: "day_pass.redeemed",
            scopePath: venue.branchPath,
            target: { type: "day_pass", id: p.id, label: venue.name },
            changes: [{ field: "status", before: "valid", after: "used", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, venue.branchPath, "day_pass", p.id, "update"),
            ),
          );
          return passView(p, new Map([[venue.id as string, venue]]));
        },
      );
    }),
);
