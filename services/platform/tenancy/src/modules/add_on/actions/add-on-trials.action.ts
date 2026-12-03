import { ADD_ONS, ADD_ON_NOT_AVAILABLE_MESSAGE, type AddOnId } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { settings } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { envConfig } from "../../../../../service-kit/env-config";
import { requireAppStartStepUp, storeStatusHere } from "../../tenancy/actions/add-on-install";
import {
  academyAddOnList,
  endAddOn,
  startAddOn,
  type AcademyAddOnWire,
} from "../../add/actions/add-ons.action";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { planAppTable } from "../../tenancy/actions/plan-app-table.action";
import { kindOnFrom } from "../../tenancy/functions/plan-app-table-rule.function";
import { planOf } from "../../tenancy/actions/plans.action";
import {
  ADD_ON_TRIAL_DAYS_KEY,
  ADD_ON_TRIAL_SETTINGS_PREFIX,
  trialDaysOf,
  trialRefusal,
  type TrialRefusal,
} from "../functions/add-on-trial-rule.function";

/*
 * `POST /tenancy/add-ons/:addOn/trial` — the academy's own trial of an add-on (P21, ACA-764): the
 * owner, or whoever holds `settings.billing.manage`, starts it. One trial per add-on per academy,
 * ever (the store keeps every stretch with its source); it runs for the platform's trial days
 * (`billing.addOns.trialDays`, 14 by default) and ends by itself through the store's scheduled end.
 * No payment is taken and none is promised: after the trial the academy buys it or it stops. The
 * start and the end are the store's own audited calls, the academy's member as the one who started.
 */

const MESSAGES: Record<TrialRefusal, [string, string]> = {
  not_launched: ["tenancy_add_on_not_launched", "this add-on is not available yet"],
  not_available: ["tenancy_add_on_not_available", ADD_ON_NOT_AVAILABLE_MESSAGE],
  included: ["tenancy_add_on_included", "your plan already includes this add-on"],
  not_sold: [
    "tenancy_add_on_not_for_trial",
    "this add-on is not sold on your plan: ask Academorix about it",
  ],
  no_plan: [
    "tenancy_add_on_not_for_trial",
    "your academy was set up by Academorix: ask them to turn this add-on on",
  ],
  already_running: ["tenancy_add_on_running", "this add-on is already running"],
  already_tried: ["tenancy_add_on_trial_used", "this academy has already tried this add-on"],
};

export interface StartAddOnTrialRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  addOn: string;
}

export interface AddOnTrialWire {
  addOn: AcademyAddOnWire;
  /** How many days the trial runs. */
  days: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The platform's trial days (`billing.addOns.trialDays`) as the academy sees them: read with the
 * module prefix `billing.` (settings takes one segment only) and the key picked out. A settings
 * failure propagates: no trial starts on a guessed length.
 */
export async function addOnTrialDays(tenantId: string): Promise<number> {
  const { entries } = await settings.tenantValuesInternal({
    tenantId,
    prefix: ADD_ON_TRIAL_SETTINGS_PREFIX,
  });
  return trialDaysOf(entries.find((x) => x.key === ADD_ON_TRIAL_DAYS_KEY)?.value);
}

export const startAddOnTrial = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/add-ons/:addOn/trial",
  },
  async (req: StartAddOnTrialRequest): Promise<AddOnTrialWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      if (!Object.prototype.hasOwnProperty.call(ADD_ONS, req.addOn))
        throw coded.notFound("tenancy_unknown_add_on", "not an add-on of the catalogue");
      const app = req.addOn as AddOnId;
      // ACA-3565: a trial starts the app as installing it does, so it is asked the same way.
      await requireAppStartStepUp(a, app);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `startAddOnTrial:${app}`,
          key: req.idempotencyKey,
        },
        async () => {
          const tenant = fromPublicId("tenant", a.tenantID);
          const { plan, everTried } = await withTenant(await getOrm(), a, async (em) => ({
            plan: (await planOf(em))?.plan ?? null,
            everTried:
              (
                await em.execute<{ n: number }[]>(
                  `SELECT 1 AS n FROM tenant_add_ons
                    WHERE tenant_id = ?::uuid AND add_on = ? AND source = 'trial' LIMIT 1`,
                  [tenant, app],
                )
              ).length > 0,
          }));
          const running = (await academyAddOnList(a.tenantID)).find((x) => x.id === app)!.active;
          const kindOn = kindOnFrom(await planAppTable());
          // Before anything starts: the one start rule for this environment and the store's status
          // here (what the store shows Coming is not tried either, ACA-2971 s2), then the trial's own.
          const why = trialRefusal({
            app,
            plan,
            running,
            everTried,
            kindOn,
            config: envConfig(),
            storeStatus: await storeStatusHere(app),
          });
          if (why) {
            const [code, message] = MESSAGES[why];
            throw coded.failedPrecondition(code as never, message);
          }
          const days = await addOnTrialDays(a.tenantID);
          await startAddOn({ tenantId: a.tenantID, addOn: app, source: "trial", by: a.userID });
          await endAddOn({
            tenantId: a.tenantID,
            addOn: app,
            at: new Date(Date.now() + days * DAY_MS).toISOString(),
          });
          const now = (await academyAddOnList(a.tenantID)).find((x) => x.id === app)!;
          return { addOn: now, days };
        },
      );
    }),
);
