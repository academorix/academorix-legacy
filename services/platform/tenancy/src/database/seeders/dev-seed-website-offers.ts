import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { commerce } from "~encore/clients";

import type { AuthData } from "../../../../../lib/auth-data";
import { dubaiDate } from "../../../../../lib/seed/site-seed";
import type { SiteAcademySpec } from "../../../../../lib/seed/site-world";
import { ScopeRow } from "../entities/entities";
import { getOrm } from "../orm";

/*
 * The website step's offers (sites revamp wave 3g, ./dev-seed-website.ts): a camp product and the
 * discounts a fees section shows, made through commerce so the site reads real records. The
 * sibling rule is the academy's own setting: nothing to make, its ref is `sibling`.
 *
 * Dates are relative to today, so a day-old demo still has its early bird running: a discount found
 * by its staff name is updated in place, never made twice. The idempotency key names the end date and
 * whether the record existed, so a re-run the same day replays and a later day writes the new dates.
 */

type Caller = { authData: AuthData };

export interface OfferIds {
  offers: Map<string, string>;
  camps: Map<string, string>;
  note: string | null;
}

/** The ltree path of each team (the step's team ids are team refs; a team IS a scope node). */
async function teamPaths(tenantId: string, teamIds: readonly string[]): Promise<string[]> {
  if (!teamIds.length) return [];
  const scopeIds = teamIds.map((t) => toPublicId("scope", fromPublicId("team", t)));
  const nodes = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(ScopeRow, { id: { $in: scopeIds } as never }),
  );
  return nodes.map((n) => n.path);
}

export async function seedOffers(
  spec: SiteAcademySpec,
  run: {
    tenantId: string;
    seeder: Caller;
    teamIds: ReadonlyMap<string, string>;
    key: (...parts: string[]) => string;
    now: Date;
  },
): Promise<OfferIds> {
  const out: OfferIds = { offers: new Map(), camps: new Map(), note: null };
  const want = spec.offers;
  if (!want) return out;

  for (const c of want.camps) {
    const { products } = await commerce.adminProducts(run.seeder);
    const found = products.find((p) => p.kind === "camp" && p.name === c.name);
    const r = await commerce.upsertProduct(
      {
        idempotencyKey: run.key("camp", c.key, String(c.priceMinor), found?.id ?? "new"),
        ...(found ? { id: found.id } : {}),
        kind: "camp",
        name: c.name,
        description: "",
        priceMinor: c.priceMinor,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      run.seeder,
    );
    out.camps.set(c.key, r.id);
  }

  const { discounts } = await commerce.adminDiscounts(run.seeder);
  for (const o of want.items) {
    if (o.sibling) {
      out.offers.set(o.key, "sibling");
      continue;
    }
    const startsOn = o.startsInDays == null ? null : dubaiDate(run.now, o.startsInDays);
    const endsOn = o.endsInDays == null ? null : dubaiDate(run.now, o.endsInDays);
    const scopePaths = await teamPaths(
      run.tenantId,
      (o.teams ?? []).flatMap((k) => run.teamIds.get(k) ?? []),
    );
    const found = discounts.find((d) => d.name === o.name);
    const r = await commerce.upsertDiscount(
      {
        idempotencyKey: run.key(
          "offer",
          o.key,
          String(o.value),
          startsOn ?? "-",
          endsOn ?? "-",
          found?.id ?? "new",
        ),
        ...(found ? { id: found.id } : {}),
        name: o.name,
        code: null,
        kind: o.kind,
        value: o.value,
        currency: o.kind === "fixed" ? "AED" : null,
        appliesTo: o.appliesTo,
        validFrom: startsOn,
        validUntil: endsOn,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
        ...(scopePaths.length ? { sessionEligibility: { scopePaths } } : {}),
      },
      run.seeder,
    );
    out.offers.set(o.key, r.id);
  }
  out.note = `${out.offers.size} offers, ${out.camps.size} camps`;
  return out;
}
