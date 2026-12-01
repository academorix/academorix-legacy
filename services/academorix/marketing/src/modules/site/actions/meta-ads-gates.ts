import { config, tenancy } from "~encore/clients";

import {
  appGate,
  assertApp,
  sourcesFromHoldings,
} from "../../../../../../platform/service-kit/app-gate";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";

/*
 * The switches in front of the Meta ad-account connector and Boost (ACA-1521). Every one is the
 * server's own answer, read per request; a client's word never opens anything.
 *
 *   marketing.metaAds   capability flag, OFF everywhere by default (flags.ts `offEverywhere`); a
 *                       Platform Operator turns it on for one academy in Ops. Connect, choosing an
 *                       account and launching or resuming a Meta advert need it.
 *   marketing.boost     capability flag, OFF everywhere by default, per academy in Ops. Every
 *                       Boost write but stopping (pause, end, cancel) needs it.
 *   ads_connector       the add-on (app gate, ADR 0053): plan, purchase, trial or operator grant.
 *                       Connecting and launching a Meta advert need it.
 *
 * A flag is open only when the flag store answered (`source: "store"`); a store that can't be read
 * answers off (fail closed). Stopping is never gated: an academy can always pause, end or
 * disconnect, and the hourly check (boost-core.ts) pauses a running advert by itself when a switch
 * goes off or the add-on ends.
 */

export const META_ADS_FLAG = "marketing.metaAds";
export const BOOST_FLAG = "marketing.boost";
export const ADS_APP = "ads_connector";

const academy = (tenantId: string) => authAs({ tenantID: tenantId, name: "Meta ads gate" });

async function flagOn(key: string, tenantId: string): Promise<boolean> {
  try {
    const r = await config.capabilityFlag({ key }, { authData: academy(tenantId) });
    return r.on && r.source === "store";
  } catch {
    return false;
  }
}

/** Is the Meta ad-account connector switched on for the academy (Ops, per academy)? */
export const metaAdsOn = (tenantId: string): Promise<boolean> => flagOn(META_ADS_FLAG, tenantId);

/** Is Boost switched on for the academy (Ops, per academy)? */
export const boostOn = (tenantId: string): Promise<boolean> => flagOn(BOOST_FLAG, tenantId);

function readers(a: AuthData, tenantId: string) {
  return {
    readPlan: async () => {
      const p = await tenancy.academyPlan({ authData: a });
      return { plan: p.plan, status: p.status };
    },
    sources: sourcesFromHoldings(() => tenancy.academyAddOnsInternal({ tenantId })),
  };
}

/** Does the academy have the Ads connector add-on? Any doubt answers no. */
export async function hasAdsApp(tenantId: string): Promise<boolean> {
  try {
    const { readPlan, sources } = readers(academy(tenantId), tenantId);
    return (await appGate(ADS_APP, readPlan, sources)).ok;
  } catch {
    return false;
  }
}

/** Throws the upgrade prompt (`plan_feature_not_included`) unless the caller's academy has it. */
export async function assertAdsApp(a: AuthData & { tenantID: string }): Promise<void> {
  const { readPlan, sources } = readers(a, a.tenantID);
  await assertApp(ADS_APP, readPlan, sources);
}
