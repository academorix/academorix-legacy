import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { authAs, idem } from "#lib/testing";
import {
  asOperator,
  OPERATOR_REASON,
  provisionAcademy,
  rosterOperator,
} from "../../../../../../settings/src/__tests__/test-fixtures";
import {
  ADD_ON_TRIAL_DAYS_DEFAULT,
  ADD_ON_TRIAL_DAYS_KEY,
} from "../functions/add-on-trial-rule.function";
import { addOnTrialDays } from "../actions/add-on-trials.action";

/*
 * An academy's add-on trial runs for the platform's `billing.addOns.trialDays`, read through the
 * REAL Settings Service by `addOnTrialDays` (the module prefix `billing.`, the key picked out).
 * With the former two-segment prefix every read threw, so every trial start failed. An operator
 * sets 21 days here and resets it at once. Needs the Encore runtime (`encore test`).
 */

let op: ReturnType<typeof authAs>;
let academy: Awaited<ReturnType<typeof provisionAcademy>>;

beforeAll(async () => {
  op = asOperator(authAs({ tenantID: null, name: "Tala Trials" }));
  await rosterOperator(op);
  academy = await provisionAcademy("aot");
});

afterAll(async () => {
  await settings
    .resetValueWithReason(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: ADD_ON_TRIAL_DAYS_KEY,
        reason: OPERATOR_REASON,
      },
      { authData: op },
    )
    .catch(() => undefined);
});

describe("an add-on trial's length", () => {
  it("is the declared default while the platform has set none", async () => {
    expect(await addOnTrialDays(academy.tenantId)).toBe(ADD_ON_TRIAL_DAYS_DEFAULT);
  });

  it("is the platform's value once an operator sets it", async () => {
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "platform",
        key: ADD_ON_TRIAL_DAYS_KEY,
        value: 21,
        reason: OPERATOR_REASON,
      },
      { authData: op },
    );
    expect(await addOnTrialDays(academy.tenantId)).toBe(21);
  });
});
