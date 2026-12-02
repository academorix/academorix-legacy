import {
  cadenceMonths,
  type CycleAnchor,
  type Eligibility,
  eligibilityOf,
  firstCycle,
  firstCycleWorking,
  offerFitsChild,
  prorateFirstCycle,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import { coded, guard } from "#lib/errors";
import { PlanRow } from "../../../database/entities/entities";
import { familyPricerAt } from "../../commerce/functions/family-price.function";
import { loadNames } from "../../commerce/services/names.service";
import { userActor } from "../../commerce/services/op.service";
import { regionalPlanPrice } from "../../commerce/functions/region-price.function";
import { loadSettings } from "../../settings/functions/settings.function";
import { bookingPolicySettings } from "../../settings/listeners/settings-read.listener";
import { holds, me, read, today } from "../../commerce/services/shared.service";
import type { FamilyPriceWire, FirstCycleWire } from "../../commerce/functions/wire.function";
import { ownChildIds } from "./extras.action";
import { allowanceUnitsFor, policyInEffect, priceInEffect } from "../services/units.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Billing day 1, item 8 — what the academy offers a child, for the family app:
 *
 *   GET /commerce/offers?athleteId=    the caller's own child (staff with orders.manage: any child
 *                                      they can see). Membership plans and session packs on sale
 *                                      today that fit the child — their programme (team paths) and
 *                                      age — with each price as the family sees it (VAT included
 *                                      and its part where the entity says so, item 9), the plan's
 *                                      sessions, and how a plan started today would bill its first
 *                                      cycle (D1: prorated, with the working). Plus the cancellation
 *                                      rules a booking follows. Another family's child: not_found.
 *
 * Read-only; ids, amounts and the academy's own offer names only.
 */

export interface PlanOfferWire {
  /** pln_… */
  id: string;
  name: string;
  description: string;
  cadence: string;
  price: FamilyPriceWire;
  allowanceMode: "fixed_cycle" | "weekly_frequency" | null;
  sessionsPerCycle: number | null;
  sessionsPerWeek: number | null;
  cycleAnchor: CycleAnchor;
  /** Joining today: the first cycle's price and sessions, and how they were worked out (D1). */
  joiningToday: FirstCycleWire & { familyPrice: FamilyPriceWire };
}

export interface PackOfferForChildWire {
  /** prd_… */
  id: string;
  name: string;
  description: string;
  price: FamilyPriceWire;
  credits: number;
  validityDays: number;
}

export interface ChildOffersWire {
  athleteId: string;
  plans: PlanOfferWire[];
  packs: PackOfferForChildWire[];
  policy: {
    cancelWindowHours: number;
    lateCancel: "release" | "forfeit";
    noShow: "release" | "forfeit";
  };
}

const posInt = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

function eligibility(raw: Record<string, unknown>): Eligibility {
  try {
    return eligibilityOf(raw as Partial<Record<keyof Eligibility, unknown>>);
  } catch {
    return eligibilityOf({});
  }
}

/** The child's date of birth and programmes, from people (as the system: the guardian may not
 * read the team). shortcut: people answers every athlete of the academy; filter here. */
async function childFacts(
  tenantId: string,
  athleteId: string,
): Promise<{ dateOfBirth: string | null; programmePaths: string[] }> {
  try {
    const { athletes } = await people.athleteFacts({
      authData: authAs({ tenantID: tenantId, name: "Offers" }),
    });
    const x = athletes.find((f) => f.athleteId === athleteId);
    return { dateOfBirth: x?.dateOfBirth ?? null, programmePaths: x?.teamPaths ?? [] };
  } catch (e) {
    warn("child facts unavailable", { error: e instanceof Error ? e.message : "unknown" });
    return { dateOfBirth: null, programmePaths: [] };
  }
}

