import {
  DEFAULT_RESIDENT_PRICING,
  residentPrice,
  type ResidentDiscount,
  type ResidentPrice,
  type ResidentPricing,
} from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { people, settings } from "~encore/clients";

import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../lib/settings-client";
import { authAs } from "../../../../../../lib/synthetic-auth";

/*
 * Resident pricing for one invoice (owner decision 2026-10-18). The price already comes from the
 * branch / region and its currency (region-price.ts); nothing here reads the buyer's location. The
 * discount applies only when the academy has it on, the plan has a discount, and `people` confirms
 * a staff-verified, in-date identity document of an accepted type for the athlete. Any doubt (the
 * check fails) is the full price. Asked per invoice, so lapsed proof ends the discount at the next
 * invoice with no clawback.
 */

// One client per tenant: the settings fetch runs under that tenant's own (synthetic) AuthData,
// because the cron and event handlers that bill have no request.
const clients = new Map<string, Promise<SettingsClient>>();
const clientFor = (tenantId: string) => {
  let c = clients.get(tenantId);
  if (!c) {
    c = consumerRegistry().then((registry) =>
      createSettingsClient({
        registry,
        fetch: () =>
          settings.effectiveInternal(
            { scope: "tenant" },
            { authData: authAs({ tenantID: tenantId, name: "Commerce" }) },
          ),
      }),
    );
    clients.set(tenantId, c);
  }
  return c;
};

export const _residentSettingsCache = new Subscription(
  settingsChanged,
  "commerce-resident-settings-cache",
  {
    handler: async (e) => {
      if (e.tenantId === null) clients.clear();
      else (await clients.get(e.tenantId))?.invalidate(e.tenantId);
    },
  },
);

export async function loadResidentPricing(tenantId: string): Promise<ResidentPricing> {
  const c = await clientFor(tenantId);
  const [enabled, discounts, proof] = await Promise.all([
    c.value(tenantId, "pricing.residents.enabled"),
    c.value(tenantId, "pricing.residents.discounts"),
    c.value(tenantId, "pricing.residents.proof"),
  ]);
  return {
    enabled: enabled === true,
    discounts: (discounts ?? {}) as Record<string, ResidentDiscount>,
    proof: Array.isArray(proof) ? (proof as string[]) : DEFAULT_RESIDENT_PRICING.proof,
  };
}

/** The price of `priceMinor` for this athlete on this plan, after any verified-resident discount. */
export async function residentPriceFor(i: {
  tenantId: string;
  athleteId: string;
  planId: string | null;
  priceMinor: number;
}): Promise<ResidentPrice> {
  const cfg = await loadResidentPricing(i.tenantId);
  const none = { priceMinor: i.priceMinor, standardMinor: i.priceMinor, discountMinor: 0 };
  if (!cfg.enabled || !i.planId || !cfg.discounts[i.planId]) return { ...none, resident: false };
  let verified = false;
  try {
    verified = (
      await people.residencyProof(
        { athleteId: i.athleteId, types: [...cfg.proof] },
        { authData: authAs({ tenantID: i.tenantId, name: "Commerce" }) },
      )
    ).verified;
  } catch (e) {
    warn("residency proof unavailable; full price charged", {
      error: e instanceof Error ? e.message : "unknown",
    });
  }
  return residentPrice({
    priceMinor: i.priceMinor,
    planId: i.planId,
    settings: cfg,
    residencyVerified: verified,
  });
}

/** The invoice-line suffix shown next to the price. */
export const RESIDENT_PRICE_LABEL = "Resident price — verified";