export const childOffers = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/offers" },
  async (req: { athleteId: Query<"athleteId"> }): Promise<ChildOffersWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      fromPublicId("athlete", req.athleteId);
      const athlete = (await loadNames([req.athleteId], [])).athlete(req.athleteId);
      const mine = (await ownChildIds()).includes(req.athleteId);
      const staffSees = !!athlete && holds(a, "orders.manage", athlete.scopePath);
      if (!athlete || (!mine && !staffSees))
        throw coded.notFound("commerce_offers_athlete_not_found", "athlete not found");
      const day = today();
      const facts = await childFacts(a.tenantID, req.athleteId);
      const programmePaths = facts.programmePaths.length
        ? facts.programmePaths
        : [athlete.scopePath];
      const fits = (e: Record<string, unknown>) =>
        offerFitsChild(eligibility(e), {
          programmePaths,
          dateOfBirth: facts.dateOfBirth,
          today: day,
        });
      const base = await bookingPolicySettings(a.tenantID);
      const settings = await read(a, (em) => loadSettings(em));
      const pricer = await familyPricerAt(userActor(a), athlete.scopeId, settings.currency);

      const rows = await read(a, async (em) => {
        const policy = (await policyInEffect(em, day))?.policy ?? base;
        const plans = await em.find(PlanRow, { active: true }, { orderBy: { priceMinor: "asc" } });
        const planRows = [];
        for (const p of plans) {
          if (p.teamId && !athlete.teamIds.includes(p.teamId)) continue;
          const uuid = fromPublicId("plan", p.id);
          const version = await priceInEffect(em, "plan", uuid, day);
          if (!fits(version?.eligibility ?? {})) continue;
          const t = version?.terms ?? {};
          const months = cadenceMonths(p.cadence);
          const anchor: CycleAnchor =
            t.cycleAnchor === "calendar_month" ? "calendar_month" : "subscription_start";
          const first = firstCycle(day, months, anchor);
          const prorated = first.prorated && settings.prorateFirstPeriod;
          const units = await allowanceUnitsFor(
            em,
            uuid,
            day,
            first.periodEnd,
            prorated ? { days: first.days, ofDays: first.ofDays } : null,
            true,
          );
          planRows.push({ p, t, anchor, first, prorated, units });
        }
        const packs = await em.execute<
          {
            id: string;
            name: string;
            description: string;
            price_minor: string;
            currency: string;
            sessions: number | null;
          }[]
        >(
          `SELECT id::text AS id, name, description, price_minor::text AS price_minor, currency,
                  sessions
             FROM products
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND kind = 'session_pack' AND active
            ORDER BY price_minor, name LIMIT 100`,
        );
        const packRows = [];
        for (const p of packs) {
          const v = await priceInEffect(em, "pack", p.id, day);
          const credits = posInt(v?.terms.credits) ?? posInt(p.sessions);
          if (!credits || !fits(v?.eligibility ?? {})) continue;
          packRows.push({ p, v, credits });
        }
        return { policy, planRows, packRows };
      });
      // Review L5: a pack is priced in its own currency (its price version's, else the product's),
      // through that currency's issuer — never the academy currency's VAT and symbol on another
      // currency's amount. A currency no business entity issues in is not offered.
      const pricers = new Map<string, typeof pricer | null>([[pricer.currency, pricer]]);
      for (const { p, v } of rows.packRows) {
        const cur = v?.currency ?? p.currency;
        if (!pricers.has(cur))
          pricers.set(
            cur,
            await familyPricerAt(userActor(a), athlete.scopeId, cur)
              .then((x) => (x.currency === cur ? x : null))
              .catch(() => null),
          );
      }

      return {
        athleteId: req.athleteId,
        plans: rows.planRows.map(({ p, t, anchor, first, prorated, units }) => {
          const full = regionalPlanPrice(p, pricer.regionId, pricer.currency).priceMinor;
          const charge = prorateFirstCycle({
            priceMinor: full,
            sessionsPerCycle: null,
            days: prorated ? first.days : 1,
            ofDays: prorated ? first.ofDays : 1,
          });
          const days = prorated ? first.days : first.ofDays;
          return {
            id: p.id,
            name: p.name,
            description: p.description,
            cadence: p.cadence,
            price: pricer.price(full),
            allowanceMode:
              t.allowanceMode === "fixed_cycle" || t.allowanceMode === "weekly_frequency"
                ? t.allowanceMode
                : null,
            sessionsPerCycle: posInt(t.sessionsPerCycle),
            sessionsPerWeek: posInt(t.sessionsPerWeek),
            cycleAnchor: anchor,
            joiningToday: {
              periodStart: first.periodStart,
              periodEnd: first.periodEnd,
              nextBillOn: first.nextBillOn,
              days,
              ofDays: first.ofDays,
              prorated,
              priceMinor: charge.priceMinor,
              ofPriceMinor: full,
              sessions: units?.units ?? null,
              ofSessions: units?.ofUnits ?? null,
              working: firstCycleWorking({
                days,
                ofDays: first.ofDays,
                sessions: units?.units ?? null,
                ofSessions: units?.ofUnits ?? null,
              }),
              familyPrice: pricer.price(charge.priceMinor),
            },
          };
        }),
        packs: rows.packRows.flatMap(({ p, v, credits }) => {
          const packPricer = pricers.get(v?.currency ?? p.currency);
          if (!packPricer) return [];
          return [
            {
              id: toPublicId("product", p.id),
              name: p.name,
              description: p.description,
              price: packPricer.price(v ? v.priceMinor : Number(p.price_minor)),
              credits,
              validityDays: posInt(v?.terms.validityDays) ?? rows.policy.creditExpiryDays,
            },
          ];
        }),
        policy: {
          cancelWindowHours: rows.policy.cancelWindowHours,
          lateCancel: rows.policy.lateCancel,
          noShow: rows.policy.noShow,
        },
      };
    }),
);
